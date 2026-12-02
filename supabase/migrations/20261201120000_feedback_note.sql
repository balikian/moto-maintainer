-- The feedback note at the top of Tasks (app/components/FeedbackNote.tsx,
-- lib/feedbackNote.ts) asks a rider once for feedback and, in the phone apps, a
-- store rating. Its state is saved on the account so closing it on one device
-- hides it on the others. profiles' "Owners manage their profile" policy already
-- covers these columns.

alter table public.profiles
  -- Sent feedback or rated: the note is done for good.
  add column feedback_note_done_at timestamptz,
  -- The last Not now or close; the note comes back once, 60 days later.
  add column feedback_note_closed_at timestamptz,
  add column feedback_note_closes smallint not null default 0
    constraint profiles_feedback_note_closes_check check (feedback_note_closes >= 0);
