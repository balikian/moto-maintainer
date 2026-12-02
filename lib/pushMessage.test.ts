import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dailyPush } from './pushMessage';
import type { DailyReminders, ReminderBike, ReminderTask } from './reminders';
import { getTaskDueState } from './maintenance';

const today = new Date(2026, 9, 16);

const task = (id: string, task_name: string, interval_mileage: number): ReminderTask => ({
  id,
  task_name,
  interval_mileage,
  interval_months: 0,
  last_performed_mileage: 0,
  last_performed_date: '2026-01-01',
});

const bike = (id: string, model: string): ReminderBike => ({
  id,
  year: 2023,
  make: 'Husqvarna',
  model,
  current_mileage: 3000,
  created_at: '2026-01-15T18:00:00+00:00',
  odometer_updated_at: '2026-09-10T00:00:00Z',
  tasks: [],
  spent: null,
});

const due = (onBike: ReminderBike, entry: ReminderTask): DailyReminders['tasks'][number] => {
  const dueState = getTaskDueState(entry, onBike.current_mileage, today);
  return { key: entry.id, kind: dueState.status === 'Overdue' ? 'overdue' : 'soon', bike: onBike, task: entry, dueState };
};

const norden = bike('a', 'Norden 901');
const svartpilen = bike('b', 'Svartpilen 401');

describe('dailyPush', () => {
  it('uses the email’s subject as the title and lists the tasks', () => {
    const message = dailyPush({ tasks: [due(norden, task('t', 'Replace engine oil', 2500))], odometer: [] }, 'imperial');
    assert.equal(message.title, 'Overdue: Replace engine oil on your Norden 901');
    assert.equal(message.body, 'Replace engine oil, 500 mi overdue');
    assert.equal(message.url, '/?bike=a');
  });

  it('opens Garage when it’s about several bikes', () => {
    const message = dailyPush(
      { tasks: [due(norden, task('t', 'Chain', 2500))], odometer: [{ key: 'o', bike: svartpilen, daysSince: 36 }] },
      'imperial'
    );
    assert.equal(message.url, '/?view=garage');
  });

  it('folds checks that come due together into one line, so the jobs fit', () => {
    const checks = ['Check radiator fan function', 'Check coolant level', 'Inspect fuel hoses', 'Check horn', 'Check lights'].map(
      (name, index) => due(norden, task(`c${index}`, name, 2500))
    );
    const message = dailyPush({ tasks: [...checks, due(norden, task('oil', 'Replace engine oil', 2600))], odometer: [] }, 'imperial');
    assert.equal(message.title, '2 maintenance tasks need attention');
    assert.deepEqual(message.body.split('\n'), ['Inspection (5 checks), 500 mi overdue', 'Replace engine oil, 400 mi overdue']);
  });

  it('names the bike when there are several', () => {
    const message = dailyPush(
      { tasks: [due(norden, task('t', 'Chain', 2500)), due(svartpilen, task('u', 'Coolant', 2500))], odometer: [] },
      'metric'
    );
    assert.deepEqual(message.body.split('\n'), ['Norden 901: Chain, 805 km overdue', 'Svartpilen 401: Coolant, 805 km overdue']);
  });

  it('shows a few lines and counts the rest', () => {
    const tasks = ['A', 'B', 'C', 'D', 'E', 'F'].map((name) => due(norden, task(name, name, 2500)));
    const lines = dailyPush({ tasks, odometer: [] }, 'imperial').body.split('\n');
    assert.equal(lines.length, 4);
    assert.equal(lines[3], 'And 3 more');
  });

  it('asks for the odometer reading', () => {
    const message = dailyPush({ tasks: [], odometer: [{ key: 'o', bike: norden, daysSince: 36 }] }, 'imperial');
    assert.equal(message.title, 'Time to update your Norden 901’s odometer');
    assert.equal(message.body, 'It’s been 36 days at 3,000 mi. Tap to enter the new reading.');
    assert.equal(message.url, '/?bike=a&odometer=update');
  });
});

describe('dailyPush in storage', () => {
  it('asks about the battery', () => {
    const stored = { ...norden, stored_on: '2026-09-18' };
    const message = dailyPush(
      { tasks: [], odometer: [], storage: [{ key: 's', bike: stored, storedOn: '2026-09-18', battery: 'lithium' }] },
      'imperial',
      today
    );
    assert.equal(message.title, 'Battery check: your Norden 901 in storage');
    assert.equal(message.body, 'In storage 4 weeks. Check the lithium battery’s charge.');
    assert.equal(message.url, '/?bike=a');
  });
});
