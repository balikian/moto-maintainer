import { formatDisplayDate } from './dates';
import { bikeTitle } from './historyExport';
import type { PlanNoticeDetails } from './planReminders';
import { PRO_PRICE_MONTHLY, PRO_PRICE_YEARLY } from './plans';

// What the "Pro ends" and "Pro has ended" notices say (lib/plans.ts
// planNoticeFor), by email (lib/reminderEmail.ts) and push (lib/pushMessage.ts).

export type PlanNoticeContent = {
  subject: string;
  paragraphs: string[];
  button: { label: string; path: string };
  /** The push notification's body: short. */
  pushBody: string;
};

export function planNoticeContent({ notice, bike, severalBikes, manufacturerTasks }: PlanNoticeDetails): PlanNoticeContent {
  const name = bikeTitle(bike);
  if (notice.kind === 'ending') {
    const day = formatDisplayDate(notice.endsOn);
    const paragraphs = [
      // The heading already says when Pro ends, so the first paragraph doesn't repeat it.
      `To keep Pro, subscribe on the More tab in the SwingArm app: ${PRO_PRICE_MONTHLY} a month or ${PRO_PRICE_YEARLY} a year. Or stay on the Free plan, and nothing is deleted.`,
    ];
    if (severalBikes) {
      paragraphs.push(
        `The Free plan tracks one bike. Pick yours on the More tab, under Plan, or SwingArm will keep your ${name}. Your other bikes and their history stay, read-only.`
      );
    }
    if (manufacturerTasks) {
      paragraphs.push(
        `Your ${name} will go back to the starter checklist, counting from your last services. Its manufacturer tasks are kept, and come back if you get Pro again.`
      );
    }
    return {
      subject: `Your SwingArm Pro ends on ${day}`,
      paragraphs,
      button: severalBikes ? { label: 'Pick your bike', path: '/?view=more' } : { label: 'Open SwingArm', path: '/' },
      pushBody: severalBikes
        ? `The Free plan tracks one bike. Tap to pick yours, or SwingArm keeps your ${bike.model}.`
        : `Your ${bike.model} goes back to the starter checklist. Tap to see your plan.`,
    };
  }

  const paragraphs = [`Your SwingArm Pro ended on ${formatDisplayDate(notice.endedOn)}, so you’re on the Free plan. Nothing was deleted.`];
  if (severalBikes) {
    paragraphs.push(
      `The Free plan tracks one bike, so reminders now cover your ${name}. Your other bikes and their history are still there, read-only. Want a different bike? You can change it once, on the More tab in the SwingArm app.`
    );
  }
  if (manufacturerTasks) {
    paragraphs.push(
      `Your ${name} is back on the starter checklist, counting from your last services. Its manufacturer tasks are kept, and come back with Pro.`
    );
  }
  paragraphs.push(`To get Pro back, subscribe on the More tab in the SwingArm app: ${PRO_PRICE_MONTHLY} a month or ${PRO_PRICE_YEARLY} a year.`);
  return {
    subject: severalBikes ? `SwingArm now tracks your ${bike.model}` : `Your ${bike.model} is on the starter checklist`,
    paragraphs,
    button: { label: 'Open SwingArm', path: '/' },
    pushBody: severalBikes
      ? `Reminders now cover your ${bike.model}. Tap to change it once, or to see Pro.`
      : `Pro ended, so your ${bike.model} is on the starter checklist. Its manufacturer tasks are kept.`,
  };
}
