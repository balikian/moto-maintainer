import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { sendEmail } from './email';
import { sendPush } from './push';
import { dailyPush, planNoticePush, type PushMessage } from './pushMessage';
import { toIsoDate } from './dates';
import { planNoticeContent } from './planNotice';
import { riderPlan, riderPlanChanges, riderPlanNotice, riderRemindedPart, withChanges } from './planReminders';
import type { PlanChanges } from './plans';
import {
  adminReviewEmail,
  dailyReminderEmail,
  monthlySummaryEmail,
  planNoticeEmail,
  type AdminReviewDigest,
  type Email,
  type EmailLinks,
} from './reminderEmail';
import {
  allReminders,
  isMonthlySummaryDay,
  lastMonthRange,
  planDailyReminders,
  planMonthlySummary,
  planPushReminders,
  PUSH_KEY_PREFIX,
  type DailyReminders,
  type ReminderRider,
} from './reminders';

// Server-only: the daily reminder run, called by /api/cron/reminders. Reads
// every rider's data through the `reminder_job_*` database functions (the job
// secret lets it in; the app holds no service-role key), claims each reminder
// before sending so none goes twice, and releases the claim if sending fails.
// Push goes to each of the rider's devices; devices the push service says are
// gone are deleted. Admins also get one email a day listing rider submissions
// waiting for review, when there are any (admin_review_digest).
//
// Plans (lib/plans.ts): first, each rider's garage is brought in line with
// their plan (reminder_job_apply_plan_changes), so a rider who went back to
// Free without opening SwingArm gets reminders for their starter tasks. Free
// riders hear only about the bike Free keeps; paused tasks never. Riders whose
// Pro is about to end, or just ended, get one notice each (lib/planNotice.ts).

/** Stays under Resend's free plan (100 a day, sign-in emails included). Leftovers go tomorrow. */
const MAX_EMAILS_PER_RUN = 80;
/** Resend allows a few requests a second. */
const SEND_GAP_MS = 600;

export type UnsubscribeKind = 'daily' | 'monthly' | 'all';

export type ReminderJobResult = {
  riders: number;
  sent: number;
  failed: number;
  /** True if the run stopped at MAX_EMAILS_PER_RUN. */
  capped: boolean;
  /** Riders sent a push (to at least one device), riders whose push failed, and gone devices deleted. */
  push: { sent: number; failed: number; removed: number };
  /** Admins emailed about submissions waiting for review. */
  admin: { sent: number; failed: number };
  /** Riders whose garage was brought in line with their plan (or would be, in a dry run), and failures. */
  plan: { switched: number; failed: number };
  errors: string[];
  /** Dry run only: what would be sent. */
  preview?: { to: string; subject: string; keys: string[] }[];
};

type Outgoing = { rider: ReminderRider; kind: 'daily' | 'monthly'; keys: string[]; build: (claimed: Set<string>) => Email };
type OutgoingPush = { rider: ReminderRider; keys: string[]; build: (claimed: Set<string>) => PushMessage };

function jobClient(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function linksFor(baseUrl: string, rider: ReminderRider, kind: UnsubscribeKind): EmailLinks & { oneClickUrl: string } {
  const query = `token=${encodeURIComponent(rider.email_token)}&type=${kind}`;
  return {
    appUrl: `${baseUrl}/`,
    settingsUrl: `${baseUrl}/?view=more`,
    unsubscribeUrl: `${baseUrl}/unsubscribe?${query}`,
    oneClickUrl: `${baseUrl}/api/unsubscribe?${query}`,
  };
}

/** Only the reminders whose keys were claimed. */
function onlyClaimed(reminders: DailyReminders, claimed: Set<string>): DailyReminders {
  return {
    tasks: reminders.tasks.filter((entry) => claimed.has(entry.key)),
    odometer: reminders.odometer.filter((entry) => claimed.has(entry.key)),
    storage: (reminders.storage ?? []).filter((entry) => claimed.has(entry.key)),
  };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runReminderJob({ secret, today, baseUrl, dryRun, onlyEmail }: {
  secret: string;
  today: Date;
  /** Where links in the emails point, e.g. https://swingarm.app */
  baseUrl: string;
  dryRun: boolean;
  /** For trying it out: handle only the rider with this email address. */
  onlyEmail?: string | null;
}): Promise<ReminderJobResult> {
  const supabase = jobClient();
  const monthly = isMonthlySummaryDay(today) ? lastMonthRange(today) : null;

  const settings = await supabase.from('plan_settings').select('free_limits_start_on').maybeSingle();
  if (settings.error) throw new Error(`Couldn't read plan settings: ${settings.error.message}`);
  const freeLimitsStartOn = (settings.data?.free_limits_start_on as string | null | undefined) ?? null;

  const loadRiders = async () => {
    const { data, error } = await supabase.rpc('reminder_job_data', {
      job_secret: secret,
      spend_from: monthly?.from ?? null,
      spend_to: monthly?.to ?? null,
    });
    if (error) throw new Error(`Couldn't read reminder data: ${error.message}`);
    return ((data ?? []) as ReminderRider[]).filter((rider) => !onlyEmail || rider.email.toLowerCase() === onlyEmail.toLowerCase());
  };
  let riders = await loadRiders();

  // Garages first: a dry run only imagines the changes; a real run makes them, then reads again for the new tasks' ids.
  const planResult = { switched: 0, failed: 0 };
  const planErrors: string[] = [];
  const toApply: { rider: ReminderRider; changes: PlanChanges }[] = [];
  riders = riders.map((rider) => {
    const changes = riderPlanChanges(rider, riderPlan(rider, freeLimitsStartOn, today));
    if (!changes) return rider;
    if (dryRun) {
      planResult.switched += 1;
      return withChanges(rider, changes, today);
    }
    toApply.push({ rider, changes });
    return rider;
  });
  for (const { rider, changes } of toApply) {
    const applied = await supabase.rpc('reminder_job_apply_plan_changes', {
      job_secret: secret,
      rider: rider.user_id,
      p_free_bike: changes.freeBikeId,
      p_pause: changes.pause,
      p_unpause: changes.unpause,
      p_baselines: changes.baselines,
      p_add: changes.add,
      p_remove: changes.remove,
    });
    if (applied.error) {
      planResult.failed += 1;
      planErrors.push(`plan changes for ${rider.user_id}: ${applied.error.message}`);
    } else {
      planResult.switched += 1;
    }
  }
  if (planResult.switched > 0 && !dryRun) riders = await loadRiders();

  const outgoing: Outgoing[] = [];
  const outgoingPush: OutgoingPush[] = [];
  for (const fullRider of riders) {
    const plan = riderPlan(fullRider, freeLimitsStartOn, today);

    // "Pro ends on …" or "Pro has ended", once, by email and push under the task reminder switches.
    const notice = riderPlanNotice(fullRider, plan, today);
    if (notice) {
      const content = planNoticeContent(notice);
      if (fullRider.task_reminders) {
        const links = linksFor(baseUrl, fullRider, 'daily');
        outgoing.push({ rider: fullRider, kind: 'daily', keys: [notice.notice.key], build: () => planNoticeEmail(content, links) });
      }
      if (fullRider.push.length > 0 && fullRider.push_task_reminders) {
        outgoingPush.push({ rider: fullRider, keys: [PUSH_KEY_PREFIX + notice.notice.key], build: () => planNoticePush(content) });
      }
    }

    // On Free, only the bike Free keeps; never a paused task.
    const rider = riderRemindedPart(fullRider, plan);
    const push = planPushReminders(rider, today);
    if (push) {
      outgoingPush.push({
        rider,
        keys: allReminders(push).map((entry) => entry.key),
        build: (claimed) => dailyPush(onlyClaimed(push, claimed), rider.unit_system, today),
      });
    }
    const daily = planDailyReminders(rider, today);
    if (daily) {
      const links = linksFor(baseUrl, rider, 'daily');
      outgoing.push({
        rider,
        kind: 'daily',
        keys: allReminders(daily).map((entry) => entry.key),
        build: (claimed) => dailyReminderEmail(onlyClaimed(daily, claimed), rider.unit_system, links, today),
      });
    }
    const summary = planMonthlySummary(rider, today);
    if (summary) {
      const links = linksFor(baseUrl, rider, 'monthly');
      outgoing.push({ rider, kind: 'monthly', keys: [summary.key], build: () => monthlySummaryEmail(summary, rider.unit_system, links) });
    }
  }

  const result: ReminderJobResult = {
    riders: riders.length,
    sent: 0,
    failed: 0,
    capped: false,
    push: { sent: 0, failed: 0, removed: 0 },
    admin: { sent: 0, failed: 0 },
    plan: planResult,
    errors: [...planErrors],
  };

  // Admins: what's waiting on the review page. A failure here is logged, not fatal to riders' reminders.
  const review = await supabase.rpc('admin_review_digest', { job_secret: secret });
  const digest = review.error ? null : (review.data as AdminReviewDigest);
  if (review.error) result.errors.push(`admin review digest: ${review.error.message}`);
  const adminEmail = digest ? adminReviewEmail(digest, `${baseUrl}/admin`) : null;
  const admins = adminEmail
    ? digest!.admins.filter((admin) => !onlyEmail || admin.email.toLowerCase() === onlyEmail.toLowerCase())
    : [];
  // Once a day per admin, so a second run the same day doesn't repeat it.
  const adminKey = `admin-review:${toIsoDate(today)}`;

  if (dryRun) {
    result.preview = [
      ...admins.map((admin) => ({ to: admin.email, subject: adminEmail!.subject, keys: [adminKey] })),
      ...outgoing.map((item) => ({ to: item.rider.email, subject: item.build(new Set(item.keys)).subject, keys: item.keys })),
      ...outgoingPush.map((item) => ({
        to: `push: ${item.rider.email} (${item.rider.push.length} ${item.rider.push.length === 1 ? 'device' : 'devices'})`,
        subject: item.build(new Set(item.keys)).title,
        keys: item.keys,
      })),
    ];
    return result;
  }

  for (const admin of admins) {
    const claim = await supabase.rpc('claim_reminders', { job_secret: secret, rider: admin.user_id, keys: [adminKey] });
    if (claim.error) {
      result.admin.failed += 1;
      result.errors.push(`admin claim for ${admin.user_id}: ${claim.error.message}`);
      continue;
    }
    if (((claim.data ?? []) as string[]).length === 0) continue; // Already sent today.

    const sent = await sendEmail({ to: admin.email, ...adminEmail! });
    if (sent.error) {
      result.admin.failed += 1;
      result.errors.push(`admin email to ${admin.user_id}: ${sent.error}`);
      await supabase.rpc('release_reminders', { job_secret: secret, rider: admin.user_id, keys: [adminKey] });
    } else {
      result.admin.sent += 1;
    }
    await pause(SEND_GAP_MS);
  }

  // Push first: it isn't capped like email, so a capped run still pushes everyone.
  for (const item of outgoingPush) {
    const { rider } = item;
    const claim = await supabase.rpc('claim_reminders', { job_secret: secret, rider: rider.user_id, keys: item.keys });
    if (claim.error) {
      result.push.failed += 1;
      result.errors.push(`push claim for ${rider.user_id}: ${claim.error.message}`);
      continue;
    }
    const claimed = new Set((claim.data ?? []) as string[]);
    if (claimed.size === 0) continue;

    const message = item.build(claimed);
    const sends = await Promise.all(rider.push.map((device) => sendPush(device, message)));
    const gone = rider.push.filter((_, index) => sends[index].gone).map((device) => device.endpoint);
    if (gone.length > 0) {
      const removed = await supabase.rpc('remove_push_subscriptions', { job_secret: secret, endpoints: gone });
      if (removed.error) result.errors.push(`removing gone devices for ${rider.user_id}: ${removed.error.message}`);
      else result.push.removed += gone.length;
    }

    // Logged even when another device got it, so a device that keeps failing shows up.
    for (const send of sends) if (send.error && !send.gone) result.errors.push(`push to ${rider.user_id}: ${send.error}`);

    if (sends.some((send) => !send.error)) {
      result.push.sent += 1;
    } else {
      // Nothing arrived. Try again tomorrow (devices that were gone are deleted by then).
      if (gone.length < sends.length) result.push.failed += 1;
      await supabase.rpc('release_reminders', { job_secret: secret, rider: rider.user_id, keys: [...claimed] });
    }
  }

  for (const item of outgoing) {
    if (result.sent + result.failed >= MAX_EMAILS_PER_RUN) {
      result.capped = true;
      break;
    }

    const claim = await supabase.rpc('claim_reminders', { job_secret: secret, rider: item.rider.user_id, keys: item.keys });
    if (claim.error) {
      result.failed += 1;
      result.errors.push(`claim for ${item.rider.user_id}: ${claim.error.message}`);
      continue;
    }
    const claimed = new Set((claim.data ?? []) as string[]);
    if (claimed.size === 0) continue; // Another run already sent these.

    const email = item.build(claimed);
    const links = linksFor(baseUrl, item.rider, item.kind);
    const sent = await sendEmail({
      to: item.rider.email,
      ...email,
      headers: {
        'List-Unsubscribe': `<${links.oneClickUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    });

    if (sent.error) {
      result.failed += 1;
      result.errors.push(`send to ${item.rider.user_id}: ${sent.error}`);
      await supabase.rpc('release_reminders', { job_secret: secret, rider: item.rider.user_id, keys: [...claimed] });
    } else {
      result.sent += 1;
    }
    await pause(SEND_GAP_MS);
  }

  return result;
}
