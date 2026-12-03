'use server';

import { BASE_CATALOG, isInCatalog } from '../bikeCatalog';
import { isFutureEverywhere } from '../dates';
import { checkPurchase, DEFAULT_BIKE_SETUP, getDefaultTasks, NO_START, type BikePurchase, type BikeSetup } from '../maintenance';
import { fetchModelSchedule } from '../modelData';
import { bikeWriteError, loadRiderPlan } from '../planServer';
import { ADD_BIKE_ERROR, canAddBike, PRO_ONLY_ERROR } from '../plans';
import { cleanBikeSpecs, type BikeSpecs } from '../specs';
import { checkStoredOn, cleanBatteryType, cleanStorageChecklist } from '../storage';
import { getSignedInClient } from '../supabase/server';
import type { Motorcycle } from '../types';
import { normalizeMileage } from '../units';
import { SIGNED_OUT_ERROR, type ActionResult } from './result';

// Row-level security in Supabase limits every query here to the signed-in
// user's own rows (see supabase/migrations).

/**
 * Suggests a make/model the rider typed in for the shared bike list. An admin
 * approves it before others see it. Best effort: it never blocks saving the
 * bike, and a duplicate of an existing suggestion is simply skipped.
 */
async function suggestCustomModel(supabase: Awaited<ReturnType<typeof getSignedInClient>>['supabase'], make: string, model: string) {
  if (isInCatalog(BASE_CATALOG, make, model)) return;
  const { data: isAdmin } = await supabase.rpc('is_app_admin');
  await supabase.from('custom_models').insert({
    make,
    model,
    status: isAdmin ? 'approved' : 'pending',
    reviewed_at: isAdmin ? new Date().toISOString() : null,
  });
}

/** The purchase as saved, with the odometer rounded, or an error message. */
function cleanPurchase(input: BikePurchase | undefined, bike: { year: number; currentMileage: number | null }): BikePurchase | { error: string } {
  const purchase: BikePurchase = {
    purchasedOn: input?.purchasedOn || null,
    purchaseMileage: input?.purchaseMileage === null || input?.purchaseMileage === undefined ? null : normalizeMileage(input.purchaseMileage),
  };
  if (input?.purchaseMileage !== null && input?.purchaseMileage !== undefined && purchase.purchaseMileage === null) {
    return { error: 'Please enter a valid odometer reading.' };
  }
  const error = checkPurchase(purchase, bike, isFutureEverywhere);
  return error ? { error } : purchase;
}

/** A shop id as sent, or null. The database checks it's one of the rider's own shops. */
const cleanShopId = (shopId: string | null | undefined) => (typeof shopId === 'string' && shopId ? shopId : null);

/** The database's message, or a plain one when the shop is gone (removed in another tab) or isn't the rider's. */
const bikeSaveError = (error: { code?: string; message: string }) =>
  error.code === '23503' && error.message.includes('shop') ? 'That shop isn’t in your list anymore. Pick another one.' : error.message;

type AddBikeInput = {
  year: number;
  make: string;
  model: string;
  /** Null when the rider will enter it later. */
  currentMileage: number | null;
  /** Optional: when the rider bought it, so tasks can count from then. */
  purchase?: BikePurchase;
  /** Optional: the rider's preferred shop for it, one of their own `shops`. */
  shopId?: string | null;
  /** Picks the generic starter tasks when there's no manufacturer schedule. */
  setup?: BikeSetup;
};

export async function addBikeAction(input: AddBikeInput): Promise<ActionResult<Motorcycle>> {
  const { supabase, user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };

  const make = input.make.trim();
  const model = input.model.trim();
  const year = Math.round(input.year);
  const currentMileage = input.currentMileage === null ? null : normalizeMileage(input.currentMileage);
  const finalDrive = input.setup?.finalDrive;
  const setup: BikeSetup = {
    finalDrive: finalDrive === 'belt' || finalDrive === 'shaft' ? finalDrive : DEFAULT_BIKE_SETUP.finalDrive,
    cooling: input.setup?.cooling === 'air' ? 'air' : DEFAULT_BIKE_SETUP.cooling,
  };

  if (!make || !model || !year) {
    return { error: 'Please choose a year, make, and model.' };
  }
  if (input.currentMileage !== null && currentMileage === null) {
    return { error: 'Please enter a valid odometer reading.' };
  }
  const purchase = cleanPurchase(input.purchase, { year, currentMileage });
  if ('error' in purchase) return purchase;

  const rider = await loadRiderPlan(supabase, user.id);
  if ('error' in rider) return rider;
  const { plan } = rider.data;
  if (!canAddBike(plan, rider.data.bikes.length)) return { error: ADD_BIKE_ERROR };

  const { data: bike, error } = await supabase
    .from('motorcycles')
    .insert({
      user_id: user.id,
      year,
      make,
      model,
      current_mileage: currentMileage,
      purchased_on: purchase.purchasedOn,
      purchase_mileage: purchase.purchaseMileage,
      shop_id: cleanShopId(input.shopId),
    })
    .select()
    .single();

  if (error || !bike) {
    return { error: error ? bikeSaveError(error) : 'Unable to add this motorcycle right now.' };
  }

  // The manufacturer's schedule if we have one for this model (a Pro feature), else generic tasks.
  // A lookup failure shouldn't block adding the bike, so it falls back too.
  // We don't know when anything was last done, so the tasks start without a
  // start point and the rider sets one (log a past service, today, or from new).
  const schedule = plan.pro ? (await fetchModelSchedule(supabase, { year, make, model })).data : null;
  const source = schedule?.model_schedule_tasks.length ? 'schedule' : 'starter';

  const { error: seedError } = await supabase.from('maintenance_tasks').insert(
    getDefaultTasks(schedule, setup).map((task) => ({
      ...task,
      motorcycle_id: bike.id,
      user_id: user.id,
      source,
      ...NO_START,
    }))
  );

  if (seedError) {
    return {
      data: bike as Motorcycle,
      error: `Added ${make} ${model}, but couldn't create its default maintenance tasks: ${seedError.message}`,
    };
  }

  await suggestCustomModel(supabase, make, model);
  return { data: bike as Motorcycle };
}

/** Changes a bike's year, make, model, when it was bought, or its shop. Its tasks and service history are left as they are. */
export async function updateBikeAction(
  bikeId: string,
  input: { year: number; make: string; model: string; purchase: BikePurchase; shopId: string | null }
): Promise<ActionResult> {
  const { supabase, user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };

  const make = input.make.trim();
  const model = input.model.trim();
  const year = Math.round(input.year);
  if (!make || !model || !year) {
    return { error: 'Please choose a year, make, and model.' };
  }
  const readOnly = await bikeWriteError(supabase, user.id, bikeId);
  if (readOnly) return { error: readOnly };

  const current = await supabase.from('motorcycles').select('current_mileage').eq('id', bikeId).maybeSingle();
  if (current.error) return { error: current.error.message };
  if (!current.data) return { error: 'Motorcycle not found.' };
  const purchase = cleanPurchase(input.purchase, { year, currentMileage: current.data.current_mileage as number | null });
  if ('error' in purchase) return purchase;

  const { data, error } = await supabase
    .from('motorcycles')
    .update({
      year,
      make,
      model,
      purchased_on: purchase.purchasedOn,
      purchase_mileage: purchase.purchaseMileage,
      shop_id: cleanShopId(input.shopId),
    })
    .eq('id', bikeId)
    .select('id');

  if (error) return { error: bikeSaveError(error) };
  if (!data?.length) return { error: 'Motorcycle not found.' };
  await suggestCustomModel(supabase, make, model);
  return {};
}

export async function updateOdometerAction(bikeId: string, mileage: number): Promise<ActionResult> {
  const { supabase, user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };

  const currentMileage = normalizeMileage(mileage);
  if (currentMileage === null) {
    return { error: 'Please enter a valid odometer reading.' };
  }
  const readOnly = await bikeWriteError(supabase, user.id, bikeId);
  if (readOnly) return { error: readOnly };

  const { data, error } = await supabase
    .from('motorcycles')
    .update({ current_mileage: currentMileage })
    .eq('id', bikeId)
    .select('id');

  if (error) return { error: error.message };
  if (!data?.length) return { error: 'Motorcycle not found.' };
  return {};
}

/** Saves the bike's own spec values and rows, replacing what it had. Malformed values are dropped. */
export async function updateBikeSpecsAction(bikeId: string, specs: BikeSpecs): Promise<ActionResult> {
  const { supabase, user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };

  // Specs are part of Pro.
  const rider = await loadRiderPlan(supabase, user.id);
  if ('error' in rider) return rider;
  if (!rider.data.plan.pro) return { error: PRO_ONLY_ERROR };

  const { data, error } = await supabase
    .from('motorcycles')
    .update({ specs: cleanBikeSpecs(specs) })
    .eq('id', bikeId)
    .select('id');

  if (error) return { error: error.message };
  if (!data?.length) return { error: 'Motorcycle not found.' };
  return {};
}

export type StorageChange =
  /** Into storage on this day (or a new day, or battery, while it's stored). */
  | { storedOn: string; batteryType: string | null }
  /** Out of storage: the checklists start fresh next time. */
  | { storedOn: null }
  /** Ticks on the storage or back-on-the-road checklist. */
  | { checklist: string[] };

/** Puts the bike in storage or takes it out, or saves the checklists' ticks. */
export async function updateStorageAction(bikeId: string, change: StorageChange): Promise<ActionResult> {
  const { supabase, user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };
  const readOnly = await bikeWriteError(supabase, user.id, bikeId);
  if (readOnly) return { error: readOnly };

  let update: Record<string, unknown>;
  if ('checklist' in change) {
    update = { storage_checklist: cleanStorageChecklist(change.checklist) };
  } else if (change.storedOn === null) {
    update = { stored_on: null, storage_checklist: [] };
  } else {
    const storedOn = checkStoredOn(change.storedOn);
    if (typeof storedOn !== 'string') return storedOn;
    update = { stored_on: storedOn, battery_type: cleanBatteryType(change.batteryType) };
  }

  const { data, error } = await supabase.from('motorcycles').update(update).eq('id', bikeId).select('id');
  if (error) return { error: error.message };
  if (!data?.length) return { error: 'Motorcycle not found.' };
  return {};
}

/** Removes a bike with its tasks and history. Allowed on Free for any bike, read-only or not. */
export async function deleteBikeAction(bikeId: string): Promise<ActionResult> {
  const { supabase, user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };

  // Delete children first so this works whether or not the foreign keys cascade.
  for (const table of ['service_logs', 'maintenance_tasks'] as const) {
    const { error } = await supabase.from(table).delete().eq('motorcycle_id', bikeId);
    if (error) return { error: error.message };
  }

  const { error } = await supabase.from('motorcycles').delete().eq('id', bikeId);
  if (error) return { error: error.message };
  return {};
}
