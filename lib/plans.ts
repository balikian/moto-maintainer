import { daysBetween, parseIsoDate, toIsoDate } from './dates';
import {
  DEFAULT_BIKE_SETUP,
  genericTasksFor,
  hasStartPoint,
  isGenericTaskName,
  NO_START,
  type BikeSetup,
  type TaskBaseline,
  type TaskDefaults,
} from './maintenance';
import type { MaintenanceTask } from './types';

// SwingArm's two plans (decided 2026-12-02, ROADMAP.md section 6). Pure, so the
// app, the server actions and the daily job all decide the same way.
//
// Free: one bike, the generic starter tasks, up to FREE_CUSTOM_TASK_LIMIT
// custom tasks, reminders, the service log and history.
// Pro: every bike, manufacturer schedules, specs, the share link and printable
// history, spending, unlimited custom tasks.
//
// Going back to Free deletes nothing. The rider keeps one bike (their pick, or
// SwingArm's until they pick); the others are read-only. On that bike the
// manufacturer's tasks are paused and the starter tasks come back, counting
// from the matching manufacturer task's last service. Pro again reverses it.

export const PRO_PRICE_MONTHLY = '$3.99';
export const PRO_PRICE_YEARLY = '$29.99';
export const PRO_TRIAL_DAYS = 14;

/** Custom tasks a Free rider can add to their bike. Ones made on Pro keep working past it. */
export const FREE_CUSTOM_TASK_LIMIT = 5;

/** How many days before Pro ends the rider is told (email and push). */
export const PLAN_ENDING_NOTICE_DAYS = 5;

/** How long after Pro ended a "Pro has ended" notice may still go out (a missed run catches up, an old one doesn't). */
const PLAN_ENDED_NOTICE_DAYS = 14;

/** Where a task came from: the generic starter list, the manufacturer's schedule, or the rider. */
export type TaskSource = 'starter' | 'schedule' | 'custom';

const TASK_SOURCES: TaskSource[] = ['starter', 'schedule', 'custom'];

/** The task's source, or a guess from its name for a row without one. */
export function taskSource(task: { task_name: string; source?: string | null }): TaskSource {
  if (TASK_SOURCES.includes(task.source as TaskSource)) return task.source as TaskSource;
  return isGenericTaskName(task.task_name) ? 'starter' : 'custom';
}

/** Whether a task is paused (a manufacturer task on a Free bike): hidden and never reminded. */
export const isPaused = (task: { paused_at?: string | null }) => Boolean(task.paused_at);

// --- Which plan a rider is on ----------------------------------------------

/** Pro given by an admin (`pro_grants`): through `endsOn`, or for good if null. */
export type ProGrant = { endsOn: string | null };

/** A rider's `subscriptions` row, as far as the plan needs it. */
export type SubscriptionRow = { expires_at: string | null; will_renew: boolean | null };

/** A paid subscription (through RevenueCat), as of a moment. */
export type ProSubscription = {
  /** Pro hasn't run out yet. */
  active: boolean;
  /** The calendar day Pro runs out (its last day); null if it doesn't. */
  endsOn: string | null;
  /** It renews when it runs out, unless the rider cancels first. */
  renews: boolean;
};

/**
 * The subscription as of `now`. Pro lasts until the exact moment the store
 * says, so `active` is worked out from that; `endsOn` is its calendar day.
 */
export function subscriptionAt(row: SubscriptionRow | null | undefined, now: Date): ProSubscription | null {
  if (!row) return null;
  if (row.expires_at === null) return { active: true, endsOn: null, renews: row.will_renew === true };
  const expires = new Date(row.expires_at);
  if (Number.isNaN(expires.getTime())) return null;
  return { active: expires.getTime() > now.getTime(), endsOn: toIsoDate(expires), renews: row.will_renew === true };
}

export type PlanInput = {
  /** Founding riders have Pro for good. */
  founding: boolean;
  grant: ProGrant | null;
  subscription?: ProSubscription | null;
  /** `plan_settings.free_limits_start_on`: the first day Free's limits apply. Null: everyone has Pro. */
  freeLimitsStartOn: string | null;
  /** The calendar day it is ("YYYY-MM-DD"). */
  today: string;
};

/** Why a rider has Pro: founding rider, a subscription, an admin's grant, or everyone's free period. */
export type ProSource = 'founding' | 'subscription' | 'grant' | 'everyone';

export type Plan =
  | { pro: true; source: ProSource; /** The last day of Pro; null if it doesn't end. */ endsOn: string | null }
  | { pro: false; /** The last day the rider had Pro, if they had it; for the "Pro has ended" notice. */ endedOn: string | null };

/** The day before a calendar day. */
export function dayBefore(day: string): string {
  const date = parseIsoDate(day);
  if (!date) return day;
  return toIsoDate(new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1));
}

/**
 * Which plan a rider is on today. Of several ways to Pro, the one that lasts
 * longest counts; on a tie, a subscription comes before a grant, and both
 * before everyone's free period. A subscription that renews doesn't end.
 */
export function planFor({ founding, grant, subscription, freeLimitsStartOn, today }: PlanInput): Plan {
  if (founding) return { pro: true, source: 'founding', endsOn: null };

  const everyoneEndsOn = freeLimitsStartOn ? dayBefore(freeLimitsStartOn) : null;
  const ways: { source: ProSource; endsOn: string | null }[] = [];
  if (subscription?.active) ways.push({ source: 'subscription', endsOn: subscription.renews ? null : subscription.endsOn });
  if (grant && (grant.endsOn === null || grant.endsOn >= today)) ways.push({ source: 'grant', endsOn: grant.endsOn });
  if (!freeLimitsStartOn || today < freeLimitsStartOn) ways.push({ source: 'everyone', endsOn: everyoneEndsOn });

  if (ways.length > 0) {
    const longest = ways.find((way) => way.endsOn === null) ?? [...ways].sort((a, b) => b.endsOn!.localeCompare(a.endsOn!))[0];
    return { pro: true, ...longest };
  }

  const subscriptionEndedOn = subscription && !subscription.active ? subscription.endsOn : null;
  const ended = [grant?.endsOn ?? null, everyoneEndsOn, subscriptionEndedOn].filter((day): day is string => day !== null).sort();
  return { pro: false, endedOn: ended.at(-1) ?? null };
}

// --- The bike a Free rider keeps -------------------------------------------

/** Saved on the profile: the bike Free keeps, and whether SwingArm or the rider picked it. */
export type FreeBikeChoice = { freeBikeId: string | null; pickedBy: 'auto' | 'rider' | null };

export function cleanPickedBy(value: unknown): FreeBikeChoice['pickedBy'] {
  return value === 'auto' || value === 'rider' ? value : null;
}

/**
 * The bike a Free rider keeps tracking: their saved pick while it's one of
 * their bikes, else the bike they last had open, else their first (the one
 * the dashboard shows). `bikes` is in the order they were added.
 */
export function freeBikeFor(bikes: { id: string }[], choice: FreeBikeChoice, activeBikeId: string | null): string | null {
  const ids = new Set(bikes.map((bike) => bike.id));
  if (choice.freeBikeId && ids.has(choice.freeBikeId)) return choice.freeBikeId;
  if (activeBikeId && ids.has(activeBikeId)) return activeBikeId;
  return bikes[0]?.id ?? null;
}

/**
 * Whether the rider may pick a different bike for Free. On Pro, any time (it
 * takes effect when Pro ends). On Free, once if SwingArm made the pick; after
 * the rider's own pick it's locked, unless that bike is gone.
 */
export function canChangeFreeBike(plan: Plan, choice: FreeBikeChoice, bikes: { id: string }[]): boolean {
  if (plan.pro) return true;
  if (choice.pickedBy !== 'rider') return true;
  return !bikes.some((bike) => bike.id === choice.freeBikeId);
}

/** Whether the rider still needs to confirm or change SwingArm's pick (the card on Tasks). */
export function needsFreeBikeConfirm(plan: Plan, choice: FreeBikeChoice, bikes: { id: string }[]): boolean {
  return !plan.pro && bikes.length > 1 && canChangeFreeBike(plan, choice, bikes);
}

/** Whether the rider can change this bike: on Free, only the bike they keep. */
export function isBikeWritable(plan: Plan, freeBikeId: string | null, bikeId: string): boolean {
  return plan.pro || bikeId === freeBikeId;
}

/** What the server says when a Free rider tries to change another bike. */
export const READ_ONLY_BIKE_ERROR =
  'This bike is read-only on the Free plan, which tracks one bike. Its history is still in History. Pro tracks every bike.';

/** Whether a Free rider can add a bike (Free tracks one). */
export function canAddBike(plan: Plan, bikeCount: number): boolean {
  return plan.pro || bikeCount < 1;
}

export const ADD_BIKE_ERROR = 'The Free plan tracks one bike. Pro tracks every bike in your garage.';

/** Whether a Free rider can add another custom task to this bike's tasks. */
export function canAddCustomTask(plan: Plan, bikeTasks: { task_name: string; source?: string | null; paused_at?: string | null }[]): boolean {
  if (plan.pro) return true;
  return bikeTasks.filter((task) => !isPaused(task) && taskSource(task) === 'custom').length < FREE_CUSTOM_TASK_LIMIT;
}

export const CUSTOM_TASK_LIMIT_ERROR = `The Free plan has up to ${FREE_CUSTOM_TASK_LIMIT} custom tasks per bike. Pro has as many as you like.`;

export const PRO_ONLY_ERROR = 'That’s part of SwingArm Pro.';

// --- Switching a bike's tasks between plans --------------------------------

export type PlanTask = Pick<MaintenanceTask, 'id' | 'task_name' | 'last_performed_mileage' | 'last_performed_date'> & {
  source?: string | null;
  paused_at?: string | null;
};

const lower = (name: string) => name.replace(/\s+/g, ' ').trim().toLowerCase();

/** A name that says the part is replaced or renewed, not just checked. */
const RENEWS = /\b(replace|replacing|change|changing|renew|exchange|flush|drain|refill)/;

/**
 * Which manufacturer tasks each starter task stands in for, by name. A
 * "Replace…" starter only matches tasks that replace too: checking the oil
 * level isn't an oil change.
 */
const STARTER_MATCHES: Record<string, (name: string) => boolean> = {
  'replace engine oil and filter': (name) =>
    /\boil\b/.test(name) && !/\b(fork|final|gear|shaft|bevel|transmission|primary|brake|chain|rear drive|hydraulic)\b/.test(name),
  'check tire pressure and tread': (name) => /\b(tire|tyre)s?\b/.test(name),
  'check brake pads and discs': (name) => /\bbrake/.test(name) && /\b(pad|disc|disk|lining|shoe)s?\b/.test(name),
  'replace brake fluid': (name) => /\bbrake fluid\b/.test(name),
  'lubricate and adjust cables and controls': (name) => /\b(cable|lever|control|pivot)s?\b/.test(name),
  'check battery and terminals': (name) => /\bbatter(y|ies)\b/.test(name),
  'replace air filter': (name) => /\bair (filter|cleaner|element)/.test(name),
  'replace spark plugs': (name) => /\bspark ?plugs?\b|\bplugs\b/.test(name),
  'check steering and wheel bearings': (name) => /\b(steering|bearing|head ?stock)/.test(name),
  'check valve clearance': (name) => /\bvalves?\b/.test(name) && !/\b(tire|tyre)\b/.test(name),
  'clean, lube and adjust chain': (name) => /\bchain\b/.test(name) && !/\b(cam|timing)\b/.test(name),
  'check drive belt': (name) => /\bbelt\b/.test(name) && !/\b(cam|timing)\b/.test(name),
  'replace final drive oil': (name) => /\b(final drive|bevel|shaft drive|rear drive|gear oil)\b/.test(name),
  'replace coolant': (name) => /\b(coolant|antifreeze)\b/.test(name),
};

/** The starter names from before the list was expanded (still on older bikes), as today's names. */
const LEGACY_STARTER_NAMES: Record<string, string> = {
  'engine oil & filter': 'replace engine oil and filter',
  'chain clean & tension': 'clean, lube and adjust chain',
  'valve clearance check': 'check valve clearance',
};

/** A task name for comparing starter tasks: lowercased, with an older starter name as today's. */
const starterKey = (name: string) => LEGACY_STARTER_NAMES[lower(name)] ?? lower(name);

/** Whether a manufacturer task does the job of this starter task (so its last service carries over). */
export function starterMatches(starterName: string, taskName: string): boolean {
  const starter = starterKey(starterName);
  const name = lower(taskName);
  const match = STARTER_MATCHES[starter];
  if (!match || !match(name)) return false;
  return !starter.startsWith('replace') || RENEWS.test(name);
}

/** A guess at the bike's final drive and cooling from its task names, for which starter tasks it needs. */
export function guessSetup(taskNames: string[]): BikeSetup {
  const names = taskNames.map(lower);
  const finalDrive = names.some((name) => /\bbelt\b/.test(name) && !/\b(cam|timing)\b/.test(name))
    ? 'belt'
    : names.some((name) => /\b(final drive|bevel|shaft drive|drive shaft)\b/.test(name))
      ? 'shaft'
      : names.some((name) => /\bchain\b/.test(name) && !/\b(cam|timing)\b/.test(name))
        ? 'chain'
        : DEFAULT_BIKE_SETUP.finalDrive;
  const cooling = names.some((name) => /\b(coolant|radiator|antifreeze)\b/.test(name)) ? 'liquid' : 'air';
  return { finalDrive, cooling };
}

/** The newer of two start points (by day, then miles). */
function newer(a: TaskBaseline, b: TaskBaseline): TaskBaseline {
  if (!hasStartPoint(b)) return a;
  if (!hasStartPoint(a)) return b;
  const byDay = (b.last_performed_date ?? '').localeCompare(a.last_performed_date ?? '');
  if (byDay !== 0) return byDay > 0 ? b : a;
  return Number(b.last_performed_mileage) > Number(a.last_performed_mileage) ? b : a;
}

const baselineOf = (task: PlanTask): TaskBaseline => ({
  last_performed_mileage: task.last_performed_mileage,
  last_performed_date: task.last_performed_date,
});

export type StarterAddition = TaskDefaults & TaskBaseline;

/** Bringing a bike to Free: manufacturer tasks to pause and starter tasks to add. */
export type FreeSwitch = { pause: string[]; add: StarterAddition[] };

/**
 * Brings a bike's checklist to Free: its manufacturer tasks are paused, and
 * the starter tasks it doesn't have come back, each counting from the newest
 * start point among the manufacturer tasks it stands in for (none: no start
 * point, so the rider is asked). Nothing to do on a bike without manufacturer
 * tasks, or one already switched.
 */
export function planFreeSwitch(tasks: PlanTask[]): FreeSwitch {
  const schedule = tasks.filter((task) => !isPaused(task) && taskSource(task) === 'schedule');
  if (schedule.length === 0) return { pause: [], add: [] };

  const staying = new Set(tasks.filter((task) => !isPaused(task) && taskSource(task) !== 'schedule').map((task) => starterKey(task.task_name)));
  const add = genericTasksFor(guessSetup(tasks.map((task) => task.task_name)))
    .filter((starter) => !staying.has(starterKey(starter.task_name)))
    .map((starter) => ({
      ...starter,
      ...schedule
        .filter((task) => starterMatches(starter.task_name, task.task_name))
        .reduce<TaskBaseline>((best, task) => newer(best, baselineOf(task)), NO_START),
    }));
  return { pause: schedule.map((task) => task.id), add };
}

/** Moves a removed starter task's service records to the manufacturer task it stood in for. */
export type Relink = { from: string; to: string };

/** Bringing a bike back to Pro: tasks to unpause, newer start points they take, records to move, and starter tasks to remove. */
export type ProSwitch = { unpause: string[]; baselines: ({ id: string } & TaskBaseline)[]; relink: Relink[]; remove: string[] };

/**
 * Brings a bike's checklist back to Pro: its paused manufacturer tasks come
 * back, each taking a newer start point from the starter tasks that stood in
 * for it (service logged while on Free), and those starter tasks are removed.
 * Their service records move to the first manufacturer task each stood in
 * for, so History keeps them as that task's service. Starter tasks that stood
 * in for nothing are removed too if they have no start point (the switch to
 * Free added them and they were never used); used ones stay.
 */
export function planProSwitch(tasks: PlanTask[]): ProSwitch {
  const paused = tasks.filter(isPaused);
  if (paused.length === 0) return { unpause: [], baselines: [], relink: [], remove: [] };

  const starters = tasks.filter((task) => !isPaused(task) && taskSource(task) === 'starter');
  const baselines: ProSwitch['baselines'] = [];
  const covering = new Map<string, string>();
  for (const task of paused) {
    const standIns = starters.filter((starter) => starterMatches(starter.task_name, task.task_name));
    for (const starter of standIns) if (!covering.has(starter.id)) covering.set(starter.id, task.id);
    const own = baselineOf(task);
    const best = standIns.reduce<TaskBaseline>((current, starter) => newer(current, baselineOf(starter)), own);
    if (best !== own) baselines.push({ id: task.id, ...best });
  }
  const unused = starters.filter((starter) => !covering.has(starter.id) && !hasStartPoint(baselineOf(starter)));
  return {
    unpause: paused.map((task) => task.id),
    baselines,
    relink: [...covering].map(([from, to]) => ({ from, to })),
    remove: [...covering.keys(), ...unused.map((starter) => starter.id)],
  };
}

/** Everything one rider's checklists and Free pick need to match their plan, for `apply_plan_changes`. */
export type PlanChanges = {
  /** Saves SwingArm's pick for Free (picked by 'auto'); null leaves the profile as it is. */
  freeBikeId: string | null;
  /** Back on Pro: forget SwingArm's pick, so the next time Pro ends it picks the bike open then. A rider's own pick stays. */
  clearAutoPick: boolean;
  pause: string[];
  unpause: string[];
  baselines: ({ id: string } & TaskBaseline)[];
  add: (StarterAddition & { motorcycle_id: string })[];
  relink: Relink[];
  remove: string[];
};

export type PlanRider = {
  plan: Plan;
  choice: FreeBikeChoice;
  activeBikeId: string | null;
  /** In the order they were added. */
  bikes: { id: string }[];
  tasks: (PlanTask & { motorcycle_id: string })[];
};

/**
 * What has to change for a rider's garage to match their plan, or null if it
 * already does. Free: SwingArm's pick is saved if there isn't a valid one,
 * and that bike switches to the starter tasks (other bikes are left as they
 * are: read-only, not reminded). Pro: every bike with paused tasks switches back.
 */
export function planChangesFor({ plan, choice, activeBikeId, bikes, tasks }: PlanRider): PlanChanges | null {
  const changes: PlanChanges = { freeBikeId: null, clearAutoPick: false, pause: [], unpause: [], baselines: [], add: [], relink: [], remove: [] };
  const tasksOf = (bikeId: string) => tasks.filter((task) => task.motorcycle_id === bikeId);

  if (plan.pro) {
    changes.clearAutoPick = choice.pickedBy === 'auto';
    for (const bike of bikes) {
      const back = planProSwitch(tasksOf(bike.id));
      changes.unpause.push(...back.unpause);
      changes.baselines.push(...back.baselines);
      changes.relink.push(...back.relink);
      changes.remove.push(...back.remove);
    }
  } else {
    const freeBikeId = freeBikeFor(bikes, choice, activeBikeId);
    if (freeBikeId) {
      if (freeBikeId !== choice.freeBikeId) changes.freeBikeId = freeBikeId;
      const free = planFreeSwitch(tasksOf(freeBikeId));
      changes.pause.push(...free.pause);
      changes.add.push(...free.add.map((task) => ({ ...task, motorcycle_id: freeBikeId })));
    }
  }

  const empty =
    !changes.freeBikeId &&
    !changes.clearAutoPick &&
    [changes.pause, changes.unpause, changes.baselines, changes.add, changes.relink, changes.remove].every((list) => list.length === 0);
  return empty ? null : changes;
}

// --- Telling the rider -----------------------------------------------------

/**
 * Whether Pro ending changes anything the rider would notice in their
 * reminders and checklist: more than one bike, or manufacturer tasks.
 * Others aren't emailed about it.
 */
export function planEndAffects(bikes: { id: string }[], tasks: { task_name: string; source?: string | null }[]): boolean {
  return bikes.length > 1 || tasks.some((task) => taskSource(task) === 'schedule');
}

export type PlanNotice =
  | { key: string; kind: 'ending'; endsOn: string }
  | { key: string; kind: 'ended'; endedOn: string };

/**
 * The plan notice due today, if any: "Pro ends on …" in the days before an
 * end date (the free period's or a grant's), and "Pro has ended" once after.
 * Each goes once (its key), and only to riders it affects. A cancelled
 * subscription gets no "Pro ends on …": the store or Link already tells the
 * rider (decided 2026-12-10). It does get "Pro has ended", which says what
 * changed in their garage.
 */
export function planNoticeFor(plan: Plan, affected: boolean, today: string, sent: Set<string>): PlanNotice | null {
  if (!affected) return null;
  const todayDate = parseIsoDate(today);
  if (!todayDate) return null;

  if (plan.pro && plan.source !== 'founding' && plan.source !== 'subscription' && plan.endsOn) {
    const end = parseIsoDate(plan.endsOn);
    const daysLeft = end ? daysBetween(todayDate, end) : -1;
    const key = `plan-ending:${plan.endsOn}`;
    if (daysLeft >= 0 && daysLeft <= PLAN_ENDING_NOTICE_DAYS && !sent.has(key)) return { key, kind: 'ending', endsOn: plan.endsOn };
  }
  if (!plan.pro && plan.endedOn) {
    const ended = parseIsoDate(plan.endedOn);
    const daysSince = ended ? daysBetween(ended, todayDate) : -1;
    const key = `plan-ended:${plan.endedOn}`;
    if (daysSince >= 1 && daysSince <= PLAN_ENDED_NOTICE_DAYS && !sent.has(key)) return { key, kind: 'ended', endedOn: plan.endedOn };
  }
  return null;
}
