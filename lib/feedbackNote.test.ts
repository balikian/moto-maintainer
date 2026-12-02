import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  deviceLine,
  feedbackMailto,
  feedbackNoteState,
  shouldShowFeedbackNote,
  storeReviewLink,
  type FeedbackNoteState,
} from './feedbackNote';

const fresh: FeedbackNoteState = { doneAt: null, closedAt: null, closes: 0 };
const signedUp = '2026-11-01T12:00:00Z';
const daysAfter = (start: string, days: number) => new Date(Date.parse(start) + days * 24 * 60 * 60 * 1000);

describe('feedbackNoteState', () => {
  it('reads the profile columns', () => {
    assert.deepEqual(
      feedbackNoteState({ feedback_note_done_at: null, feedback_note_closed_at: '2026-11-20T08:00:00Z', feedback_note_closes: 1 }),
      { doneAt: null, closedAt: '2026-11-20T08:00:00Z', closes: 1 }
    );
  });

  it('is null with no profile, or before the migration adds the columns', () => {
    assert.equal(feedbackNoteState(null), null);
    assert.equal(feedbackNoteState({ unit_system: 'imperial' }), null);
  });
});

describe('shouldShowFeedbackNote', () => {
  it('waits a week after sign-up', () => {
    assert.equal(shouldShowFeedbackNote(signedUp, fresh, daysAfter(signedUp, 6)), false);
    assert.equal(shouldShowFeedbackNote(signedUp, fresh, daysAfter(signedUp, 7)), true);
  });

  it('is done for good once the rider sent feedback or rated', () => {
    const done = { ...fresh, doneAt: '2026-11-10T08:00:00Z' };
    assert.equal(shouldShowFeedbackNote(signedUp, done, daysAfter(signedUp, 400)), false);
  });

  it('comes back once, 60 days after Not now, then never', () => {
    const closedAt = '2026-11-10T08:00:00Z';
    const once = { ...fresh, closedAt, closes: 1 };
    assert.equal(shouldShowFeedbackNote(signedUp, once, daysAfter(closedAt, 59)), false);
    assert.equal(shouldShowFeedbackNote(signedUp, once, daysAfter(closedAt, 60)), true);
    const twice = { ...fresh, closedAt, closes: 2 };
    assert.equal(shouldShowFeedbackNote(signedUp, twice, daysAfter(closedAt, 400)), false);
  });

  it('stays hidden without a sign-up date or a saved state', () => {
    assert.equal(shouldShowFeedbackNote(undefined, fresh, daysAfter(signedUp, 30)), false);
    assert.equal(shouldShowFeedbackNote(signedUp, null, daysAfter(signedUp, 30)), false);
  });
});

describe('storeReviewLink', () => {
  it('goes to each store, and nowhere on the website', () => {
    assert.deepEqual(storeReviewLink('ios'), {
      store: 'App Store',
      url: 'https://apps.apple.com/app/id6834998878?action=write-review',
    });
    assert.equal(storeReviewLink('android')?.store, 'Google Play');
    assert.equal(storeReviewLink('web'), null);
  });
});

describe('feedback email', () => {
  it('says where it was sent from', () => {
    assert.equal(deviceLine('android', '1.0.2', 'Mozilla/5.0 (Linux; Android 16)'), 'the SwingArm Android app 1.0.2 (Mozilla/5.0 (Linux; Android 16))');
    assert.equal(deviceLine('ios', null, ''), 'the SwingArm iPhone app');
    assert.equal(deviceLine('web', null, 'Firefox'), 'the SwingArm website (Firefox)');
  });

  it('opens an email to support with a subject and the device line below room to write', () => {
    const link = feedbackMailto('the SwingArm website');
    assert.ok(link.startsWith('mailto:support@swingarm.app?subject=SwingArm%20feedback&body='));
    assert.equal(decodeURIComponent(link.split('&body=')[1]), '\n\n\n--\nSent from the SwingArm website');
  });
});
