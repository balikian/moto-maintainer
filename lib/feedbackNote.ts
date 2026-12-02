// The feedback note at the top of Tasks (app/components/FeedbackNote.tsx): it asks a
// rider for feedback by email and, in the phone apps, for a store rating. It must
// never nag (owner, 2026-12-01): it waits a week after sign-up, shows at most twice,
// and its state is saved on the account (profiles.feedback_note_*), so closing it on
// one device hides it on the others.

import { APP_STORE_URL, PLAY_STORE_URL, SUPPORT_EMAIL } from './site';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days after sign-up before the note first shows, so the rider has used SwingArm. */
export const FIRST_SHOWN_AFTER_DAYS = 7;
/** Days a "Not now" hides it for. */
export const BACK_AFTER_DAYS = 60;
/** Closing it this many times hides it for good. */
export const MAX_CLOSES = 2;

export type FeedbackNoteState = {
  /** When the rider tapped Send feedback or Rate: the note is done for good. */
  doneAt: string | null;
  /** When the rider last tapped Not now or ✕. */
  closedAt: string | null;
  closes: number;
};

function timestamp(value: unknown): string | null {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null;
}

/**
 * The note's state from the rider's `profiles` row. Null when there's no row yet, or
 * before the columns' migration has run, so the note stays hidden rather than showing
 * with nowhere to save a close.
 */
export function feedbackNoteState(profile: Record<string, unknown> | null): FeedbackNoteState | null {
  if (!profile || typeof profile.feedback_note_closes !== 'number') return null;
  return {
    doneAt: timestamp(profile.feedback_note_done_at),
    closedAt: timestamp(profile.feedback_note_closed_at),
    closes: profile.feedback_note_closes,
  };
}

/** Whether to show the note now, for a rider who signed up at `signedUpAt` (Supabase's `created_at`). */
export function shouldShowFeedbackNote(
  signedUpAt: string | undefined,
  state: FeedbackNoteState | null,
  now: Date
): boolean {
  if (!state || state.doneAt || state.closes >= MAX_CLOSES) return false;
  const signedUp = signedUpAt ? Date.parse(signedUpAt) : NaN;
  if (Number.isNaN(signedUp) || now.getTime() - signedUp < FIRST_SHOWN_AFTER_DAYS * DAY_MS) return false;
  if (state.closedAt && now.getTime() - Date.parse(state.closedAt) < BACK_AFTER_DAYS * DAY_MS) return false;
  return true;
}

export type AppPlatform = 'ios' | 'android' | 'web';

/**
 * Where the phone app's Rate button goes: straight to the App Store's review page, or the
 * Google Play listing (Play has no link to its review box). Plain links rather than the
 * stores' in-app rating sheets, which may decide not to show, so a button for them can
 * do nothing. None on the website.
 */
export function storeReviewLink(platform: AppPlatform): { store: string; url: string } | null {
  if (platform === 'ios') return { store: 'App Store', url: `${APP_STORE_URL}?action=write-review` };
  if (platform === 'android') return { store: 'Google Play', url: PLAY_STORE_URL };
  return null;
}

/** What the feedback email says it was sent from, so problems can be looked into. */
export function deviceLine(platform: AppPlatform, appVersion: string | null, userAgent: string): string {
  const where =
    platform === 'web'
      ? 'the SwingArm website'
      : `the SwingArm ${platform === 'ios' ? 'iPhone' : 'Android'} app${appVersion ? ` ${appVersion}` : ''}`;
  return userAgent ? `${where} (${userAgent})` : where;
}

/** A mailto link to the support address, with a subject, and room to write above the device line. */
export function feedbackMailto(device: string): string {
  const subject = encodeURIComponent('SwingArm feedback');
  const body = encodeURIComponent(`\n\n\n--\nSent from ${device}`);
  return `mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`;
}
