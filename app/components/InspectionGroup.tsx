'use client';

import { useId, useState, type ReactNode } from 'react';
import { Check, ChevronDown, ClipboardCheck } from 'lucide-react';
import type { TaskDueState } from '@/lib/maintenance';
import { dueLabel, intervalLabel } from '@/lib/taskLabels';
import type { MaintenanceTask, UnitSystem } from '@/lib/types';
import { DueSegments, STATUS_TEXT } from './TaskCard';
import { ui } from './ui';

type InspectionGroupProps = {
  entries: { task: MaintenanceTask; dueState: TaskDueState }[];
  dueState: TaskDueState;
  unitSystem: UnitSystem;
  /** "card" when it needs attention; "row" in the compact lists. */
  variant: 'card' | 'row';
  /** One of the checks as a row that opens to its details, how-to and buttons. */
  renderCheck: (entry: { task: MaintenanceTask; dueState: TaskDueState }) => ReactNode;
  /** Log every check at once (they can be unticked in the dialog). */
  onLogAll: () => void;
};

const PREVIEW = 3;

/**
 * Quick checks that come due together (lib/taskGroups.ts), shown as one
 * inspection: its countdown, a few of the checks by name, and when opened,
 * every check plus Log all. Each check still opens on its own.
 */
export default function InspectionGroup({ entries, dueState, unitSystem, variant, renderCheck, onLogAll }: InspectionGroupProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const first = entries[0].task;
  const noStart = dueState.status === 'NoStart';
  const due = dueLabel(dueState, unitSystem, first.interval_mileage);
  const count = entries.length;
  const meta = `${count} quick checks · ${intervalLabel(first, unitSystem)}`;
  const names = entries.map(({ task }) => task.task_name);
  const preview = names.slice(0, PREVIEW).join(', ') + (count > PREVIEW ? `, and ${count - PREVIEW} more` : '');

  const details = open && (
    <div id={`${id}-checks`} className={`border-t border-line ${variant === 'card' ? 'rounded-b-2xl bg-raised' : ''}`}>
      <p className="px-4 pt-3 text-sm text-muted">
        Quick checks the manual lists for the same visit. Tap one for how to do it, or to log it on its own.
      </p>
      <ul className="divide-y divide-line">{entries.map(renderCheck)}</ul>
      <div className="border-t border-line px-4 py-3">
        <button type="button" onClick={onLogAll} className={`w-full ${ui.primaryButton}`}>
          <Check size={16} strokeWidth={2.6} /> {noStart ? `Log a past inspection (${count} checks)` : `Log all ${count} checks`}
        </button>
      </div>
    </div>
  );

  if (variant === 'row') {
    return (
      <li>
        <button
          type="button"
          onClick={() => setOpen((previous) => !previous)}
          aria-expanded={open}
          aria-controls={`${id}-checks`}
          className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2.5 text-left"
        >
          <span className="flex min-w-0 items-center gap-2">
            <ChevronDown size={16} className={`shrink-0 text-muted transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden="true" />
            <span className="min-w-0">
              <span className="block font-semibold">Inspection</span>
              <span className="block text-xs text-muted">{meta}</span>
            </span>
          </span>
          {!noStart && (
            <span className="shrink-0 text-sm font-semibold text-muted tabular-nums">
              {due.value} {due.caption}
            </span>
          )}
        </button>
        {details}
      </li>
    );
  }

  return (
    <article className={ui.card}>
      <button
        type="button"
        onClick={() => setOpen((previous) => !previous)}
        aria-expanded={open}
        aria-controls={`${id}-checks`}
        className="block w-full px-4 pb-3.5 pt-4 text-left"
      >
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-base font-bold leading-snug">
              <ClipboardCheck size={17} className="shrink-0 text-accent" aria-hidden="true" /> Inspection
            </span>
            <span className="mt-0.5 block text-sm text-muted">{meta}</span>
          </span>
          <span className={`flex shrink-0 flex-col items-end ${STATUS_TEXT[dueState.status]}`}>
            <span className="text-2xl font-extrabold leading-none tracking-tight tabular-nums">{due.value}</span>
            <span className="mt-1 text-xs font-bold">{due.caption}</span>
          </span>
        </span>
        <DueSegments dueState={dueState} />
        {!open && <span className="mt-3 block text-sm text-muted">{preview}</span>}
      </button>
      {details}
    </article>
  );
}
