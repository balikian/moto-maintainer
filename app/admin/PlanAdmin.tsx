'use client';

import { useState, useTransition, type SubmitEvent } from 'react';
import { grantProAction, removeProGrantAction, setFreeLimitsStartAction } from '@/lib/actions/plan';
import type { ActionResult } from '@/lib/actions/result';
import { formatDisplayDate } from '@/lib/dates';
import ConfirmPopover from '../components/ConfirmPopover';
import { ui } from '../components/ui';

export type AdminProGrant = { user_id: string; email: string; ends_on: string | null; note: string | null; created_at: string };

type Props = {
  /** plan_settings.free_limits_start_on: null while everyone has Pro. */
  freeLimitsStartOn: string | null;
  grants: AdminProGrant[];
};

const smallInput = 'rounded-lg border border-line-strong bg-page px-2 py-1.5 text-sm text-fg';

/** Admin page: when Free's limits start, and Pro given to riders by hand (lib/plans.ts). */
export default function PlanAdmin({ freeLimitsStartOn, grants }: Props) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [startOn, setStartOn] = useState(freeLimitsStartOn ?? '');
  const [email, setEmail] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const [note, setNote] = useState('');

  const run = (action: () => Promise<ActionResult<unknown>>, done?: (result: ActionResult<unknown>) => void) => {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await action();
      if (result.error) setError(result.error);
      else done?.(result);
    });
  };

  const saveStart = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = startOn || null;
    run(
      () => setFreeLimitsStartAction(value),
      () => setNotice(value ? `Free's limits start on ${formatDisplayDate(value)}.` : 'Everyone has Pro until a date is set.')
    );
  };

  const grant = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const address = email.trim();
    run(
      () => grantProAction(address, endsOn || null, note),
      (result) => {
        const until = endsOn ? ` through ${formatDisplayDate(endsOn)}` : ' for good';
        setNotice(
          (result.data as { status: string }).status === 'updated' ? `${address}'s Pro now runs${until}.` : `${address} has Pro${until}.`
        );
        setEmail('');
        setEndsOn('');
        setNote('');
      }
    );
  };

  return (
    <div className="space-y-4">
      {error && <p className="text-sm font-semibold text-danger">{error}</p>}
      {notice && <p className="text-sm font-semibold text-good">{notice}</p>}

      <div className="space-y-2">
        <h3 className="text-sm font-extrabold">Free plan&apos;s limits start</h3>
        <form onSubmit={saveStart} className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={startOn}
            onChange={(event) => setStartOn(event.target.value)}
            aria-label="First day of the Free plan's limits"
            className={smallInput}
          />
          <button type="submit" disabled={pending || startOn === (freeLimitsStartOn ?? '')} className={`${ui.primaryButton} px-3 py-1.5 text-xs`}>
            Save
          </button>
          {freeLimitsStartOn && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setStartOn('');
                run(() => setFreeLimitsStartAction(null), () => setNotice('Everyone has Pro until a date is set.'));
              }}
              className={`${ui.secondaryButton} px-3 py-1.5 text-xs`}
            >
              Clear
            </button>
          )}
        </form>
        <p className="text-xs text-muted">
          {freeLimitsStartOn
            ? `Riders without Pro of their own move to Free on ${formatDisplayDate(freeLimitsStartOn)}. They're told 5 days before.`
            : 'No date set: every rider has Pro.'}{' '}
          Founding riders and riders given Pro below aren&apos;t affected.
        </p>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-extrabold">Pro given by an admin ({grants.length})</h3>
        {grants.length === 0 ? (
          <div className={ui.emptyState}>Nobody has been given Pro.</div>
        ) : (
          <ul className={`${ui.card} divide-y divide-line`}>
            {grants.map((entry) => (
              <li key={entry.user_id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{entry.email}</p>
                  <p className={`text-xs ${ui.muted}`}>
                    {entry.ends_on ? `Through ${formatDisplayDate(entry.ends_on)}` : 'For good'}
                    {entry.note ? ` · ${entry.note}` : ''}
                  </p>
                </div>
                <ConfirmPopover
                  message={`Take Pro away from ${entry.email}? Their garage moves to the Free plan.`}
                  confirmLabel="Remove"
                  onConfirm={() => run(() => removeProGrantAction(entry.user_id))}
                >
                  {(open, props) => (
                    <button type="button" onClick={open} disabled={pending} className={`${ui.secondaryButton} px-3 py-1.5 text-xs`} {...props}>
                      Remove
                    </button>
                  )}
                </ConfirmPopover>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={grant} className="flex flex-wrap items-center gap-2">
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="Their sign-in email"
            aria-label="Rider's sign-in email"
            className={`${smallInput} min-w-56 flex-1`}
          />
          <input
            type="date"
            value={endsOn}
            onChange={(event) => setEndsOn(event.target.value)}
            aria-label="Last day of Pro (blank for good)"
            title="Last day of Pro (blank for good)"
            className={smallInput}
          />
          <input
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={200}
            placeholder="Note"
            aria-label="Note"
            className={`${smallInput} w-40`}
          />
          <button type="submit" disabled={pending || !email.trim()} className={`${ui.primaryButton} px-3 py-1.5 text-xs`}>
            Give Pro
          </button>
        </form>
        <p className="text-xs text-muted">
          Leave the date blank for Pro for good, or give the last day it lasts. Giving it again to the same rider changes
          the date.
        </p>
      </div>
    </div>
  );
}
