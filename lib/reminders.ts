import { daysBetween, parseIsoDate, toIsoDate } from './dates';
import { getTaskDueState, groupTasksByUrgency, type TaskDueState } from './maintenance';
import { cleanBatteryType, storageCheckInPeriod, type BatteryType } from './storage';
import { groupInspections, inspectionName } from './taskGroups';
import type { MaintenanceTask, UnitSystem } from './types';

// What the daily reminder job sends each rider. Pure: the job (lib/reminderJob.ts)
// feeds in what `reminder_job_data` returns and sends what comes out.
//
// Every reminder has a key, recorded in `notifications_sent` once sent, so it
// goes only once:
// - a task's "soon" and "overdue" emails, once each per service cycle (the
//   key includes the task's baseline, so logging service starts a new cycle),
//   starting a week after the bike was added;
// - a bike's odometer check-in, every 30 days the reading stays unchanged
//   (not while it's in storage);
// - a stored bike's battery check-in, every four weeks in storage, under the
//   task reminder switches;
// - the monthly summary, once per month.
//
// Push sends the same task and odometer reminders, under its own switches,
// with the keys prefixed `push:`, so each goes once by email and once by push.

export type ReminderTask = Pick<
  MaintenanceTask,
  'id' | 'task_name' | 'interval_mileage' | 'interval_months' | 'last_performed_mileage' | 'last_performed_date'
> & {
  /** Where it came from (lib/plans.ts taskSource); missing in older data. */
  source?: string | null;
  /** Set while paused on Free: never reminded. */
  paused_at?: string | null;
};

export type ReminderBike = {
  id: string;
  year: number;
  make: string;
  model: string;
  /** Null until the rider enters a reading. */
  current_mileage: number | null;
  /** Timestamp of when the bike was added. */
  created_at: string;
  /** Timestamp of the last odometer entry or confirmation. */
  odometer_updated_at: string;
  /** The day it went into storage; null (or missing) while it's on the road. */
  stored_on?: string | null;
  battery_type?: string | null;
  tasks: ReminderTask[];
  /** Services and spending in the summary's month; null outside the monthly window. */
  spent: { services: number; total: number } | null;
};

export type ReminderRider = {
  user_id: string;
  email: string;
  email_token: string;
  unit_system: UnitSystem;
  task_reminders: boolean;
  odometer_reminders: boolean;
  monthly_summary: boolean;
  push_task_reminders: boolean;
  push_odometer_reminders: boolean;
  /** The devices the rider turned push on for. */
  push: PushDevice[];
  /** Keys of reminders already sent. */
  sent: string[];
  bikes: ReminderBike[];
  // What decides the rider's plan (lib/plans.ts); missing in older data, which means Pro for everyone.
  founding?: boolean;
  grant?: { ends_on: string | null } | null;
  subscription?: { expires_at: string | null; will_renew: boolean | null } | null;
  free_bike_id?: string | null;
  free_bike_picked_by?: string | null;
  active_bike_id?: string | null;
};

/**
 * The part of a rider's garage their plan reminds them about: on Free only
 * the bike Free keeps (`freeBikeId`; the others are read-only), and never a
 * paused task. Pro: every bike.
 */
export function remindedPart(rider: ReminderRider, freeBikeId: string | null | 'all'): ReminderRider {
  return {
    ...rider,
    bikes: rider.bikes
      .filter((bike) => freeBikeId === 'all' || bike.id === freeBikeId)
      .map((bike) => ({ ...bike, tasks: bike.tasks.filter((task) => !task.paused_at) })),
  };
}

/**
 * A device the rider turned push on for, saved in `push_subscriptions`: a
 * browser's push address (its PushSubscription), or the phone app's Firebase
 * token, kept in `endpoint`.
 */
export type PushDevice =
  | { kind: 'web'; endpoint: string; p256dh: string; auth: string }
  | { kind: 'fcm'; endpoint: string };

export type TaskReminder = {
  key: string;
  kind: 'soon' | 'overdue';
  bike: ReminderBike;
  task: ReminderTask;
  dueState: TaskDueState;
};

export type OdometerReminder = { key: string; bike: ReminderBike; daysSince: number };

export type StorageReminder = { key: string; bike: ReminderBike; storedOn: string; battery: BatteryType | null };

/** The daily email: tasks that just turned Soon/Urgent or Overdue, stale odometers, and stored bikes' battery checks. */
export type DailyReminders = { tasks: TaskReminder[]; odometer: OdometerReminder[]; storage?: StorageReminder[] };

/** Every reminder in a day's email or push. */
export const allReminders = ({ tasks, odometer, storage = [] }: DailyReminders) => [...tasks, ...odometer, ...storage];

/** A line in a reminder: one task, or a bike's checks that come due together as one inspection. */
export type ReminderLine = {
  bike: ReminderBike;
  kind: TaskReminder['kind'];
  dueState: TaskDueState;
  /** The task's name, or "Inspection (12 checks)". */
  name: string;
  /** An inspection's checks by name; empty for a single task. */
  checks: string[];
};

/**
 * The day's task reminders as lines, with each bike's checks that come due together
 * folded into one inspection (lib/taskGroups.ts), as on the Tasks screen. Display
 * only: each check still has its own key, so it's sent once as before.
 */
export function reminderLines(tasks: TaskReminder[]): ReminderLine[] {
  return groupInspections(tasks, (entry) => entry.bike.id).map((item) => {
    if (item.kind === 'task') {
      const { bike, kind, dueState, task } = item.entry;
      return { bike, kind, dueState, name: task.task_name, checks: [] };
    }
    const [first] = item.entries;
    return {
      bike: first.bike,
      kind: first.kind,
      dueState: item.dueState,
      name: inspectionName(item.entries.length),
      checks: item.entries.map((entry) => entry.task.task_name),
    };
  });
}

export type MonthlySummaryBike = {
  bike: ReminderBike;
  services: number;
  spent: number;
  needsAttention: { task: ReminderTask; dueState: TaskDueState }[];
};

export type MonthlySummary = {
  key: string;
  /** The month summarized, "YYYY-MM". */
  month: string;
  bikes: MonthlySummaryBike[];
};

/** Days without an odometer update before the check-in, and between repeats. */
export const ODOMETER_CHECK_IN_DAYS = 30;

/**
 * No task reminders for a bike until it's been in the garage this long, so
 * the rider can log past service, apply a schedule or change intervals
 * before hearing that everything is overdue (e.g. after counting from new).
 * Tasks without a start point never send reminders.
 */
export const NEW_BIKE_GRACE_DAYS = 7;

/** Push reminders' keys are the email's with this in front. */
export const PUSH_KEY_PREFIX = 'push:';

/** The monthly summary goes out on one of the month's first days (a missed run catches up). */
const MONTHLY_SUMMARY_LAST_DAY = 3;

function taskKey(task: ReminderTask, kind: TaskReminder['kind']): string {
  const baseline = `${task.last_performed_date ?? ''}@${task.last_performed_mileage}`;
  return `task:${task.id}:${baseline}:${kind}`;
}

/** The new task and odometer reminders for one rider's email today, or null if there are none. */
export function planDailyReminders(rider: ReminderRider, today: Date): DailyReminders | null {
  return planDaily(rider, today, { tasks: rider.task_reminders, odometer: rider.odometer_reminders, keyPrefix: '' });
}

/** The same for push, or null if there are none or the rider has no push devices. */
export function planPushReminders(rider: ReminderRider, today: Date): DailyReminders | null {
  if (rider.push.length === 0) return null;
  return planDaily(rider, today, {
    tasks: rider.push_task_reminders,
    odometer: rider.push_odometer_reminders,
    keyPrefix: PUSH_KEY_PREFIX,
  });
}

function planDaily(
  rider: ReminderRider,
  today: Date,
  channel: { tasks: boolean; odometer: boolean; keyPrefix: string }
): DailyReminders | null {
  const sent = new Set(rider.sent);
  const tasks: TaskReminder[] = [];
  const odometer: OdometerReminder[] = [];
  const storage: StorageReminder[] = [];

  for (const bike of rider.bikes) {
    const added = parseIsoDate(bike.created_at);
    const settledIn = !added || daysBetween(added, today) >= NEW_BIKE_GRACE_DAYS;
    if (channel.tasks && settledIn) {
      for (const task of bike.tasks) {
        const dueState = getTaskDueState(task, bike.current_mileage, today);
        if (dueState.status === 'Healthy' || dueState.status === 'NoStart') continue;
        const kind = dueState.status === 'Overdue' ? 'overdue' : 'soon';
        const key = channel.keyPrefix + taskKey(task, kind);
        if (!sent.has(key)) tasks.push({ key, kind, bike, task, dueState });
      }
    }

    // A stored bike isn't ridden, so its odometer can wait; its battery can't.
    if (bike.stored_on) {
      const period = storageCheckInPeriod(bike.stored_on, today);
      const key = `${channel.keyPrefix}storage:${bike.id}:${bike.stored_on}:${period}`;
      if (channel.tasks && period >= 1 && !sent.has(key)) {
        storage.push({ key, bike, storedOn: bike.stored_on, battery: cleanBatteryType(bike.battery_type) });
      }
    } else if (channel.odometer) {
      const updated = parseIsoDate(bike.odometer_updated_at);
      const daysSince = updated ? daysBetween(updated, today) : 0;
      const period = Math.floor(daysSince / ODOMETER_CHECK_IN_DAYS);
      const key = `${channel.keyPrefix}odometer:${bike.id}:${bike.odometer_updated_at}:${period}`;
      if (period >= 1 && !sent.has(key)) odometer.push({ key, bike, daysSince });
    }
  }

  // Overdue first, then most due.
  tasks.sort(
    (a, b) =>
      Number(b.kind === 'overdue') - Number(a.kind === 'overdue') ||
      (a.dueState.fractionRemaining ?? 0) - (b.dueState.fractionRemaining ?? 0)
  );
  return tasks.length > 0 || odometer.length > 0 || storage.length > 0 ? { tasks, odometer, storage } : null;
}

/** A bike's Tasks on the dashboard (GarageApp reads `bike` and `odometer`), with its odometer box open if asked. */
export function bikePath(bikeId: string, updateOdometer = false): string {
  return `/?bike=${encodeURIComponent(bikeId)}${updateOdometer ? '&odometer=update' : ''}`;
}

/**
 * Where a daily reminder's button or tap goes: the bike, when it's about one
 * (with its odometer box open if that's all it asks for), else Garage, which
 * lists every bike with what it needs.
 */
export function dailyReminderPath(reminders: DailyReminders): string {
  const bikeIds = new Set(allReminders(reminders).map((entry) => entry.bike.id));
  if (bikeIds.size !== 1) return '/?view=garage';
  const [bikeId] = bikeIds;
  return bikePath(bikeId, reminders.odometer.length === allReminders(reminders).length);
}

/** The first day of last month and of this month, for `reminder_job_data`'s spending window. */
export function lastMonthRange(today: Date): { from: string; to: string; month: string } {
  const thisMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const lastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  return { from: toIsoDate(lastMonth), to: toIsoDate(thisMonth), month: toIsoDate(lastMonth).slice(0, 7) };
}

/** Whether today is in the window when monthly summaries go out. */
export function isMonthlySummaryDay(today: Date): boolean {
  return today.getDate() <= MONTHLY_SUMMARY_LAST_DAY;
}

/** Last month's summary for one rider, or null if it isn't due, is off, or was sent. */
export function planMonthlySummary(rider: ReminderRider, today: Date): MonthlySummary | null {
  if (!rider.monthly_summary || !isMonthlySummaryDay(today) || rider.bikes.length === 0) return null;
  const { month } = lastMonthRange(today);
  const key = `monthly:${month}`;
  if (rider.sent.includes(key)) return null;

  return {
    key,
    month,
    bikes: rider.bikes.map((bike) => ({
      bike,
      services: bike.spent?.services ?? 0,
      spent: Number(bike.spent?.total ?? 0),
      needsAttention: groupTasksByUrgency(bike.tasks, bike.current_mileage, today).needsAttention,
    })),
  };
}
