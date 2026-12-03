'use server';

import { getDefaultTasks } from '../maintenance';
import { fetchModelSchedule, literalPattern } from '../modelData';
import { loadRiderPlan } from '../planServer';
import { PRO_ONLY_ERROR } from '../plans';
import { extractScheduleFromPages, ManualReadError, type ExtractedSchedule, type ExtractedTask } from '../scheduleExtraction';
import { modelsToSave, nameKey, planScheduleApply, validatePageImages } from '../scheduleImport';
import { extractSpecsFromPages, type ExtractedSpecs } from '../specExtraction';
import { taskCategory } from '../taskCategories';
import { getSignedInClient } from '../supabase/server';
import type { Motorcycle, ReviewStatus } from '../types';
import { SIGNED_OUT_ERROR, type ActionResult } from './result';

/** One half of a manual read: what Claude found, or why it couldn't read it. */
type ManualPart<T> = { data: T } | { error: string };

/** Reads one page set's images from the form; null if none were sent. */
async function pageImages(formData: FormData, field: string): Promise<{ images: string[] } | { error: string } | null> {
  const pages = formData.getAll(field).filter((entry): entry is File => entry instanceof File);
  if (pages.length === 0) return null;
  // The request body is already capped at 10 MB, so reading every page is safe.
  const pageBytes = await Promise.all(pages.map(async (page) => new Uint8Array(await page.arrayBuffer())));
  const invalid = validatePageImages(pageBytes);
  if (invalid) return { error: invalid };
  return { images: pageBytes.map((bytes) => Buffer.from(bytes).toString('base64')) };
}

async function readPart<T>(images: string[], read: (images: string[]) => Promise<T>): Promise<ManualPart<T>> {
  try {
    return { data: await read(images) };
  } catch (error) {
    if (error instanceof ManualReadError) return { error: error.message };
    throw error;
  }
}

/**
 * Reads the maintenance schedule (`page` images) and the specifications
 * (`specPage` images) from owner's-manual pages; either set may be left out.
 * The two are read by separate Claude calls at the same time, and one failing
 * doesn't lose the other. The browser renders only the pages picked as JPEG
 * images (see lib/pdfPages.ts), so this stays small and cheap, and works for
 * locked PDFs. Admin-only for now, since every call is billed to the app's
 * Anthropic key.
 */
export async function readManualAction(
  formData: FormData
): Promise<ActionResult<{ schedule: ManualPart<ExtractedSchedule> | null; specs: ManualPart<ExtractedSpecs> | null }>> {
  const { supabase, user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };

  const { data: isAdmin } = await supabase.rpc('is_app_admin');
  if (!isAdmin) return { error: 'Importing from manuals is limited to admins for now.' };

  const bike = {
    year: Number(formData.get('year')),
    make: String(formData.get('make') ?? '').trim(),
    model: String(formData.get('model') ?? '').trim(),
  };
  if (!bike.make || !bike.model || !bike.year) return { error: 'This bike is missing its make, model, or year.' };

  const [schedulePages, specPages] = await Promise.all([pageImages(formData, 'page'), pageImages(formData, 'specPage')]);
  if (!schedulePages && !specPages) return { error: 'No pages were uploaded.' };
  for (const pages of [schedulePages, specPages]) if (pages && 'error' in pages) return { error: pages.error };

  const [schedule, specs] = await Promise.all([
    schedulePages && 'images' in schedulePages ? readPart(schedulePages.images, (images) => extractScheduleFromPages(images, bike)) : null,
    specPages && 'images' in specPages ? readPart(specPages.images, (images) => extractSpecsFromPages(images, bike)) : null,
  ]);
  return { data: { schedule, specs } };
}

type SaveScheduleInput = {
  make: string;
  model: string;
  yearFrom: number;
  yearTo: number;
  source: string;
  tasks: ExtractedTask[];
  /**
   * Admins only: other models of the same make the manual covers (editions
   * like "Norden 901 Expedition"). Each gets its own copy of the schedule.
   */
  alsoModels?: string[];
};

/**
 * Saves a reviewed schedule as the shared schedule for this model, and for any
 * other models an admin listed. Admins' saves are approved immediately.
 */
export async function saveModelScheduleAction(
  input: SaveScheduleInput
): Promise<ActionResult<{ id: string; status: ReviewStatus; models: string[] }>> {
  const { supabase, user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };

  const make = input.make.trim();
  const model = input.model.trim();
  const yearFrom = Math.round(input.yearFrom);
  const yearTo = Math.round(input.yearTo);
  if (!make || !model) return { error: 'Make and model are required.' };
  if (!Number.isInteger(yearFrom) || !Number.isInteger(yearTo) || yearFrom > yearTo || yearFrom < 1900 || yearTo > 2100) {
    return { error: 'Please enter a valid range of model years.' };
  }

  const tasks = input.tasks
    .map((task, index) => ({
      task_name: task.task_name.trim().slice(0, 120),
      interval_distance: Math.max(0, Math.round(Number(task.interval_distance) || 0)),
      distance_unit: task.distance_unit === 'km' ? 'km' : 'mi',
      interval_months: Math.max(0, Math.round(Number(task.interval_months) || 0)),
      is_diy: Boolean(task.is_diy),
      category: taskCategory(task),
      sort_order: index,
    }))
    .filter((task) => task.task_name && (task.interval_distance > 0 || task.interval_months > 0));
  if (tasks.length === 0) return { error: 'Add at least one task with an interval.' };

  const { data: isAdmin } = await supabase.rpc('is_app_admin');
  const status: ReviewStatus = isAdmin ? 'approved' : 'pending';
  const source = input.source.trim().slice(0, 300) || null;

  const models = modelsToSave(model, input.alsoModels, Boolean(isAdmin));

  let firstId: string | null = null;
  for (const [index, current] of models.entries()) {
    const { data: schedule, error } = await supabase
      .from('model_schedules')
      .insert({
        make,
        model: current,
        year_from: yearFrom,
        year_to: yearTo,
        source,
        status,
        submitted_by: user.id,
        reviewed_at: isAdmin ? new Date().toISOString() : null,
      })
      .select('id')
      .single();
    const savedSoFar = models.slice(0, index).join(', ');
    const failed = (message: string) => ({ error: savedSoFar ? `Saved for ${savedSoFar}, but not ${current}: ${message}` : message });
    if (error || !schedule) return failed(error?.message ?? 'Unable to save the schedule.');

    const { error: tasksError } = await supabase
      .from('model_schedule_tasks')
      .insert(tasks.map((task) => ({ ...task, schedule_id: schedule.id })));
    if (tasksError) {
      // Don't leave an empty schedule behind.
      await supabase.from('model_schedules').delete().eq('id', schedule.id);
      return failed(tasksError.message);
    }

    // An admin's import replaces earlier schedules for exactly this model and
    // years (re-imports, or a rider's pending one), so they don't pile up.
    // Riders' checklists are copies, so nothing on a bike changes.
    if (isAdmin) {
      const { error: cleanupError } = await supabase
        .from('model_schedules')
        .delete()
        .ilike('make', literalPattern(make))
        .ilike('model', literalPattern(current))
        .eq('year_from', yearFrom)
        .eq('year_to', yearTo)
        .neq('id', schedule.id);
      if (cleanupError) return failed(`Saved, but couldn’t remove the older copy: ${cleanupError.message}`);
    }
    firstId ??= schedule.id as string;
  }

  return { data: { id: firstId as string, status, models } };
}

/**
 * Brings a bike's checklist in line with its manufacturer schedule: tasks with
 * the same name get the schedule's intervals, missing ones are added (counted
 * from their last logged service, or from new), generic starter tasks it
 * replaces are removed if never logged, and the rider's own tasks are kept.
 */
export async function applyModelScheduleAction(
  bikeId: string
): Promise<ActionResult<{ updated: number; added: number; removed: number }>> {
  const { supabase, user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };

  // Manufacturer schedules are part of Pro.
  const rider = await loadRiderPlan(supabase, user.id);
  if ('error' in rider) return rider;
  if (!rider.data.plan.pro) return { error: PRO_ONLY_ERROR };

  const bikeLookup = await supabase.from('motorcycles').select('*').eq('id', bikeId).maybeSingle();
  if (bikeLookup.error) return { error: bikeLookup.error.message };
  const bike = bikeLookup.data as Motorcycle | null;
  if (!bike) return { error: 'Motorcycle not found.' };

  const schedule = await fetchModelSchedule(supabase, bike);
  if (schedule.error) return { error: schedule.error.message };
  if (!schedule.data) return { error: `There's no manufacturer schedule for the ${bike.year} ${bike.make} ${bike.model} yet.` };

  const existing = await supabase.from('maintenance_tasks').select('id,task_name,source').eq('motorcycle_id', bike.id);
  if (existing.error) return { error: existing.error.message };
  const logs = await supabase
    .from('service_logs')
    .select('id,task_id,task_name,performed_at,odometer_at_service,baseline_mileage,job_kind')
    .eq('motorcycle_id', bike.id);
  if (logs.error) return { error: logs.error.message };

  const plan = planScheduleApply(getDefaultTasks(schedule.data), existing.data ?? [], {
    logs: logs.data ?? [],
    currentMileage: bike.current_mileage,
  });

  // A rider's own task with a schedule task's name becomes that schedule task (starter tasks stay starter tasks).
  const customIds = new Set((existing.data ?? []).filter((task) => task.source === 'custom').map((task) => task.id as string));
  for (const { id, ...intervals } of plan.updates) {
    const { error } = await supabase
      .from('maintenance_tasks')
      .update({ ...intervals, ...(customIds.has(id) ? { source: 'schedule' } : {}) })
      .eq('id', id);
    if (error) return { error: error.message };
  }

  if (plan.additions.length > 0) {
    const inserted = await supabase
      .from('maintenance_tasks')
      .insert(
        plan.additions.map((task) => ({
          task_name: task.task_name,
          interval_mileage: task.interval_mileage,
          interval_months: task.interval_months,
          is_diy: task.is_diy,
          category: task.category,
          last_performed_mileage: task.last_performed_mileage,
          last_performed_date: task.last_performed_date,
          motorcycle_id: bike.id,
          user_id: user.id,
          source: 'schedule',
        }))
      )
      .select('id,task_name');
    if (inserted.error) return { error: inserted.error.message };

    // Reconnect earlier service records to their re-added task (names are unique within the plan).
    const newIdByName = new Map((inserted.data ?? []).map((row) => [nameKey(row.task_name), row.id as string]));
    for (const task of plan.additions) {
      const newId = newIdByName.get(nameKey(task.task_name));
      if (!newId || task.relinkLogIds.length === 0) continue;
      const { error } = await supabase.from('service_logs').update({ task_id: newId }).in('id', task.relinkLogIds);
      if (error) return { error: error.message };
    }
  }

  if (plan.removals.length > 0) {
    const { error } = await supabase.from('maintenance_tasks').delete().in('id', plan.removals);
    if (error) return { error: error.message };
  }

  return { data: { updated: plan.updates.length, added: plan.additions.length, removed: plan.removals.length } };
}
