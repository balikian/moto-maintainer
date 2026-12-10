import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NO_START } from './maintenance';
import {
  canAddBike,
  canAddCustomTask,
  canChangeFreeBike,
  dayBefore,
  FREE_CUSTOM_TASK_LIMIT,
  freeBikeFor,
  guessSetup,
  isBikeWritable,
  needsFreeBikeConfirm,
  planChangesFor,
  planEndAffects,
  planFor,
  planFreeSwitch,
  planNoticeFor,
  planProSwitch,
  starterMatches,
  subscriptionAt,
  taskSource,
  type Plan,
  type PlanTask,
} from './plans';

const PRO: Plan = { pro: true, source: 'everyone', endsOn: '2027-03-31' };
const FREE: Plan = { pro: false, endedOn: '2027-03-31' };

describe('planFor', () => {
  const base = { founding: false, grant: null, freeLimitsStartOn: null, today: '2027-01-10' };

  it('gives everyone Pro until the free limits have a start date', () => {
    assert.deepEqual(planFor(base), { pro: true, source: 'everyone', endsOn: null });
  });

  it('gives everyone Pro through the day before the limits start', () => {
    assert.deepEqual(planFor({ ...base, freeLimitsStartOn: '2027-04-01' }), { pro: true, source: 'everyone', endsOn: '2027-03-31' });
    assert.deepEqual(planFor({ ...base, freeLimitsStartOn: '2027-04-01', today: '2027-03-31' }), {
      pro: true,
      source: 'everyone',
      endsOn: '2027-03-31',
    });
  });

  it('puts riders on Free from the day the limits start', () => {
    assert.deepEqual(planFor({ ...base, freeLimitsStartOn: '2027-04-01', today: '2027-04-01' }), { pro: false, endedOn: '2027-03-31' });
  });

  it('keeps founding riders on Pro for good', () => {
    assert.deepEqual(planFor({ ...base, founding: true, freeLimitsStartOn: '2027-04-01', today: '2028-01-01' }), {
      pro: true,
      source: 'founding',
      endsOn: null,
    });
  });

  it('counts a grant through its last day', () => {
    const input = { ...base, grant: { endsOn: '2027-06-30' }, freeLimitsStartOn: '2027-04-01' };
    assert.deepEqual(planFor({ ...input, today: '2027-06-30' }), { pro: true, source: 'grant', endsOn: '2027-06-30' });
    assert.deepEqual(planFor({ ...input, today: '2027-07-01' }), { pro: false, endedOn: '2027-06-30' });
  });

  it('uses whichever way to Pro lasts longest', () => {
    // The free period outlasts a short grant.
    assert.deepEqual(planFor({ ...base, grant: { endsOn: '2027-02-01' }, freeLimitsStartOn: '2027-04-01' }), {
      pro: true,
      source: 'everyone',
      endsOn: '2027-03-31',
    });
    // A grant without an end outlasts everything.
    assert.deepEqual(planFor({ ...base, grant: { endsOn: null }, freeLimitsStartOn: '2027-04-01' }), { pro: true, source: 'grant', endsOn: null });
  });

  it('remembers the later end when a grant ran out before the free period did', () => {
    const plan = planFor({ ...base, grant: { endsOn: '2027-02-01' }, freeLimitsStartOn: '2027-04-01', today: '2027-05-01' });
    assert.deepEqual(plan, { pro: false, endedOn: '2027-03-31' });
  });

  describe('with a subscription', () => {
    const limits = { ...base, freeLimitsStartOn: '2027-03-01', today: '2027-03-10' };
    const renewing = { active: true, endsOn: '2027-04-09', renews: true };
    const cancelled = { active: true, endsOn: '2027-04-09', renews: false };
    const lapsed = { active: false, endsOn: '2027-03-09', renews: false };

    it('gives Pro that doesn’t end while it renews', () => {
      assert.deepEqual(planFor({ ...limits, subscription: renewing }), { pro: true, source: 'subscription', endsOn: null });
    });

    it('gives Pro through its last day once cancelled', () => {
      assert.deepEqual(planFor({ ...limits, subscription: cancelled }), { pro: true, source: 'subscription', endsOn: '2027-04-09' });
    });

    it('outranks the free period and a grant that last as long', () => {
      const early = { ...base, freeLimitsStartOn: '2027-03-01', today: '2027-02-24' };
      assert.deepEqual(planFor({ ...early, subscription: renewing }), { pro: true, source: 'subscription', endsOn: null });
      assert.deepEqual(planFor({ ...limits, grant: { endsOn: null }, subscription: renewing }), { pro: true, source: 'subscription', endsOn: null });
      assert.deepEqual(planFor({ ...limits, grant: { endsOn: '2027-04-09' }, subscription: cancelled }), {
        pro: true,
        source: 'subscription',
        endsOn: '2027-04-09',
      });
    });

    it('gives way to a longer grant once cancelled', () => {
      assert.deepEqual(planFor({ ...limits, grant: { endsOn: null }, subscription: cancelled }), { pro: true, source: 'grant', endsOn: null });
    });

    it('stays behind founding riders', () => {
      assert.deepEqual(planFor({ ...limits, founding: true, subscription: renewing }), { pro: true, source: 'founding', endsOn: null });
    });

    it('puts the rider on Free when it runs out, remembering the day', () => {
      assert.deepEqual(planFor({ ...limits, subscription: lapsed }), { pro: false, endedOn: '2027-03-09' });
    });

    it('ignores the end of a subscription that is still running', () => {
      // A subscription is active until the store's moment, even on its last calendar day.
      assert.deepEqual(planFor({ ...limits, today: '2027-04-09', subscription: cancelled }), {
        pro: true,
        source: 'subscription',
        endsOn: '2027-04-09',
      });
    });
  });
});

describe('subscriptionAt', () => {
  const now = new Date(2027, 2, 10, 12, 0); // Mar 10, 2027, noon, local time

  it('has none without a row', () => {
    assert.equal(subscriptionAt(null, now), null);
    assert.equal(subscriptionAt(undefined, now), null);
  });

  it('is active until the moment it expires', () => {
    const inAnHour = new Date(2027, 2, 10, 13, 0).toISOString();
    const anHourAgo = new Date(2027, 2, 10, 11, 0).toISOString();
    assert.deepEqual(subscriptionAt({ expires_at: inAnHour, will_renew: true }, now), { active: true, endsOn: '2027-03-10', renews: true });
    assert.deepEqual(subscriptionAt({ expires_at: anHourAgo, will_renew: false }, now), { active: false, endsOn: '2027-03-10', renews: false });
  });

  it('never ends without an expiry', () => {
    assert.deepEqual(subscriptionAt({ expires_at: null, will_renew: null }, now), { active: true, endsOn: null, renews: false });
  });

  it('ignores an expiry it can’t read', () => {
    assert.equal(subscriptionAt({ expires_at: 'soon', will_renew: true }, now), null);
  });
});

describe('dayBefore', () => {
  it('crosses month and year ends', () => {
    assert.equal(dayBefore('2027-04-01'), '2027-03-31');
    assert.equal(dayBefore('2027-01-01'), '2026-12-31');
    assert.equal(dayBefore('2028-03-01'), '2028-02-29');
  });
});

describe('the bike Free keeps', () => {
  const bikes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('is the rider’s pick, else the bike they last had open, else the first', () => {
    assert.equal(freeBikeFor(bikes, { freeBikeId: 'c', pickedBy: 'rider' }, 'b'), 'c');
    assert.equal(freeBikeFor(bikes, { freeBikeId: null, pickedBy: null }, 'b'), 'b');
    assert.equal(freeBikeFor(bikes, { freeBikeId: 'gone', pickedBy: 'rider' }, 'also-gone'), 'a');
    assert.equal(freeBikeFor([], { freeBikeId: null, pickedBy: null }, null), null);
  });

  it('can change any time on Pro, once on Free after SwingArm picked, and not after the rider picked', () => {
    assert.equal(canChangeFreeBike(PRO, { freeBikeId: 'a', pickedBy: 'rider' }, bikes), true);
    assert.equal(canChangeFreeBike(FREE, { freeBikeId: 'a', pickedBy: 'auto' }, bikes), true);
    assert.equal(canChangeFreeBike(FREE, { freeBikeId: null, pickedBy: null }, bikes), true);
    assert.equal(canChangeFreeBike(FREE, { freeBikeId: 'a', pickedBy: 'rider' }, bikes), false);
  });

  it('can change again once the picked bike is deleted', () => {
    assert.equal(canChangeFreeBike(FREE, { freeBikeId: 'gone', pickedBy: 'rider' }, bikes), true);
  });

  it('asks the rider to confirm only on Free with several bikes and SwingArm’s pick', () => {
    assert.equal(needsFreeBikeConfirm(FREE, { freeBikeId: 'a', pickedBy: 'auto' }, bikes), true);
    assert.equal(needsFreeBikeConfirm(FREE, { freeBikeId: 'a', pickedBy: 'rider' }, bikes), false);
    assert.equal(needsFreeBikeConfirm(FREE, { freeBikeId: 'a', pickedBy: 'auto' }, [{ id: 'a' }]), false);
    assert.equal(needsFreeBikeConfirm(PRO, { freeBikeId: 'a', pickedBy: 'auto' }, bikes), false);
  });

  it('is the only bike a Free rider can change', () => {
    assert.equal(isBikeWritable(FREE, 'a', 'a'), true);
    assert.equal(isBikeWritable(FREE, 'a', 'b'), false);
    assert.equal(isBikeWritable(PRO, 'a', 'b'), true);
  });
});

describe('Free limits', () => {
  it('allows one bike on Free', () => {
    assert.equal(canAddBike(FREE, 0), true);
    assert.equal(canAddBike(FREE, 1), false);
    assert.equal(canAddBike(PRO, 5), true);
  });

  it('counts only active custom tasks toward the limit', () => {
    const custom = (n: number) => Array.from({ length: n }, (_, index) => ({ task_name: `My task ${index}`, source: 'custom' }));
    assert.equal(canAddCustomTask(FREE, custom(FREE_CUSTOM_TASK_LIMIT - 1)), true);
    assert.equal(canAddCustomTask(FREE, custom(FREE_CUSTOM_TASK_LIMIT)), false);
    assert.equal(canAddCustomTask(PRO, custom(20)), true);
    const withOthers = [
      ...custom(FREE_CUSTOM_TASK_LIMIT - 1),
      { task_name: 'Replace engine oil and filter', source: 'starter' },
      { task_name: 'Change engine oil', source: 'schedule', paused_at: '2027-04-01T00:00:00Z' },
      { task_name: 'Old custom', source: 'custom', paused_at: '2027-04-01T00:00:00Z' },
    ];
    assert.equal(canAddCustomTask(FREE, withOthers), true);
  });
});

describe('taskSource', () => {
  it('reads the saved source, or guesses from the name', () => {
    assert.equal(taskSource({ task_name: 'Whatever', source: 'schedule' }), 'schedule');
    assert.equal(taskSource({ task_name: 'Replace coolant', source: null }), 'starter');
    assert.equal(taskSource({ task_name: 'Wash the bike' }), 'custom');
  });
});

describe('starterMatches', () => {
  it('matches a manufacturer task that does the same job', () => {
    assert.equal(starterMatches('Replace engine oil and filter', 'Change engine oil and oil filter'), true);
    assert.equal(starterMatches('Check tire pressure and tread', 'Check tyre condition'), true);
    assert.equal(starterMatches('Check brake pads and discs', 'Inspect brake pads for wear'), true);
    assert.equal(starterMatches('Clean, lube and adjust chain', 'Clean and lubricate the drive chain'), true);
    assert.equal(starterMatches('Replace coolant', 'Replace coolant'), true);
  });

  it('needs a replacement for a “Replace…” starter task', () => {
    assert.equal(starterMatches('Replace engine oil and filter', 'Check engine oil level'), false);
    assert.equal(starterMatches('Replace coolant', 'Check coolant level'), false);
    assert.equal(starterMatches('Replace brake fluid', 'Check brake fluid level'), false);
  });

  it('keeps other oils, cam chains and timing belts apart', () => {
    assert.equal(starterMatches('Replace engine oil and filter', 'Replace fork oil'), false);
    assert.equal(starterMatches('Replace engine oil and filter', 'Change final drive oil'), false);
    assert.equal(starterMatches('Clean, lube and adjust chain', 'Check cam chain tensioner'), false);
    assert.equal(starterMatches('Check drive belt', 'Replace timing belts'), false);
  });

  it('reads older starter names as today’s', () => {
    assert.equal(starterMatches('Engine Oil & Filter', 'Change engine oil'), true);
  });
});

describe('guessSetup', () => {
  it('reads the final drive and cooling from task names', () => {
    assert.deepEqual(guessSetup(['Check drive belt tension', 'Replace coolant']), { finalDrive: 'belt', cooling: 'liquid' });
    assert.deepEqual(guessSetup(['Change final drive oil']), { finalDrive: 'shaft', cooling: 'air' });
    assert.deepEqual(guessSetup(['Replace timing belts', 'Lubricate chain', 'Check radiator hoses']), { finalDrive: 'chain', cooling: 'liquid' });
  });
});

const task = (id: string, task_name: string, source: string, overrides: Partial<PlanTask> = {}): PlanTask => ({
  id,
  task_name,
  source,
  paused_at: null,
  last_performed_mileage: null,
  last_performed_date: null,
  ...overrides,
});

describe('planFreeSwitch', () => {
  const norden = [
    task('oil', 'Replace engine oil and oil filter', 'schedule', { last_performed_mileage: 6200, last_performed_date: '2026-10-01' }),
    task('oil-check', 'Check engine oil level', 'schedule', { last_performed_mileage: 6900, last_performed_date: '2026-11-15' }),
    task('chain', 'Clean and lubricate chain', 'schedule', { last_performed_mileage: 6800, last_performed_date: '2026-11-01' }),
    task('coolant', 'Replace coolant', 'schedule'),
    task('fan', 'Check radiator fan function', 'schedule', { last_performed_mileage: 6000, last_performed_date: '2026-09-01' }),
    task('mine', 'Wash and wax', 'custom', { last_performed_mileage: 6000, last_performed_date: '2026-09-01' }),
  ];

  it('pauses the manufacturer tasks and brings back the starter tasks', () => {
    const plan = planFreeSwitch(norden);
    assert.deepEqual(plan.pause, ['oil', 'oil-check', 'chain', 'coolant', 'fan']);
    const names = plan.add.map((entry) => entry.task_name);
    assert.ok(names.includes('Replace engine oil and filter'));
    assert.ok(names.includes('Clean, lube and adjust chain'));
    // Liquid-cooled (radiator, coolant), so the starter coolant task comes back beside the paused one.
    assert.ok(names.includes('Replace coolant'));
  });

  it('carries over the start point of the task it stands in for, not a check', () => {
    const plan = planFreeSwitch(norden);
    const oil = plan.add.find((entry) => entry.task_name === 'Replace engine oil and filter')!;
    // The oil change at 6,200 mi, not the later oil level check.
    assert.equal(oil.last_performed_mileage, 6200);
    assert.equal(oil.last_performed_date, '2026-10-01');
    const chain = plan.add.find((entry) => entry.task_name === 'Clean, lube and adjust chain')!;
    assert.equal(chain.last_performed_mileage, 6800);
  });

  it('leaves a starter task without a match to ask for its start point', () => {
    const plan = planFreeSwitch(norden);
    const battery = plan.add.find((entry) => entry.task_name === 'Check battery and terminals')!;
    assert.deepEqual({ last_performed_mileage: battery.last_performed_mileage, last_performed_date: battery.last_performed_date }, NO_START);
  });

  it('doesn’t add a starter task the bike still has', () => {
    const withStarter = [...norden, task('kept', 'Check battery and terminals', 'starter')];
    assert.equal(planFreeSwitch(withStarter).add.some((entry) => entry.task_name === 'Check battery and terminals'), false);
  });

  it('does nothing on a bike without manufacturer tasks, or one already switched', () => {
    assert.deepEqual(planFreeSwitch([task('a', 'Replace engine oil and filter', 'starter')]), { pause: [], add: [] });
    const switched = norden.map((entry) => (entry.source === 'schedule' ? { ...entry, paused_at: '2027-04-01T00:00:00Z' } : entry));
    assert.deepEqual(planFreeSwitch(switched), { pause: [], add: [] });
  });
});

describe('planProSwitch', () => {
  const paused = '2027-04-01T00:00:00Z';

  it('brings the manufacturer tasks back with service logged on Free, and removes the stand-ins', () => {
    const tasks = [
      task('oil', 'Change engine oil and filter', 'schedule', { paused_at: paused, last_performed_mileage: 6200, last_performed_date: '2026-10-01' }),
      task('fan', 'Check radiator fan function', 'schedule', { paused_at: paused }),
      task('s-oil', 'Replace engine oil and filter', 'starter', { last_performed_mileage: 9100, last_performed_date: '2027-05-20' }),
      task('s-battery', 'Check battery and terminals', 'starter'),
      task('s-chain', 'Clean, lube and adjust chain', 'starter', { last_performed_mileage: 9000, last_performed_date: '2027-05-01' }),
      task('mine', 'Wash and wax', 'custom'),
    ];
    const plan = planProSwitch(tasks);
    assert.deepEqual(plan.unpause, ['oil', 'fan']);
    assert.deepEqual(plan.baselines, [{ id: 'oil', last_performed_mileage: 9100, last_performed_date: '2027-05-20' }]);
    // The oil change logged on Free moves to the manufacturer oil task.
    assert.deepEqual(plan.relink, [{ from: 's-oil', to: 'oil' }]);
    // The battery check stood in for nothing and was never used, so it goes; the chain task was used, so it stays.
    assert.deepEqual(plan.remove, ['s-oil', 's-battery']);
  });

  it('moves a stand-in’s records to the first manufacturer task it stood in for', () => {
    const tasks = [
      task('oil', 'Change engine oil', 'schedule', { paused_at: paused }),
      task('filter', 'Replace engine oil filter', 'schedule', { paused_at: paused }),
      task('s-oil', 'Replace engine oil and filter', 'starter', { last_performed_mileage: 6000, last_performed_date: '2026-09-01' }),
    ];
    assert.deepEqual(planProSwitch(tasks).relink, [{ from: 's-oil', to: 'oil' }]);
  });

  it('keeps the manufacturer task’s own start point when it’s newer', () => {
    const tasks = [
      task('oil', 'Change engine oil', 'schedule', { paused_at: paused, last_performed_mileage: 9000, last_performed_date: '2027-03-01' }),
      task('s-oil', 'Replace engine oil and filter', 'starter', { last_performed_mileage: 6000, last_performed_date: '2026-09-01' }),
    ];
    assert.deepEqual(planProSwitch(tasks).baselines, []);
  });

  it('does nothing without paused tasks', () => {
    assert.deepEqual(planProSwitch([task('a', 'Change engine oil', 'schedule')]), { unpause: [], baselines: [], relink: [], remove: [] });
  });
});

describe('planChangesFor', () => {
  const bikes = [{ id: 'norden' }, { id: 'klx' }];
  const tasks = [
    { ...task('oil', 'Change engine oil and filter', 'schedule'), motorcycle_id: 'norden' },
    { ...task('klx-oil', 'Change engine oil', 'schedule'), motorcycle_id: 'klx' },
  ];

  it('on Free, saves SwingArm’s pick and switches only that bike', () => {
    const changes = planChangesFor({ plan: FREE, choice: { freeBikeId: null, pickedBy: null }, activeBikeId: 'klx', bikes, tasks })!;
    assert.equal(changes.freeBikeId, 'klx');
    assert.deepEqual(changes.pause, ['klx-oil']);
    assert.ok(changes.add.every((entry) => entry.motorcycle_id === 'klx'));
  });

  it('keeps the rider’s own pick', () => {
    const changes = planChangesFor({ plan: FREE, choice: { freeBikeId: 'norden', pickedBy: 'rider' }, activeBikeId: 'klx', bikes, tasks })!;
    assert.equal(changes.freeBikeId, null);
    assert.deepEqual(changes.pause, ['oil']);
  });

  it('is null once the garage matches the plan', () => {
    // Free keeps the Norden, already switched; the KLX is read-only and left as it is.
    const freeDone = [{ ...tasks[0], paused_at: '2027-04-01T00:00:00Z' }, tasks[1]];
    assert.equal(planChangesFor({ plan: FREE, choice: { freeBikeId: 'norden', pickedBy: 'auto' }, activeBikeId: null, bikes, tasks: freeDone }), null);
    assert.equal(planChangesFor({ plan: PRO, choice: { freeBikeId: null, pickedBy: null }, activeBikeId: null, bikes, tasks }), null);
  });

  it('on Pro, switches every bike with paused tasks back', () => {
    const switched = tasks.map((entry) => ({ ...entry, paused_at: '2027-04-01T00:00:00Z' }));
    const changes = planChangesFor({ plan: PRO, choice: { freeBikeId: 'norden', pickedBy: 'auto' }, activeBikeId: null, bikes, tasks: switched })!;
    assert.deepEqual(changes.unpause, ['oil', 'klx-oil']);
  });

  it('on Pro, forgets SwingArm’s pick so the next Free picks the bike open then', () => {
    const changes = planChangesFor({ plan: PRO, choice: { freeBikeId: 'norden', pickedBy: 'auto' }, activeBikeId: 'klx', bikes, tasks })!;
    assert.equal(changes.clearAutoPick, true);
    assert.deepEqual(changes.unpause, []);
    // Once forgotten, Free picks the open bike.
    const next = planChangesFor({ plan: FREE, choice: { freeBikeId: null, pickedBy: null }, activeBikeId: 'klx', bikes, tasks })!;
    assert.equal(next.freeBikeId, 'klx');
  });

  it('on Pro, keeps the rider’s own pick', () => {
    assert.equal(planChangesFor({ plan: PRO, choice: { freeBikeId: 'norden', pickedBy: 'rider' }, activeBikeId: 'klx', bikes, tasks }), null);
  });
});

describe('planNoticeFor', () => {
  const ending: Plan = { pro: true, source: 'everyone', endsOn: '2027-03-31' };

  it('warns in the days before Pro ends', () => {
    assert.equal(planNoticeFor(ending, true, '2027-03-25', new Set()), null);
    assert.deepEqual(planNoticeFor(ending, true, '2027-03-26', new Set()), { key: 'plan-ending:2027-03-31', kind: 'ending', endsOn: '2027-03-31' });
    assert.equal(planNoticeFor(ending, true, '2027-03-26', new Set(['plan-ending:2027-03-31'])), null);
  });

  it('says once that Pro has ended, for two weeks after', () => {
    assert.equal(planNoticeFor(FREE, true, '2027-03-31', new Set()), null);
    assert.deepEqual(planNoticeFor(FREE, true, '2027-04-01', new Set()), { key: 'plan-ended:2027-03-31', kind: 'ended', endedOn: '2027-03-31' });
    assert.equal(planNoticeFor(FREE, true, '2027-04-20', new Set()), null);
  });

  it('tells only riders it affects, and never founding riders', () => {
    assert.equal(planNoticeFor(ending, false, '2027-03-30', new Set()), null);
    assert.equal(planNoticeFor({ pro: true, source: 'founding', endsOn: null }, true, '2027-03-30', new Set()), null);
  });

  it('leaves a cancelled subscription’s end to the store, but says when Pro has ended', () => {
    const cancelled: Plan = { pro: true, source: 'subscription', endsOn: '2027-03-31' };
    assert.equal(planNoticeFor(cancelled, true, '2027-03-28', new Set()), null);
    assert.deepEqual(planNoticeFor(FREE, true, '2027-04-01', new Set()), { key: 'plan-ended:2027-03-31', kind: 'ended', endedOn: '2027-03-31' });
  });

  it('counts several bikes or manufacturer tasks as affected', () => {
    assert.equal(planEndAffects([{ id: 'a' }], [{ task_name: 'Replace coolant', source: 'starter' }]), false);
    assert.equal(planEndAffects([{ id: 'a' }, { id: 'b' }], []), true);
    assert.equal(planEndAffects([{ id: 'a' }], [{ task_name: 'Change engine oil', source: 'schedule' }]), true);
  });
});
