'use server';

import { getSignedInClient } from '../supabase/server';
import type { PushPreferences, ReminderPreferences, Theme, UnitSystem } from '../types';
import { SIGNED_OUT_ERROR, type ActionResult } from './result';

const REMINDER_COLUMNS = {
  taskReminders: 'email_task_reminders',
  odometerReminders: 'email_odometer_reminders',
  monthlySummary: 'email_monthly_summary',
} as const satisfies Record<keyof ReminderPreferences, string>;

const PUSH_COLUMNS = {
  taskReminders: 'push_task_reminders',
  odometerReminders: 'push_odometer_reminders',
} as const satisfies Record<keyof PushPreferences, string>;

type ProfileChanges = {
  unit_system?: UnitSystem;
  theme?: Theme;
  active_bike_id?: string | null;
} & Partial<Record<(typeof REMINDER_COLUMNS)[keyof ReminderPreferences], boolean>>
  & Partial<Record<(typeof PUSH_COLUMNS)[keyof PushPreferences], boolean>>;

export async function updatePreferencesAction(
  preferences: {
    unitSystem?: UnitSystem;
    theme?: Theme;
    activeBikeId?: string | null;
    reminders?: Partial<ReminderPreferences>;
    push?: Partial<PushPreferences>;
  }
): Promise<ActionResult> {
  const { supabase, user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };

  const changes: ProfileChanges = {};
  if (preferences.activeBikeId === null) {
    changes.active_bike_id = null;
  } else if (typeof preferences.activeBikeId === 'string') {
    // Row-level security hides other riders' bikes, so this finds only the user's own.
    const bike = await supabase.from('motorcycles').select('id').eq('id', preferences.activeBikeId).maybeSingle();
    if (bike.error) return { error: `Couldn't save your settings: ${bike.error.message}` };
    if (!bike.data) return { error: 'That bike isn’t in your garage.' };
    changes.active_bike_id = preferences.activeBikeId;
  }
  if (preferences.unitSystem === 'imperial' || preferences.unitSystem === 'metric') {
    changes.unit_system = preferences.unitSystem;
  }
  if (preferences.theme === 'dark' || preferences.theme === 'light' || preferences.theme === 'system') {
    changes.theme = preferences.theme;
  }
  for (const key of Object.keys(REMINDER_COLUMNS) as (keyof ReminderPreferences)[]) {
    const value = preferences.reminders?.[key];
    if (typeof value === 'boolean') changes[REMINDER_COLUMNS[key]] = value;
  }
  for (const key of Object.keys(PUSH_COLUMNS) as (keyof PushPreferences)[]) {
    const value = preferences.push?.[key];
    if (typeof value === 'boolean') changes[PUSH_COLUMNS[key]] = value;
  }
  if (Object.keys(changes).length === 0) return {};

  // Update the existing profile row. Only create one if the user doesn't have
  // it yet, so saving a setting never touches the other profile columns.
  const updated = await supabase.from('profiles').update(changes).eq('id', user.id).select('id');
  if (updated.error) return { error: `Couldn't save your settings: ${updated.error.message}` };
  if (updated.data.length > 0) return {};

  const fullName = user.user_metadata?.full_name ?? user.user_metadata?.name ?? user.email ?? '';
  const inserted = await supabase.from('profiles').insert({ id: user.id, full_name: fullName, ...changes });
  if (inserted.error) return { error: `Couldn't save your settings: ${inserted.error.message}` };
  return {};
}

/**
 * Saves what the rider did with the feedback note (lib/feedbackNote.ts): `done` (sent
 * feedback or rated) hides it for good; `closed` (Not now or ✕) hides it for a while
 * and counts toward hiding it for good.
 */
export async function feedbackNoteAction(outcome: 'done' | 'closed'): Promise<ActionResult> {
  const { supabase, user } = await getSignedInClient();
  if (!user) return { error: SIGNED_OUT_ERROR };
  const now = new Date().toISOString();

  if (outcome === 'done') {
    const updated = await supabase.from('profiles').update({ feedback_note_done_at: now }).eq('id', user.id);
    return updated.error ? { error: `Couldn't save that: ${updated.error.message}` } : {};
  }
  if (outcome !== 'closed') return { error: 'Unknown choice.' };

  const profile = await supabase.from('profiles').select('feedback_note_closes').eq('id', user.id).maybeSingle();
  if (profile.error) return { error: `Couldn't save that: ${profile.error.message}` };
  const closes = typeof profile.data?.feedback_note_closes === 'number' ? profile.data.feedback_note_closes : 0;
  const updated = await supabase
    .from('profiles')
    .update({ feedback_note_closed_at: now, feedback_note_closes: closes + 1 })
    .eq('id', user.id);
  return updated.error ? { error: `Couldn't save that: ${updated.error.message}` } : {};
}
