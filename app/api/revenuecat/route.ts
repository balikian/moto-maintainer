import { createHash, timingSafeEqual } from 'node:crypto';
import { syncSubscription } from '@/lib/revenuecat';
import { ridersInEvent, type RcWebhookEvent } from '@/lib/subscriptionSync';

// RevenueCat's webhook: it calls here when a rider buys, renews, cancels,
// has a billing issue, or their purchase moves to another account. The
// message isn't trusted: each rider it names is synced from RevenueCat's API
// (lib/revenuecat.ts). The dashboard's webhook sends "Authorization: Bearer
// <REVENUECAT_WEBHOOK_AUTH>", one value per environment. Anything but a 200
// makes RevenueCat retry (5 times, over about 80 minutes), so a failed sync
// answers 500. Syncing twice does no harm.

export const maxDuration = 60;

const sha256 = (value: string) => createHash('sha256').update(value).digest();

function authorized(header: string | null): boolean {
  const secret = process.env.REVENUECAT_WEBHOOK_AUTH;
  if (!secret || !header) return false;
  return timingSafeEqual(sha256(header), sha256(`Bearer ${secret}`));
}

export async function POST(request: Request) {
  if (!authorized(request.headers.get('authorization'))) {
    return new Response('Unauthorized', { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { event?: RcWebhookEvent } | null;
  if (!body?.event) return Response.json({ error: 'No event' }, { status: 400 });

  const riders = ridersInEvent(body.event);
  const results: Record<string, string> = {};
  const failed: string[] = [];
  for (const rider of riders) {
    try {
      results[rider] = await syncSubscription(rider);
    } catch (error) {
      failed.push(rider);
      console.error(`RevenueCat webhook (${body.event.type}, event ${body.event.id}): sync failed for ${rider}:`, error instanceof Error ? error.message : error);
    }
  }

  if (failed.length > 0) return Response.json({ error: 'Sync failed', failed }, { status: 500 });
  return Response.json({ type: body.event.type ?? null, results });
}
