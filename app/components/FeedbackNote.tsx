'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import { trackEvent } from '@/lib/analytics';
import { deviceLine, feedbackMailto, storeReviewLink } from '@/lib/feedbackNote';
import { useAppPlatform } from '../hooks/useAppPlatform';
import { ui } from './ui';

type FeedbackNoteProps = {
  /** Saves the rider's choice to the account: `done` hides the note for good, `closed` for a while. */
  onSave: (outcome: 'done' | 'closed') => void;
  /** Takes the card off the screen. */
  onHide: () => void;
};

const closeButtonClass =
  'absolute right-2 top-2 inline-flex h-10 w-10 items-center justify-center rounded-xl text-muted transition-colors hover:bg-raised hover:text-fg';

/**
 * Asks for feedback by email and, in the phone apps, a store rating. When and how often
 * it shows is decided in lib/feedbackNote.ts; this is only the card.
 */
export default function FeedbackNote({ onSave, onHide }: FeedbackNoteProps) {
  const { platform, appVersion } = useAppPlatform();
  const [thanked, setThanked] = useState(false);
  const review = storeReviewLink(platform);
  const userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const mailto = feedbackMailto(deviceLine(platform, appVersion, userAgent));

  const done = (choice: 'feedback' | 'rate') => {
    trackEvent('Feedback note', { choice });
    onSave('done');
    // After the link has opened: changing the card now would cancel the link.
    window.setTimeout(() => setThanked(true), 0);
  };

  const notNow = () => {
    trackEvent('Feedback note', { choice: 'not now' });
    onSave('closed');
    onHide();
  };

  if (thanked) {
    return (
      <section aria-labelledby="feedback-note-title" className={`${ui.card} relative p-4`}>
        <button type="button" onClick={onHide} className={closeButtonClass} aria-label="Close">
          <X size={18} />
        </button>
        <h2 id="feedback-note-title" className="pr-10 text-base font-extrabold">Thanks!</h2>
        <p className="mt-2 text-sm text-muted">It really helps. You can always reach me from More → Help and feedback.</p>
      </section>
    );
  }

  return (
    <section aria-labelledby="feedback-note-title" className={`${ui.card} relative p-4`}>
      <button type="button" onClick={notNow} className={closeButtonClass} aria-label="Not now">
        <X size={18} />
      </button>
      <h2 id="feedback-note-title" className="pr-10 text-base font-extrabold">How’s SwingArm working for you?</h2>
      <p className="mt-2 text-sm text-muted">
        SwingArm is new, and your feedback really helps decide what gets built next. Please let me know what’s
        confusing, missing, broken or just really, really awesome. I read every email.
      </p>
      {review && (
        <p className="mt-2 text-sm text-muted">Like it? A rating on {review.store} helps other riders find it.</p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <a href={mailto} onClick={() => done('feedback')} className={`${ui.primaryButton} px-3 py-2`}>
          Send feedback
        </a>
        {review && (
          <a
            href={review.url}
            target="_blank"
            rel="noreferrer noopener"
            onClick={() => done('rate')}
            className={`${ui.secondaryButton} px-3 py-2`}
          >
            Rate on {review.store}
          </a>
        )}
        <button type="button" onClick={notNow} className="text-sm font-bold text-accent hover:underline">
          Not now
        </button>
      </div>
    </section>
  );
}
