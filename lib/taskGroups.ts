import type { TaskDueState } from './maintenance';
import type { MaintenanceTask } from './types';

// Manufacturer schedules list every check on its own ("Check radiator fan
// function", "Check tightness of safety-relevant screws and nuts"), so a
// Norden 901 has 39 tasks. Quick checks that share an interval and a start
// point are done together at the same visit, so they're shown as one
// inspection and logged with one tap. Real jobs (oil, filters, chain, brakes,
// valves, tires) keep their own cards.

/** Names that start like a look-and-see check. */
const CHECK_START = /^(final check|check|inspect|test|verify|examine|read out|look|visual|control)\b/;

/** Doing something to the part, not just looking at it: that's a job. */
const JOB_WORDS = /\b(replace|change|renew|clean|lubricate|lube|grease|adjust|bleed|flush|drain|rebuild|repack|re-pack|top up|service|tension)\b/;

/** Checks riders care about on their own, even when the manual calls them a check. */
const KEY_PARTS = /\b(valve|brake pads?|pads|tires?|tyres?|chain|sprockets?|belt|spark)\b/;

/**
 * Whether a task is a quick check (look, test, read out) rather than a job
 * that replaces, adjusts or services something, or a check of a key part
 * like the valves, brake pads, tires or chain.
 */
export function isInspection(taskName: string): boolean {
  const name = taskName.replace(/\s+/g, ' ').trim().toLowerCase();
  return CHECK_START.test(name) && !JOB_WORDS.test(name) && !KEY_PARTS.test(name);
}

type Entry<T> = { task: T; dueState: TaskDueState };

/** One task on its own, or several checks shown and logged as one inspection. */
export type TaskItem<T> =
  | { kind: 'task'; entry: Entry<T> }
  | { kind: 'inspection'; key: string; entries: Entry<T>[]; dueState: TaskDueState };

type GroupableTask = Pick<
  MaintenanceTask,
  'id' | 'task_name' | 'interval_mileage' | 'interval_months' | 'last_performed_mileage' | 'last_performed_date'
>;

/** Checks with the same intervals and start point come due together. */
const groupKey = (task: GroupableTask) =>
  [task.interval_mileage, task.interval_months, task.last_performed_mileage ?? '', task.last_performed_date ?? ''].join('|');

/**
 * Folds checks that come due together (same intervals and start point) into
 * one inspection item, where there are at least two of them. The order of
 * `entries` is kept: an inspection takes the place of its first (most due)
 * check, and its due state is that check's.
 */
export function groupInspections<T extends GroupableTask>(entries: Entry<T>[]): TaskItem<T>[] {
  const groups = new Map<string, Entry<T>[]>();
  for (const entry of entries) {
    if (!isInspection(entry.task.task_name)) continue;
    const key = groupKey(entry.task);
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }

  const items: TaskItem<T>[] = [];
  const placed = new Set<string>();
  for (const entry of entries) {
    const key = isInspection(entry.task.task_name) ? groupKey(entry.task) : null;
    const group = key === null ? undefined : groups.get(key);
    if (key === null || !group || group.length < 2) {
      items.push({ kind: 'task', entry });
    } else if (!placed.has(key)) {
      placed.add(key);
      items.push({ kind: 'inspection', key: `inspection:${key}`, entries: group, dueState: group[0].dueState });
    }
  }
  return items;
}

/**
 * Names for "Do it with": a task in an inspection is named as that
 * inspection, once, rather than listing its checks one by one.
 */
export function doItWithNames<T extends { id: string; task_name: string }>(tasks: T[], items: TaskItem<T>[]): string[] {
  const inspectionOf = new Map<string, string>();
  for (const item of items) {
    if (item.kind === 'inspection') {
      for (const { task } of item.entries) inspectionOf.set(task.id, `Inspection (${item.entries.length} checks)`);
    }
  }
  return [...new Set(tasks.map((task) => inspectionOf.get(task.id) ?? task.task_name))];
}

/** The tasks behind a list of items, in order. */
export function itemTasks<T>(items: TaskItem<T>[]): T[] {
  return items.flatMap((item) => (item.kind === 'task' ? [item.entry.task] : item.entries.map((entry) => entry.task)));
}
