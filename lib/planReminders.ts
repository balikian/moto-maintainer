import { toIsoDate } from './dates';
import {
  cleanPickedBy,
  freeBikeFor,
  planChangesFor,
  planEndAffects,
  planFor,
  planNoticeFor,
  subscriptionAt,
  taskSource,
  type FreeBikeChoice,
  type Plan,
  type PlanChanges,
  type PlanNotice,
} from './plans';
import { remindedPart, type ReminderBike, type ReminderRider } from './reminders';

// The daily job's side of the plans (lib/plans.ts): each rider's plan from
// `reminder_job_data`, the changes their garage needs (made before reminders
// are worked out, so a rider who hasn't opened SwingArm since Pro ended still
// hears about their starter tasks), the part of the garage to remind about,
// and the "Pro ends" / "Pro has ended" notice.

export function riderChoice(rider: ReminderRider): FreeBikeChoice {
  return { freeBikeId: rider.free_bike_id ?? null, pickedBy: cleanPickedBy(rider.free_bike_picked_by) };
}

export function riderPlan(rider: ReminderRider, freeLimitsStartOn: string | null, today: Date): Plan {
  return planFor({
    founding: rider.founding === true,
    grant: rider.grant ? { endsOn: rider.grant.ends_on ?? null } : null,
    subscription: subscriptionAt(rider.subscription, today),
    freeLimitsStartOn,
    today: toIsoDate(today),
  });
}

/** What the rider's garage needs for their plan, or null if nothing. */
export function riderPlanChanges(rider: ReminderRider, plan: Plan): PlanChanges | null {
  return planChangesFor({
    plan,
    choice: riderChoice(rider),
    activeBikeId: rider.active_bike_id ?? null,
    bikes: rider.bikes,
    tasks: rider.bikes.flatMap((bike) => bike.tasks.map((task) => ({ ...task, motorcycle_id: bike.id }))),
  });
}

/**
 * The rider as if the changes were made, for a dry run (which writes nothing).
 * Added starter tasks get made-up ids; nothing is claimed in a dry run.
 */
export function withChanges(rider: ReminderRider, changes: PlanChanges, now: Date): ReminderRider {
  const pause = new Set(changes.pause);
  const unpause = new Set(changes.unpause);
  const remove = new Set(changes.remove);
  const baselines = new Map(changes.baselines.map(({ id, ...baseline }) => [id, baseline]));
  const pausedAt = now.toISOString();
  return {
    ...rider,
    free_bike_id: changes.freeBikeId ?? (changes.clearAutoPick ? null : rider.free_bike_id),
    free_bike_picked_by: changes.freeBikeId ? 'auto' : changes.clearAutoPick ? null : rider.free_bike_picked_by,
    bikes: rider.bikes.map((bike) => ({
      ...bike,
      tasks: [
        ...bike.tasks
          .filter((task) => !remove.has(task.id))
          .map((task) => ({
            ...task,
            ...baselines.get(task.id),
            paused_at: pause.has(task.id) ? pausedAt : unpause.has(task.id) ? null : task.paused_at,
          })),
        ...changes.add
          .filter((task) => task.motorcycle_id === bike.id)
          .map((task) => ({
            id: `new:${bike.id}:${task.task_name}`,
            task_name: task.task_name,
            interval_mileage: task.interval_mileage,
            interval_months: task.interval_months,
            last_performed_mileage: task.last_performed_mileage,
            last_performed_date: task.last_performed_date,
            source: 'starter',
            paused_at: null,
          })),
      ],
    })),
  };
}

/** The bike Free keeps for this rider (null without bikes). */
export function riderFreeBike(rider: ReminderRider): ReminderBike | null {
  const id = freeBikeFor(rider.bikes, riderChoice(rider), rider.active_bike_id ?? null);
  return rider.bikes.find((bike) => bike.id === id) ?? null;
}

/** The part of the garage the rider's plan reminds them about. */
export function riderRemindedPart(rider: ReminderRider, plan: Plan): ReminderRider {
  return remindedPart(rider, plan.pro ? 'all' : (riderFreeBike(rider)?.id ?? null));
}

/** What a plan notice says about the rider's garage. */
export type PlanNoticeDetails = {
  notice: PlanNotice;
  /** The bike Free keeps. */
  bike: ReminderBike;
  /** Free tracks one of several bikes. */
  severalBikes: boolean;
  /** That bike has manufacturer tasks, which pause on Free. */
  manufacturerTasks: boolean;
};

/** The plan notice due for this rider today, with what it needs to say, or null. */
export function riderPlanNotice(rider: ReminderRider, plan: Plan, today: Date): PlanNoticeDetails | null {
  const tasks = rider.bikes.flatMap((bike) => bike.tasks);
  const notice = planNoticeFor(plan, planEndAffects(rider.bikes, tasks), toIsoDate(today), new Set(rider.sent));
  const bike = riderFreeBike(rider);
  if (!notice || !bike) return null;
  return {
    notice,
    bike,
    severalBikes: rider.bikes.length > 1,
    manufacturerTasks: bike.tasks.some((task) => taskSource(task) === 'schedule'),
  };
}
