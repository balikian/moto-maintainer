import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { batchManualPages, mergeSpecParts } from './manualBatches';

describe('batchManualPages', () => {
  it('keeps everything in one request when it fits', () => {
    assert.deepEqual(batchManualPages([100, 100], [100, 100, 100], 1000), [{ schedule: [0, 1], specs: [0, 1, 2] }]);
  });

  it('fills the first request, then sends the rest of the spec pages in order', () => {
    assert.deepEqual(batchManualPages([300], [300, 300, 300, 300], 1000), [
      { schedule: [0], specs: [0, 1] },
      { schedule: [], specs: [2, 3] },
    ]);
  });

  it('splits spec pages alone', () => {
    assert.deepEqual(batchManualPages([], [400, 400, 400, 400, 400], 1000), [
      { schedule: [], specs: [0, 1] },
      { schedule: [], specs: [2, 3] },
      { schedule: [], specs: [4] },
    ]);
  });

  it('starts the spec pages in a new request when the schedule fills the first', () => {
    assert.deepEqual(batchManualPages([1000], [10], 1000), [
      { schedule: [0], specs: [] },
      { schedule: [], specs: [0] },
    ]);
  });

  it('refuses a schedule too large for one request', () => {
    assert.ok('error' in batchManualPages([600, 600], [], 1000));
  });

  it('refuses a single page over the budget', () => {
    assert.ok('error' in batchManualPages([], [1001], 1000));
  });

  it('sends nothing for no pages', () => {
    assert.deepEqual(batchManualPages([], [], 1000), []);
  });
});

describe('mergeSpecParts', () => {
  const part = (specs: object, notes = '', found = true) => ({ data: { found_specs: found, specs, notes } });

  it('returns null for no parts and a single part as is', () => {
    assert.equal(mergeSpecParts([]), null);
    const only = part({ brake_fluid: { text: 'DOT 4' } }, 'a note');
    assert.deepEqual(mergeSpecParts([only]), only);
  });

  it('merges specs, earlier pages first, and joins the notes', () => {
    const merged = mergeSpecParts([
      part({ chain: { text: '520 X-ring', page: 166 }, fuel_tank: { value: 19, unit: 'L' } }, 'First.'),
      part({ fuel_tank: { value: 5, unit: 'L' }, brake_fluid: { text: 'DOT 4 / DOT 5.1', page: 177 } }, 'Second.'),
    ]);
    assert.deepEqual(merged, {
      data: {
        found_specs: true,
        specs: {
          chain: { text: '520 X-ring', page: 166 },
          fuel_tank: { value: 19, unit: 'L' },
          brake_fluid: { text: 'DOT 4 / DOT 5.1', page: 177 },
        },
        notes: 'First. Second.',
      },
    });
  });

  it('counts specs as found if any batch found them', () => {
    const merged = mergeSpecParts([part({}, 'Declarations only.', false), part({ battery: { text: 'HTZ12A-BS' } })]);
    assert.ok(merged && 'data' in merged && merged.data.found_specs);
  });

  it('keeps what was read when one batch fails, and says so', () => {
    const merged = mergeSpecParts([part({ battery: { text: 'HTZ12A-BS' } }), { error: 'Too many requests right now.' }]);
    assert.ok(merged && 'data' in merged);
    assert.deepEqual(merged.data.specs, { battery: { text: 'HTZ12A-BS' } });
    assert.match(merged.data.notes, /Some pages couldn’t be read: Too many requests/);
  });

  it('returns the first error when every batch fails', () => {
    assert.deepEqual(mergeSpecParts([{ error: 'A' }, { error: 'B' }]), { error: 'A' });
  });
});
