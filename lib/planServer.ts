import type { SupabaseClient } from '@supabase/supabase-js';
import { todayIsoDate } from './dates';
import {
  cleanPickedBy,
  freeBikeFor,
  isBikeWritable,
  planChangesFor,
  planFor,
  READ_ONLY_BIKE_ERROR,
  subscriptionAt,
  type FreeBikeChoice,
  type Plan,
  type PlanChanges,
  type PlanTask,
  type SubscriptionRow,
} from './plans';

// Server actions' view of the signed-in rider's plan (lib/plans.ts). Every
// limit is checked here on the server, never only in the UI. Row-level
// security limits these reads to the rider's own rows; founding_riders and
// pro_grants are filtered by user too, since admins can read everyone's
// (subscriptions too, for when admins can).

export type RiderPlan = {
  plan: Plan;
  choice: FreeBikeChoice;
  activeBikeId: string | null;
  /** The rider's bikes, in the order they were added. */
  bikes: { id: string }[];
  /** The bike Free keeps (what the app shows as Free's bike); null without bikes. */
  freeBikeId: string | null;
};

export async function loadRiderPlan(supabase: SupabaseClient, userId: string): Promise<{ data: RiderPlan } | { error: string }> {
  const [founding, grant, subscription, settings, profile, bikes] = await Promise.all([
    supabase.from('founding_riders').select('user_id').eq('user_id', userId).maybeSingle(),
    supabase.from('pro_grants').select('ends_on').eq('user_id', userId).maybeSingle(),
    supabase.from('subscriptions').select('expires_at,will_renew').eq('user_id', userId).maybeSingle<SubscriptionRow>(),
    supabase.from('plan_settings').select('free_limits_start_on').maybeSingle(),
    supabase.from('profiles').select('free_bike_id,free_bike_picked_by,active_bike_id').eq('id', userId).maybeSingle(),
    supabase.from('motorcycles').select('id').order('created_at', { ascending: true }),
  ]);
  const error = founding.error ?? grant.error ?? subscription.error ?? settings.error ?? profile.error ?? bikes.error;
  if (error) return { error: `Couldn’t check your plan: ${error.message}` };

  const plan = planFor({
    founding: founding.data !== null,
    grant: grant.data ? { endsOn: (grant.data.ends_on as string | null) ?? null } : null,
    subscription: subscriptionAt(subscription.data, new Date()),
    freeLimitsStartOn: (settings.data?.free_limits_start_on as string | null | undefined) ?? null,
    today: todayIsoDate(),
  });
  const choice: FreeBikeChoice = {
    freeBikeId: (profile.data?.free_bike_id as string | null | undefined) ?? null,
    pickedBy: cleanPickedBy(profile.data?.free_bike_picked_by),
  };
  const activeBikeId = (profile.data?.active_bike_id as string | null | undefined) ?? null;
  const bikeIds = (bikes.data ?? []).map((bike) => ({ id: String(bike.id) }));
  return { data: { plan, choice, activeBikeId, bikes: bikeIds, freeBikeId: freeBikeFor(bikeIds, choice, activeBikeId) } };
}

/** An error message if the rider can't change this bike (another bike, on Free), else null. */
export async function bikeWriteError(supabase: SupabaseClient, userId: string, bikeId: string): Promise<string | null> {
  const loaded = await loadRiderPlan(supabase, userId);
  if ('error' in loaded) return loaded.error;
  const { plan, freeBikeId } = loaded.data;
  return isBikeWritable(plan, freeBikeId, bikeId) ? null : READ_ONLY_BIKE_ERROR;
}

/** The bike a task, record, job or booking belongs to, for bikeWriteError; null if it isn't found. */
export async function bikeIdOf(
  supabase: SupabaseClient,
  table: 'maintenance_tasks' | 'service_logs' | 'bike_jobs' | 'service_bookings',
  id: string
): Promise<string | null> {
  const { data } = await supabase.from(table).select('motorcycle_id').eq('id', id).maybeSingle();
  return (data?.motorcycle_id as string | undefined) ?? null;
}

/** bikeWriteError for a row on a bike (a task, record, job or booking). A row that isn't found passes, and the action reports it. */
export async function rowWriteError(
  supabase: SupabaseClient,
  userId: string,
  table: Parameters<typeof bikeIdOf>[1],
  id: string
): Promise<string | null> {
  const bikeId = await bikeIdOf(supabase, table, id);
  return bikeId ? bikeWriteError(supabase, userId, bikeId) : null;
}

/** The arguments apply_my_plan_changes and reminder_job_apply_plan_changes take, besides who. */
export function planChangeArgs(changes: PlanChanges) {
  return {
    p_free_bike: changes.freeBikeId,
    p_clear_auto_pick: changes.clearAutoPick,
    p_pause: changes.pause,
    p_unpause: changes.unpause,
    p_baselines: changes.baselines,
    p_add: changes.add,
    p_relink: changes.relink,
    p_remove: changes.remove,
  };
}

/**
 * Works out and makes the changes the rider's garage needs for their plan
 * (lib/plans.ts planChangesFor). True if anything changed. For server
 * actions: the dashboard's sync, picking the Free bike, and importing bikes.
 */
export async function syncRiderPlan(supabase: SupabaseClient, userId: string): Promise<{ data?: { changed: boolean }; error?: string }> {
  const loaded = await loadRiderPlan(supabase, userId);
  if ('error' in loaded) return { error: loaded.error };
  const { plan, choice, activeBikeId, bikes } = loaded.data;

  const tasks = await supabase
    .from('maintenance_tasks')
    .select('id,motorcycle_id,task_name,source,paused_at,last_performed_mileage,last_performed_date');
  if (tasks.error) return { error: tasks.error.message };

  const changes = planChangesFor({
    plan,
    choice,
    activeBikeId,
    bikes,
    tasks: (tasks.data ?? []) as (PlanTask & { motorcycle_id: string })[],
  });
  if (!changes) return { data: { changed: false } };

  const { error } = await supabase.rpc('apply_my_plan_changes', planChangeArgs(changes));
  if (error) return { error: `Couldn’t update your checklist for your plan: ${error.message}` };
  return { data: { changed: true } };
}
