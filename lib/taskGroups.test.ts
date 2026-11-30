import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TaskDueState } from './maintenance';
import { doItWithNames, groupInspections, isInspection, itemTasks } from './taskGroups';

describe('isInspection', () => {
  it('counts quick checks', () => {
    assert.equal(isInspection('Check radiator fan function'), true);
    assert.equal(isInspection('Check tightness of safety-relevant screws and nuts'), true);
    assert.equal(isInspection('Inspect brake lines for damage and leaks'), true);
    assert.equal(isInspection('Read out fault memory with diagnostic tool'), true);
    assert.equal(isInspection('Final check and test ride'), true);
    assert.equal(isInspection('check  engine oil level'), true);
  });

  it('keeps jobs and checks of key parts on their own', () => {
    assert.equal(isInspection('Replace engine oil and filter'), false);
    assert.equal(isInspection('Check and adjust valve clearance'), false);
    assert.equal(isInspection('Check valve clearance'), false);
    assert.equal(isInspection('Check brake pads and discs'), false);
    assert.equal(isInspection('Check tire pressure and tread'), false);
    assert.equal(isInspection('Check chain, sprockets and chain guides'), false);
    assert.equal(isInspection('Clean and lubricate chain'), false);
    assert.equal(isInspection('Check and clean air filter'), false);
    assert.equal(isInspection('Coolant level check'), false);
  });
});

const due = (fractionRemaining: number | null, status: TaskDueState['status'] = 'Healthy'): TaskDueState => ({
  status,
  trigger: fractionRemaining === null ? null : 'mileage',
  milesRemaining: null,
  daysRemaining: null,
  fractionRemaining,
});

const task = (id: string, task_name: string, changes: Partial<{ interval_mileage: number; last_performed_mileage: number | null }> = {}) => ({
  id,
  task_name,
  interval_mileage: 9300,
  interval_months: 12,
  last_performed_mileage: 1000 as number | null,
  last_performed_date: '2026-01-10' as string | null,
  ...changes,
});

describe('groupInspections', () => {
  it('folds checks with the same interval and start into one item, where the first was', () => {
    const entries = [
      { task: task('oil', 'Replace engine oil and filter'), dueState: due(0.1, 'Urgent') },
      { task: task('fan', 'Check radiator fan function'), dueState: due(0.2, 'Soon') },
      { task: task('valves', 'Check valve clearance'), dueState: due(0.3) },
      { task: task('bolts', 'Check tightness of safety-relevant screws and nuts'), dueState: due(0.2, 'Soon') },
    ];
    const items = groupInspections(entries);
    assert.deepEqual(
      items.map((item) => (item.kind === 'task' ? item.entry.task.id : item.entries.map((entry) => entry.task.id).join('+'))),
      ['oil', 'fan+bolts', 'valves']
    );
    const inspection = items[1];
    assert.equal(inspection.kind, 'inspection');
    if (inspection.kind === 'inspection') assert.equal(inspection.dueState.status, 'Soon');
    assert.deepEqual(itemTasks(items).map((t) => t.id), ['oil', 'fan', 'bolts', 'valves']);
    assert.deepEqual(doItWithNames([entries[1].task, entries[3].task, entries[2].task], items), ['Inspection (2 checks)', 'Check valve clearance']);
  });

  it('keeps a lone check, and checks with another interval or start, apart', () => {
    const items = groupInspections([
      { task: task('fan', 'Check radiator fan function'), dueState: due(0.5) },
      { task: task('bolts', 'Check tightness of screws and nuts', { last_performed_mileage: 4000 }), dueState: due(0.6) },
      { task: task('horn', 'Check horn', { interval_mileage: 4000 }), dueState: due(0.7) },
    ]);
    assert.deepEqual(items.map((item) => item.kind), ['task', 'task', 'task']);
  });

  it('groups checks without a start point by interval', () => {
    const none = { last_performed_mileage: null };
    const items = groupInspections([
      { task: { ...task('fan', 'Check radiator fan function', none), last_performed_date: null }, dueState: due(null, 'NoStart') },
      { task: { ...task('horn', 'Check horn', none), last_performed_date: null }, dueState: due(null, 'NoStart') },
    ]);
    assert.equal(items.length, 1);
    assert.equal(items[0].kind, 'inspection');
  });
});
