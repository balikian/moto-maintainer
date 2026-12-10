'use client';

import type { SupabaseClient } from '@supabase/supabase-js';
import { todayIsoDate } from '@/lib/dates';
import { cleanPickedBy, freeBikeFor, planFor, subscriptionAt, type FreeBikeChoice, type Plan, type SubscriptionRow } from '@/lib/plans';
import { useSupabaseQuery } from './useSupabaseQuery';

/** Shown until the plan has loaded: Pro, so a Pro rider never sees Free's limits flash up. */
const LOADING_PLAN: Plan = { pro: true, source: 'everyone', endsOn: null };

/**
 * The rider's plan (lib/plans.ts) and the bike Free keeps. Read from the
 * browser like everything else; the server actions check the same limits.
 */
export function usePlan(
  supabase: SupabaseClient,
  userId: string | null,
  {
    founding,
    foundingLoading,
    profile,
    bikes,
    activeBikeId,
  }: {
    founding: boolean;
    foundingLoading: boolean;
    /** The rider's `profiles` row. */
    profile: Record<string, unknown> | null;
    /** In the order they were added. */
    bikes: { id: string }[];
    /** The bike the rider last picked. */
    activeBikeId: string | null;
  }
) {
  const settingsQuery = useSupabaseQuery<{ free_limits_start_on: string | null } | null>(userId, () =>
    supabase.from('plan_settings').select('free_limits_start_on').maybeSingle()
  );
  // Filtered by user: admins can read every rider's grant.
  const grantQuery = useSupabaseQuery<{ ends_on: string | null } | null>(userId, (uid) =>
    supabase.from('pro_grants').select('ends_on').eq('user_id', uid).maybeSingle()
  );

  const subscriptionQuery = useSupabaseQuery<SubscriptionRow | null>(userId, (uid) =>
    supabase.from('subscriptions').select('expires_at,will_renew').eq('user_id', uid).maybeSingle()
  );

  const loading = foundingLoading || settingsQuery.loading || grantQuery.loading || subscriptionQuery.loading;
  const plan: Plan = loading
    ? LOADING_PLAN
    : planFor({
        founding,
        grant: grantQuery.data ? { endsOn: grantQuery.data.ends_on ?? null } : null,
        subscription: subscriptionAt(subscriptionQuery.data, new Date()),
        freeLimitsStartOn: settingsQuery.data?.free_limits_start_on ?? null,
        today: todayIsoDate(),
      });
  const choice: FreeBikeChoice = {
    freeBikeId: typeof profile?.free_bike_id === 'string' ? profile.free_bike_id : null,
    pickedBy: cleanPickedBy(profile?.free_bike_picked_by),
  };

  return {
    plan,
    choice,
    /** The bike Free keeps (on Pro, the one it would keep). */
    freeBikeId: freeBikeFor(bikes, choice, activeBikeId),
    loading,
    reload: () => {
      settingsQuery.reload();
      grantQuery.reload();
      subscriptionQuery.reload();
    },
  };
}
