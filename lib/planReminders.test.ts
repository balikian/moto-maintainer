import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { planNoticeContent } from './planNotice';
import { riderPlan, riderPlanChanges, riderPlanNotice, riderRemindedPart, withChanges } from './planReminders';
import { planDailyReminders, type ReminderBike, type ReminderRider, type ReminderTask } from './reminders';

const task = (id: string, task_name: string, source: string, overrides: Partial<ReminderTask> = {}): ReminderTask => ({
  id,
  task_name,
  interval_mileage: 4000,
  interval_months: 12,
  last_performed_mileage: 1000,
  last_performed_date: '2026-01-01',
  source,
  paused_at: null,
  ...overrides,
});

const bike = (id: string, model: string, tasks: ReminderTask[]): ReminderBike => ({
  id,
  year: 2024,
  make: 'Husqvarna',
  model,
  current_mileage: 9000,
  created_at: '2026-01-01T00:00:00Z',
  odometer_updated_at: '2027-04-01T00:00:00Z',
  stored_on: null,
  battery_type: null,
  tasks,
  spent: null,
});

const rider = (overrides: Partial<ReminderRider> = {}): ReminderRider => ({
  user_id: 'rider-1',
  email: 'rider@example.com',
  email_token: 'token',
  unit_system: 'imperial',
  task_reminders: true,
  odometer_reminders: true,
  monthly_summary: false,
  push_task_reminders: true,
  push_odometer_reminders: true,
  push: [],
  sent: [],
  bikes: [
    bike('norden', 'Norden 901', [
      task('oil', 'Change engine oil and filter', 'schedule', { last_performed_mileage: 6200, last_performed_date: '2026-10-01' }),
      task('fan', 'Check radiator fan function', 'schedule'),
    ]),
    bike('klx', 'KLX300', [task('klx-oil', 'Replace engine oil and filter', 'starter')]),
  ],
  founding: false,
  grant: null,
  free_bike_id: null,
  free_bike_picked_by: null,
  active_bike_id: 'norden',
  ...overrides,
});

const APRIL_2 = new Date(2027, 3, 2);
const LIMITS = '2027-04-01';

describe('riderPlan', () => {
  it('reads founding riders and grants from the job’s data', () => {
    assert.equal(riderPlan(rider(), LIMITS, APRIL_2).pro, false);
    assert.equal(riderPlan(rider({ founding: true }), LIMITS, APRIL_2).pro, true);
    assert.equal(riderPlan(rider({ grant: { ends_on: null } }), LIMITS, APRIL_2).pro, true);
    assert.equal(riderPlan(rider(), null, APRIL_2).pro, true);
  });

  it('reads subscriptions from the job’s data, to the moment they run out', () => {
    const renewing = rider({ subscription: { expires_at: new Date(2027, 3, 9).toISOString(), will_renew: true } });
    assert.deepEqual(riderPlan(renewing, LIMITS, APRIL_2), { pro: true, source: 'subscription', endsOn: null });
    const lapsed = rider({ subscription: { expires_at: new Date(2027, 3, 1, 18).toISOString(), will_renew: false } });
    assert.deepEqual(riderPlan(lapsed, LIMITS, APRIL_2), { pro: false, endedOn: '2027-04-01' });
  });

  it('sends a lapsed subscriber “Pro has ended”, but no “Pro ends” before', () => {
    const expires = new Date(2027, 3, 5, 9).toISOString();
    const cancelled = rider({ subscription: { expires_at: expires, will_renew: false } });
    assert.equal(riderPlanNotice(cancelled, riderPlan(cancelled, LIMITS, APRIL_2), APRIL_2), null);
    const april6 = new Date(2027, 3, 6, 12);
    assert.equal(riderPlanNotice(cancelled, riderPlan(cancelled, LIMITS, april6), april6)?.notice.kind, 'ended');
  });
});

describe('a Free rider’s reminders', () => {
  it('switch the kept bike to starter tasks first (imagined in a dry run)', () => {
    const before = rider();
    const plan = riderPlan(before, LIMITS, APRIL_2);
    const changes = riderPlanChanges(before, plan)!;
    assert.equal(changes.freeBikeId, 'norden');
    const after = withChanges(before, changes, APRIL_2);
    const norden = after.bikes.find((entry) => entry.id === 'norden')!;
    assert.ok(norden.tasks.find((entry) => entry.id === 'oil')!.paused_at);
    const starterOil = norden.tasks.find((entry) => entry.task_name === 'Replace engine oil and filter')!;
    assert.equal(starterOil.last_performed_mileage, 6200);
    assert.equal(riderPlanChanges(after, plan), null, 'nothing left to change');
  });

  it('cover only the kept bike, without paused tasks', () => {
    const switched = rider({
      free_bike_id: 'norden',
      free_bike_picked_by: 'auto',
      bikes: rider().bikes.map((entry) =>
        entry.id === 'norden'
          ? { ...entry, tasks: [...entry.tasks.map((t) => ({ ...t, paused_at: '2027-04-01T00:00:00Z' })), task('s-oil', 'Replace engine oil and filter', 'starter')] }
          : entry
      ),
    });
    const part = riderRemindedPart(switched, riderPlan(switched, LIMITS, APRIL_2));
    assert.deepEqual(part.bikes.map((entry) => entry.id), ['norden']);
    assert.deepEqual(part.bikes[0].tasks.map((entry) => entry.id), ['s-oil']);
    // The KLX's overdue oil change isn't reminded on Free.
    const daily = planDailyReminders(part, APRIL_2)!;
    assert.ok(daily.tasks.every((entry) => entry.bike.id === 'norden'));
  });

  it('cover every bike on Pro', () => {
    const pro = rider({ founding: true });
    assert.equal(riderRemindedPart(pro, riderPlan(pro, LIMITS, APRIL_2)).bikes.length, 2);
  });
});

describe('plan notices', () => {
  it('tell a rider with several bikes which bike Free keeps', () => {
    const switched = rider({ free_bike_id: 'norden', free_bike_picked_by: 'auto' });
    const details = riderPlanNotice(switched, riderPlan(switched, LIMITS, APRIL_2), APRIL_2)!;
    assert.equal(details.notice.kind, 'ended');
    assert.equal(details.bike.id, 'norden');
    const content = planNoticeContent(details);
    assert.equal(content.subject, 'SwingArm now tracks your Norden 901');
    assert.ok(content.paragraphs.some((sentence) => sentence.includes('change it once')));
    assert.ok(content.paragraphs.some((sentence) => sentence.includes('starter checklist')));
  });

  it('warn before Pro ends, with where to pick the bike', () => {
    const before = rider();
    const march27 = new Date(2027, 2, 27);
    const details = riderPlanNotice(before, riderPlan(before, LIMITS, march27), march27)!;
    assert.equal(details.notice.kind, 'ending');
    const content = planNoticeContent(details);
    assert.equal(content.subject, 'Your SwingArm Pro ends on Mar 31, 2027');
    assert.deepEqual(content.button, { label: 'Pick your bike', path: '/?view=more' });
  });

  it('aren’t sent to a rider with one bike on starter tasks, or twice', () => {
    const simple = rider({ bikes: [bike('klx', 'KLX300', [task('klx-oil', 'Replace engine oil and filter', 'starter')])] });
    assert.equal(riderPlanNotice(simple, riderPlan(simple, LIMITS, APRIL_2), APRIL_2), null);
    const told = rider({ sent: ['plan-ended:2027-03-31'] });
    assert.equal(riderPlanNotice(told, riderPlan(told, LIMITS, APRIL_2), APRIL_2), null);
  });
});
