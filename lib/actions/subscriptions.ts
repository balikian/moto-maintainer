'use server';

import { syncSubscription } from '../revenuecat';
import { getSignedInClient } from '../supabase/server';
import { SIGNED_OUT_ERROR, type ActionResult } from './result';

// The sync after a purchase, a restore, or a return from a store's page: the
// app calls it so Pro switches on (or off) without waiting for RevenueCat's
// webhook. Only ever the signed-in rider's own subscription, read from
// RevenueCat's API (lib/revenuecat.ts), never from what the browser says.

export async function syncMySubscriptionAction(): Promise<ActionResult<{ outcome: string }>> {
  const { user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };
  try {
    return { data: { outcome: await syncSubscription(user.id) } };
  } catch (error) {
    console.error('Subscription sync failed:', error instanceof Error ? error.message : error);
    return { error: 'Couldn’t check your subscription just now. Try again in a minute.' };
  }
}
