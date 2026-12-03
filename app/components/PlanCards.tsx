'use client';

import { useId, useState } from 'react';
import { formatDisplayDate } from '@/lib/dates';
import type { FreeBikeChoice, Plan } from '@/lib/plans';
import { canChangeFreeBike } from '@/lib/plans';
import type { Motorcycle } from '@/lib/types';
import ConfirmPopover from './ConfirmPopover';
import { ui } from './ui';

// The plan on screen (lib/plans.ts): the card that asks a Free rider to confirm
// the bike SwingArm kept, the note on a read-only bike, and More's Plan group.

const bikeName = (bike: Pick<Motorcycle, 'year' | 'make' | 'model'>) => `${bike.year} ${bike.make} ${bike.model}`;

/** "Pro · Founding rider", "Pro until Mar 31, 2027", "Free"…, for More's Plan group. */
export function planSummary(plan: Plan): string {
  if (!plan.pro) return 'Free';
  if (plan.source === 'founding') return 'Pro · Founding rider';
  if (plan.endsOn) return `Pro until ${formatDisplayDate(plan.endsOn)}`;
  return plan.source === 'everyone' ? 'Pro, free during early access' : 'Pro';
}

/** A bike dropdown and a button that saves the pick (with a confirm when it locks). */
function FreeBikePicker({
  bikes,
  currentId,
  locks,
  onChoose,
}: {
  bikes: Motorcycle[];
  currentId: string | null;
  /** Saving locks the choice (on Free), so ask first. */
  locks: boolean;
  onChoose: (bikeId: string) => Promise<string | null>;
}) {
  const selectId = useId();
  const [selected, setSelected] = useState(currentId ?? bikes[0]?.id ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const bike = bikes.find((entry) => entry.id === selected);

  const save = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    const result = await onChoose(selected);
    setSaving(false);
    if (result) setError(result);
    else setSaved(true);
  };

  const label = selected === currentId ? `Keep my ${bike?.model ?? 'bike'}` : `Track my ${bike?.model ?? 'bike'}`;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={selectId} className="sr-only">
          The bike the Free plan keeps
        </label>
        <select
          id={selectId}
          value={selected}
          onChange={(event) => {
            setSelected(event.target.value);
            setSaved(false);
          }}
          className={`${ui.input} w-auto min-w-0 flex-1 py-2`}
        >
          {bikes.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {bikeName(entry)}
            </option>
          ))}
        </select>
        {locks ? (
          <ConfirmPopover
            message={`Keep tracking your ${bike ? bikeName(bike) : 'bike'}? On the Free plan you can’t change it again.`}
            confirmLabel="Keep this bike"
            onConfirm={() => void save()}
          >
            {(open, popoverProps) => (
              <button type="button" onClick={open} {...popoverProps} disabled={saving || !selected} className={`${ui.primaryButton} px-3 py-2`}>
                {saving ? 'Saving…' : label}
              </button>
            )}
          </ConfirmPopover>
        ) : (
          <button type="button" onClick={() => void save()} disabled={saving || !selected} className={`${ui.primaryButton} px-3 py-2`}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        )}
      </div>
      {error && <p className={ui.errorBox}>{error}</p>}
      {saved && !locks && <p className="text-sm font-semibold text-good">Saved. When Pro ends, SwingArm keeps your {bike?.model ?? 'bike'}.</p>}
    </div>
  );
}

/** At the top of Tasks after Pro ends: SwingArm picked a bike for Free; keep it or change it once. */
export function FreeBikeCard({
  bikes,
  freeBikeId,
  onChoose,
  onOpenPro,
}: {
  bikes: Motorcycle[];
  freeBikeId: string | null;
  onChoose: (bikeId: string) => Promise<string | null>;
  onOpenPro: () => void;
}) {
  const bike = bikes.find((entry) => entry.id === freeBikeId);
  return (
    <section aria-labelledby="free-bike-title" className={`${ui.card} space-y-3 p-4`}>
      <h2 id="free-bike-title" className="text-base font-extrabold">
        {bike ? `SwingArm now tracks your ${bike.model}` : 'Pick the bike SwingArm tracks'}
      </h2>
      <p className="text-sm text-muted">
        You’re on the Free plan, which tracks one bike, so SwingArm picked {bike ? `your ${bikeName(bike)}` : 'one'}. Your other
        bikes and their history are still here, read-only. Want a different one? You can change it once.
      </p>
      <FreeBikePicker bikes={bikes} currentId={freeBikeId} locks onChoose={onChoose} />
      <button type="button" onClick={onOpenPro} className="text-sm font-bold text-accent hover:underline">
        Pro tracks every bike
      </button>
    </section>
  );
}

/** In place of a read-only bike's checklist on Free. */
export function ReadOnlyBikeCard({
  bike,
  freeBike,
  canChange,
  onTrackThisBike,
  onOpenPro,
}: {
  bike: Motorcycle;
  freeBike: Motorcycle | null;
  /** The rider may still change the bike Free keeps. */
  canChange: boolean;
  onTrackThisBike: () => void;
  onOpenPro: () => void;
}) {
  return (
    <section aria-labelledby="read-only-title" className={`${ui.card} space-y-3 p-4`}>
      <h2 id="read-only-title" className="text-base font-extrabold">This bike is read-only on the Free plan</h2>
      <p className="text-sm text-muted">
        The Free plan tracks one bike{freeBike ? `: your ${bikeName(freeBike)}` : ''}. Your {bike.model}’s history is still in
        History, but it has no reminders or new logs. Nothing is deleted, and Pro brings it all back.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onOpenPro} className={`${ui.primaryButton} px-3 py-2`}>
          See Pro
        </button>
        {canChange && (
          <ConfirmPopover
            message={`Track your ${bikeName(bike)} instead? On the Free plan you can’t change it again.`}
            confirmLabel="Track this bike"
            align="left"
            onConfirm={onTrackThisBike}
          >
            {(open, popoverProps) => (
              <button type="button" onClick={open} {...popoverProps} className={`${ui.secondaryButton} px-3 py-2`}>
                Track this bike instead
              </button>
            )}
          </ConfirmPopover>
        )}
      </div>
    </section>
  );
}

/** More's Plan group: the plan, the bike Free keeps (or would keep), and About Pro. */
export function PlanGroupContent({
  plan,
  choice,
  bikes,
  freeBikeId,
  onChoose,
  onOpenPro,
}: {
  plan: Plan;
  choice: FreeBikeChoice;
  bikes: Motorcycle[];
  freeBikeId: string | null;
  onChoose: (bikeId: string) => Promise<string | null>;
  onOpenPro: () => void;
}) {
  const freeBike = bikes.find((bike) => bike.id === freeBikeId) ?? null;
  const canChange = canChangeFreeBike(plan, choice, bikes);
  // Pro that doesn't end (founding riders, a grant for good) never needs a Free bike.
  const proForGood = plan.pro && (plan.source === 'founding' || (plan.source === 'grant' && plan.endsOn === null));
  const rowClass = 'space-y-2 border-b border-line py-3 last:border-b-0';

  let detail: string;
  if (!plan.pro) detail = 'One bike, the starter checklist, up to 5 custom tasks, reminders and all your history.';
  else if (plan.source === 'founding') detail = 'You’re a founding rider: SwingArm Pro is yours for good. Thank you!';
  else if (plan.endsOn) detail = `Everything in SwingArm, for every bike, until ${formatDisplayDate(plan.endsOn)}. Then the Free plan, unless you keep Pro.`;
  else if (plan.source === 'everyone') detail = 'Everything in SwingArm is free during early access.';
  else detail = 'Everything in SwingArm, for every bike.';

  return (
    <div>
      <div className={rowClass}>
        <span className="block text-base font-bold">{plan.pro ? 'SwingArm Pro' : 'Free plan'}</span>
        <span className="block text-sm font-medium text-muted">{detail}</span>
      </div>
      {!proForGood && bikes.length > 1 && (
        <div className={rowClass}>
          <span className="block text-base font-bold">{plan.pro ? 'When Pro ends, keep tracking' : 'The bike Free tracks'}</span>
          {canChange ? (
            <>
              <span className="block text-sm font-medium text-muted">
                {plan.pro
                  ? 'The Free plan tracks one bike; the others stay, read-only. You can change this until Pro ends.'
                  : 'You can change it once. Your other bikes stay, read-only.'}
              </span>
              <FreeBikePicker bikes={bikes} currentId={choice.freeBikeId ?? freeBikeId} locks={!plan.pro} onChoose={onChoose} />
            </>
          ) : (
            <span className="block text-sm font-medium text-muted">
              Your {freeBike ? bikeName(freeBike) : 'bike'}. Your other bikes stay, read-only; Pro tracks every bike.
            </span>
          )}
        </div>
      )}
      {!(plan.pro && plan.source === 'founding') && (
        <div className={rowClass}>
          <button type="button" onClick={onOpenPro} className="text-sm font-bold text-accent hover:underline">
            About Pro
          </button>
        </div>
      )}
    </div>
  );
}
