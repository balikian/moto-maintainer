'use client';

import { Check } from 'lucide-react';
import { FREE_CUSTOM_TASK_LIMIT, PRO_PRICE_MONTHLY, PRO_PRICE_YEARLY, PRO_TRIAL_DAYS } from '@/lib/plans';
import Modal from './Modal';
import { ui } from './ui';

/** What the rider reached for that's part of Pro; picks the dialog's first line. */
export type ProReason = 'bikes' | 'readOnly' | 'schedule' | 'specs' | 'share' | 'print' | 'spending' | 'customTasks' | 'plan';

const REASONS: Record<ProReason, string> = {
  bikes: 'The Free plan tracks one bike. Pro tracks every bike in your garage.',
  readOnly: 'On the Free plan, your other bikes are read-only: their history stays, but there are no reminders or new logs. Pro tracks every bike.',
  schedule: 'Manufacturer schedules are part of Pro. Free uses the starter checklist.',
  specs: 'Specs are part of Pro: oil, tires, torques and more, right on the tasks they go with.',
  share: 'Share links are part of Pro: a read-only page of your bike’s service history, for a buyer or your shop.',
  print: 'The printable history is part of Pro: your bike’s service record as a page to print or save as a PDF.',
  spending: 'The spending summary is part of Pro: what each bike has cost, by year and by category.',
  customTasks: `The Free plan has up to ${FREE_CUSTOM_TASK_LIMIT} custom tasks per bike. Pro has as many as you like.`,
  plan: 'Pro is everything in SwingArm, for every bike.',
};

const FEATURES = [
  'Every bike in your garage',
  'Manufacturer maintenance schedules',
  'Specs on the tasks they go with',
  'Share links and printable history',
  'Spending by year and category',
  'As many custom tasks as you like',
];

/** About Pro, opened where a Free rider reaches for a Pro feature. Subscribing comes with payments (ROADMAP.md section 6). */
export default function ProDialog({ reason, onClose }: { reason: ProReason; onClose: () => void }) {
  return (
    <Modal title="SwingArm Pro" closeOnOutsideClick onClose={onClose}>
      <div className="space-y-4">
        <p className="text-base">{REASONS[reason]}</p>
        <ul className="space-y-1.5">
          {FEATURES.map((feature) => (
            <li key={feature} className="flex items-start gap-2 text-sm">
              <Check size={16} className="mt-0.5 shrink-0 text-good" aria-hidden="true" />
              {feature}
            </li>
          ))}
        </ul>
        <p className="text-sm font-bold">
          {PRO_PRICE_MONTHLY} a month or {PRO_PRICE_YEARLY} a year, with a {PRO_TRIAL_DAYS}-day free trial.
        </p>
        <p className={`text-sm ${ui.muted}`}>
          Subscribing opens soon. Until then, the Free plan keeps your bike, its reminders and all your history.
        </p>
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className={ui.secondaryButton}>
            Got it
          </button>
        </div>
      </div>
    </Modal>
  );
}
