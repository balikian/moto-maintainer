import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { subscriptionState, type RcEntitlement, type RcSubscription } from './subscriptionSync';

// Server only. Asks RevenueCat (REST API v2) what a rider's subscription is
// and saves it in `subscriptions` (lib/subscriptionSync.ts works out what).
// The webhook (app/api/revenuecat) and the sync after a purchase
// (lib/actions/subscriptions.ts) both come here: neither trusts what it was
// told, only what RevenueCat's API says.
//
// Needs REVENUECAT_SECRET_KEY (a v2 secret key with read access to customer
// information: customers and subscriptions), REVENUECAT_PROJECT_ID (not a
// secret; in the dashboard's address) and CRON_SECRET, which
// save_subscription checks like the daily job's functions do.

const API = 'https://api.revenuecat.com/v2';

type RcList<T> = { items?: T[]; next_page?: string | null };

class RevenueCatError extends Error {}

function config() {
  const key = process.env.REVENUECAT_SECRET_KEY;
  const project = process.env.REVENUECAT_PROJECT_ID;
  const secret = process.env.CRON_SECRET;
  if (!key || !project || !secret) throw new RevenueCatError('Subscriptions aren’t set up on this server.');
  return { key, project, secret };
}

/** GET from RevenueCat; null on 404 (no such customer). */
async function rcGet<T>(key: string, url: string): Promise<T | null> {
  const response = await fetch(url.startsWith('http') ? url : `https://api.revenuecat.com${url}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
    cache: 'no-store',
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new RevenueCatError(`RevenueCat said ${response.status}${body?.message ? `: ${body.message}` : ''}`);
  }
  return (await response.json()) as T;
}

/** Every page of a RevenueCat list. */
async function rcList<T>(key: string, url: string): Promise<T[] | null> {
  const items: T[] = [];
  let next: string | null | undefined = url;
  for (let page = 0; next && page < 20; page += 1) {
    const list: RcList<T> | null = await rcGet<RcList<T>>(key, next);
    if (!list) return page === 0 ? null : items;
    items.push(...(list.items ?? []));
    next = list.next_page;
  }
  return items;
}

/** What RevenueCat has for a rider: active entitlements and subscriptions (both empty if it doesn't know them). */
async function fetchRider(key: string, project: string, riderId: string) {
  const base = `${API}/projects/${encodeURIComponent(project)}/customers/${encodeURIComponent(riderId)}`;
  const [customer, subscriptions] = await Promise.all([
    rcGet<{ active_entitlements?: RcList<RcEntitlement> }>(key, base),
    rcList<RcSubscription>(key, `${base}/subscriptions?limit=100`),
  ]);
  return { entitlements: customer?.active_entitlements?.items ?? [], subscriptions: subscriptions ?? [] };
}

/** A database client without a session: save_subscription checks the server's secret instead. */
function serverClient(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type SyncOutcome = 'saved' | 'ended' | 'none' | 'not_found';

/**
 * Saves what RevenueCat says about this rider's subscription. 'saved' (a
 * subscription, running or ended), 'ended' (RevenueCat has none any more, so
 * the saved one ends now), 'none' (never subscribed), or 'not_found' (not a
 * SwingArm rider). Throws if RevenueCat or the database can't be reached.
 */
export async function syncSubscription(riderId: string, now = new Date()): Promise<SyncOutcome> {
  const { key, project, secret } = config();
  const { entitlements, subscriptions } = await fetchRider(key, project, riderId);
  const state = subscriptionState(entitlements, subscriptions, now);
  const supabase = serverClient();

  if (!state) {
    const { data, error } = await supabase.rpc('end_subscription', { job_secret: secret, rider: riderId });
    if (error) throw new Error(`Couldn’t end the saved subscription: ${error.message}`);
    return data === 'ended' ? 'ended' : 'none';
  }

  const { data, error } = await supabase.rpc('save_subscription', {
    job_secret: secret,
    rider: riderId,
    p_store: state.store,
    p_product_id: state.product_id,
    p_period: state.period,
    p_expires_at: state.expires_at,
    p_will_renew: state.will_renew,
    p_in_trial: state.in_trial,
    p_billing_issue_at: state.billing_issue_at,
    p_first_purchased_at: state.first_purchased_at,
    p_management_url: state.management_url,
    p_sandbox: state.sandbox,
  });
  if (error) throw new Error(`Couldn’t save the subscription: ${error.message}`);
  return data === 'not_found' ? 'not_found' : 'saved';
}
