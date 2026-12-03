'use server';

import { revalidatePath } from 'next/cache';
import { isIsoDate } from '../dates';
import { loadRiderPlan, syncRiderPlan } from '../planServer';
import { canChangeFreeBike } from '../plans';
import { getSignedInClient } from '../supabase/server';
import { SIGNED_OUT_ERROR, type ActionResult } from './result';

// The rider's plan (lib/plans.ts, supabase/migrations/20261202120000_plans.sql):
// bringing their garage in line with it, and picking the bike Free keeps.
// Admins: when Free's limits start, and Pro given by hand.

/**
 * Brings the rider's garage in line with their plan: on Free, saves
 * SwingArm's pick of bike and switches it to the starter tasks; back on Pro,
 * brings the manufacturer tasks back. The dashboard calls it when it sees a
 * mismatch; the daily job does the same for riders who don't open the app.
 */
export async function syncPlanAction(): Promise<ActionResult<{ changed: boolean }>> {
  const { supabase, user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };
  return syncRiderPlan(supabase, user.id);
}

/**
 * The rider picks the bike Free keeps. On Pro it can change any time (it
 * takes effect when Pro ends); on Free once after SwingArm's pick, then it's
 * locked unless that bike is deleted. On Free the new bike switches to the
 * starter tasks right away.
 */
export async function chooseFreeBikeAction(bikeId: string): Promise<ActionResult> {
  const { supabase, user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };

  const loaded = await loadRiderPlan(supabase, user.id);
  if ('error' in loaded) return loaded;
  const { plan, choice, bikes } = loaded.data;
  if (!bikes.some((bike) => bike.id === bikeId)) return { error: 'Motorcycle not found.' };
  if (choice.freeBikeId === bikeId && choice.pickedBy === 'rider') return {};
  if (!canChangeFreeBike(plan, choice, bikes)) {
    return { error: 'You’ve already picked the bike the Free plan keeps. Pro tracks every bike.' };
  }

  const { error } = await supabase.from('profiles').update({ free_bike_id: bikeId, free_bike_picked_by: 'rider' }).eq('id', user.id);
  if (error) return { error: error.message };

  if (!plan.pro) {
    const synced = await syncRiderPlan(supabase, user.id);
    if (synced.error) return { error: synced.error };
  }
  return {};
}

// --- Admins ----------------------------------------------------------------

/** Sets the first day Free's limits apply (null: everyone keeps Pro). Row-level security allows only admins. */
export async function setFreeLimitsStartAction(startOn: string | null): Promise<ActionResult> {
  const { supabase, user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };
  if (startOn !== null && !isIsoDate(startOn)) return { error: 'Please enter a valid date.' };

  const { data, error } = await supabase
    .from('plan_settings')
    .update({ free_limits_start_on: startOn, updated_at: new Date().toISOString() })
    .eq('id', true)
    .select('id');
  if (error) return { error: error.message };
  if (!data?.length) return { error: 'Only admins can change this.' };

  revalidatePath('/admin');
  return {};
}

/** Gives a rider Pro by their sign-in email, through `endsOn` (null: for good), or changes their grant. */
export async function grantProAction(email: string, endsOn: string | null, note: string): Promise<ActionResult<{ status: 'added' | 'updated' }>> {
  const { supabase, user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };

  const address = email.trim();
  if (!address.includes('@')) return { error: 'Enter the email they sign in with.' };
  if (endsOn !== null && !isIsoDate(endsOn)) return { error: 'Please enter a valid date.' };

  const { data, error } = await supabase.rpc('admin_grant_pro', { p_email: address, p_ends_on: endsOn, p_note: note.slice(0, 200) });
  if (error) return { error: error.message };
  if (data === 'not_found') return { error: `No rider signs in as ${address}. They need to sign up first.` };

  revalidatePath('/admin');
  return { data: { status: data === 'updated' ? 'updated' : 'added' } };
}

export async function removeProGrantAction(userId: string): Promise<ActionResult> {
  const { supabase, user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };

  const { data, error } = await supabase.from('pro_grants').delete().eq('user_id', userId).select('user_id');
  if (error) return { error: error.message };
  if (!data?.length) return { error: 'That rider didn’t have Pro from an admin.' };

  revalidatePath('/admin');
  return {};
}
