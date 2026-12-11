// What SwingArm saves about a rider's subscription (the `subscriptions`
// table) from what RevenueCat's API says about them. Pure, so it's tested;
// lib/revenuecat.ts does the fetching and saving.
//
// RevenueCat's active entitlement decides whether the rider has Pro and until
// when (it counts a store's grace period after a failed renewal). The
// subscription that gives access, or else the one that ended last, adds the
// details: store, product, renewing, trial, where to manage it.

/** RevenueCat's v2 API gives times as milliseconds; strings are read too, to be safe. */
export type RcTime = number | string | null | undefined;

/** An item of a customer's `active_entitlements`. */
export type RcEntitlement = { entitlement_id?: string; expires_at?: RcTime };

/** The parts of RevenueCat's v2 Subscription object SwingArm uses. */
export type RcSubscription = {
  id?: string;
  product_id?: string | null;
  starts_at?: RcTime;
  current_period_ends_at?: RcTime;
  ends_at?: RcTime;
  gives_access?: boolean;
  auto_renewal_status?: string;
  status?: string;
  environment?: string;
  store?: string;
  management_url?: string | null;
};

/** A `subscriptions` row's fields, as save_subscription takes them. */
export type SubscriptionState = {
  store: string;
  product_id: string | null;
  period: 'monthly' | 'yearly' | null;
  expires_at: string | null;
  will_renew: boolean;
  in_trial: boolean;
  billing_issue_at: string | null;
  first_purchased_at: string | null;
  management_url: string | null;
  sandbox: boolean;
};

/** Renewal states where the subscription carries on past this period. */
const RENEWS = new Set(['will_renew', 'will_change_product', 'requires_price_increase_consent', 'has_already_renewed']);

/** A store retrying a failed renewal. */
const BILLING_ISSUE = new Set(['in_grace_period', 'in_billing_retry']);

function millis(time: RcTime): number | null {
  if (typeof time === 'number') return Number.isFinite(time) ? time : null;
  if (typeof time === 'string' && time !== '') {
    const parsed = /^\d+$/.test(time) ? Number(time) : Date.parse(time);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

const iso = (ms: number) => new Date(ms).toISOString();

/** When a subscription runs out: the later of its period's end and its own end; null if neither is known. */
function endOf(sub: RcSubscription): number | null {
  const ends = [millis(sub.ends_at), millis(sub.current_period_ends_at)].filter((ms): ms is number => ms !== null);
  return ends.length > 0 ? Math.max(...ends) : null;
}

/** Monthly or yearly, from the product id ("swingarm_pro_yearly", Play's "pro:monthly"…). */
export function periodOf(productId: string | null | undefined): SubscriptionState['period'] {
  if (!productId) return null;
  if (/year|annual|p1y/i.test(productId)) return 'yearly';
  if (/month|p1m/i.test(productId)) return 'monthly';
  return null;
}

/** The subscription that says most about the rider now: one giving access that lasts longest, else the one that ended last. */
function mainSubscription(subscriptions: RcSubscription[]): RcSubscription | null {
  const giving = subscriptions.filter((sub) => sub.gives_access === true);
  const pool = giving.length > 0 ? giving : subscriptions;
  const rank = (sub: RcSubscription) => endOf(sub) ?? (sub.gives_access ? Infinity : -Infinity);
  return [...pool].sort((a, b) => rank(b) - rank(a))[0] ?? null;
}

/**
 * The row to save for a rider, or null when RevenueCat has nothing for them
 * (never subscribed, or their purchase moved to another account).
 */
export function subscriptionState(entitlements: RcEntitlement[], subscriptions: RcSubscription[], now: Date): SubscriptionState | null {
  if (entitlements.length === 0 && subscriptions.length === 0) return null;
  const main = mainSubscription(subscriptions);
  const active = entitlements.length > 0;

  let expiresAt: string | null;
  if (active) {
    const ends = entitlements.map((entitlement) => millis(entitlement.expires_at));
    expiresAt = ends.some((ms) => ms === null) ? null : iso(Math.max(...(ends as number[])));
  } else {
    // No access now, so it ended: when the subscription says, but never later than now.
    const end = main ? endOf(main) : null;
    expiresAt = iso(Math.min(end ?? now.getTime(), now.getTime()));
  }

  const starts = subscriptions.map((sub) => millis(sub.starts_at)).filter((ms): ms is number => ms !== null);
  const givesAccess = active && main?.gives_access === true;
  return {
    store: (main?.store ?? 'promotional').slice(0, 40),
    product_id: main?.product_id?.slice(0, 200) ?? null,
    period: periodOf(main?.product_id),
    expires_at: expiresAt,
    will_renew: givesAccess && RENEWS.has(main?.auto_renewal_status ?? ''),
    in_trial: givesAccess && main?.status === 'trialing',
    billing_issue_at: givesAccess && BILLING_ISSUE.has(main?.status ?? '') ? now.toISOString() : null,
    first_purchased_at: starts.length > 0 ? iso(Math.min(...starts)) : null,
    management_url: main?.management_url && main.management_url.length <= 500 ? main.management_url : null,
    sandbox: main?.environment === 'sandbox',
  };
}

/** SwingArm's user ids are UUIDs; RevenueCat's anonymous ids ($RCAnonymousID:…) aren't riders. */
const RIDER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isRiderId = (id: unknown): id is string => typeof id === 'string' && RIDER_ID.test(id);

/** The parts of a RevenueCat webhook event SwingArm reads. */
export type RcWebhookEvent = {
  id?: string;
  type?: string;
  app_user_id?: string;
  original_app_user_id?: string;
  aliases?: string[];
  transferred_from?: string[];
  transferred_to?: string[];
};

/**
 * The riders a webhook event is about, each to sync from RevenueCat: the
 * user ids it names (a transfer names both sides), riders only, once each.
 */
export function ridersInEvent(event: RcWebhookEvent | null | undefined): string[] {
  if (!event || event.type === 'TEST') return [];
  const ids = [
    event.app_user_id,
    event.original_app_user_id,
    ...(event.aliases ?? []),
    ...(event.transferred_from ?? []),
    ...(event.transferred_to ?? []),
  ];
  return [...new Set(ids.filter(isRiderId).map((id) => id.toLowerCase()))];
}
