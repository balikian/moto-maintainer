# Results: Free and Pro (paid tiers, step 1)

Test plan: `docs/test-plans/free-and-pro.md`. Run on **T = Dec 2, 2026** (Pacific),
about 21:55 to 22:55, against swingarm-test from a local dev server on port 3001,
code at `d5cde24` (the same code as `68f9901`; only ROADMAP.md changed between them).

**Bottom line:** every case in the plan passes (60 of 60). Two problems turned up
outside the listed cases, and both are worth fixing before the date is set on
production:

- **X1:** when Pro ends a second time, SwingArm keeps the bike it picked last
  time, not the bike the rider has open.
- **X2:** importing a data file brings the manufacturer schedule onto Free,
  unpaused, which reopens the subscribe-and-cancel loophole.

There are also a few smaller notes, listed after the two problems.

## How it was run

- **Accounts:** Admin is the owner's account. Admin is also a founding rider,
  so it covered P4. Rider A and Rider B were new sign-ups made for this run
  (email codes read from the inbox they forward to). Neither is a founding
  rider or an admin.
- **Bike S:** the 2025 Husqvarna Norden 901. Its approved schedule on
  swingarm-test has 39 tasks.
- **Rider A's garage:**
  - **A1:** Bike S.
  - **A2:** a 2020 Honda CB500X, with starter tasks.
  - **A3:** a 2019 Yamaha MT-07.
- **Browser:** a headless Microsoft Edge driven by Playwright, at a desktop
  size (1280×900), plus one check at phone size (F2). Results were also checked
  in the database, by reading swingarm-test's API as the signed-in rider.
- **Daily job:** called with `?only=` for one rider each time, as the plan says.
- **Not covered:** push notifications (no test device subscribed) and the owner
  items O1–O5. Both plan emails were delivered to the inbox the test addresses
  forward to ("Your SwingArm Pro ends on Dec 4, 2026" and "SwingArm now tracks
  your Norden 901"), ready for O3.
- **One slip of mine, fixed at once:** in section 6, I reused an admin step that
  also gave Rider A Pro through Jan 1, 2027. I removed it right away. The date
  was already cleared, and no Rider A page or job ran in between, so it changed
  nothing.

## Problems found (outside the listed cases)

### X1. A second Pro ending keeps last time's automatic pick, not the open bike

**Steps** (Rider B, after F9):

1. Rider B is on Free with two bikes. SwingArm picked the SV650 (`free_bike_picked_by = auto`).
2. Admin gives Rider B Pro for good. Rider B reloads and opens the CB500X, so
   the profile's open bike is the CB500X.
3. Admin removes the grant. Rider B reloads.

**Expected:** SwingArm picks the bike the rider has open, the CB500X. That's
what F9 expects ("for the bike open last"), and the roadmap says SwingArm takes
"the profile's active bike, else their first bike".

**Saw:** the card says "SwingArm now tracks your SV650". Rider B lands on the
CB500X, the bike they had open, and it's read-only. The profile still reads
SV650, `auto`, while the open bike is the CB500X.

**Why:** the automatic pick is never cleared. Neither the Pro branch of
`planChangesFor` nor `apply_plan_changes` resets `free_bike_id` or
`free_bike_picked_by`, and `freeBikeFor` prefers a saved pick over the open
bike. Every Free rider gets an automatic pick saved, even with one bike. So this
affects any rider who was on Free once, then had Pro (a subscription or a
grant), then went back to Free. Their one free change lets them recover, but
their reminders follow the old bike until they notice.

**A possible fix:** clear an `auto` pick when a rider is back on Pro, or rank
the open bike above an `auto` pick.

### X2. Importing a data file brings the manufacturer schedule onto Free

**Steps** (S7, Rider B on Free with no bikes): More → Import a backup, using
Rider A's setup file, then import one bike (A1, with the schedule applied and 6
custom tasks).

**Expected:** on Free, the imported bike gets the same treatment as a bike that
goes from Pro to Free: manufacturer tasks paused, the starter tasks restored,
and the "Pro adds them" card.

**Saw:** the bike has its whole manufacturer checklist, active. There's no card,
and nothing is paused, even after a reload. In the database its 45 tasks are 42
with source `custom` and 3 with source `starter`, and none with `schedule`. So
the bike also has 42 "custom" tasks, past the 5-task limit.

**Why:** `lib/actions/accountImport.ts` sets
`source: taskSource({ task_name })`, a guess from the name. Its comment says
"The file doesn't say where a task came from". The download doesn't include
`source`.

**Effect:**
- **The loophole is back.** Subscribe, apply the schedule, download, cancel,
  remove the bike, import: the manufacturer schedule then stays on Free for
  good. The roadmap made pausing on Free precisely to close this loophole.
- **Restores on Pro too.** A Pro rider who restores a backup ends up with tasks
  that will never pause when Pro ends.

**A possible fix:** add `source` to the download. When a file has no `source`,
match the task names against the model's schedule. On Free, run the plan
switch (pause or leave out the schedule tasks) after importing.

## Smaller notes

- **F2, Log service:** on a read-only bike, Log service is **shown but
  disabled**, both in the desktop header and in the raised button of the
  phone's bottom bar. The plan says "isn't offered". Nobody can log from it, so
  this is a pass. Hiding it would match the wording.
- **R2, a leftover starter task:** after Free and back to Pro, A1 keeps the
  starter "Check battery and terminals". It stood in for no manufacturer task,
  so `planProSwitch` keeps it, as its comment says. It has no start point,
  though, so after the round trip A1 asks "When were these last done?" about
  one task it didn't have before. It isn't duplicated on later round trips.
- **R2, F6's record:** the oil change logged on Free (on the starter task) now
  shows as **"One-off"** in History and on the share page, because that
  starter task was removed when Pro came back. The record itself is kept.
- **Wording (older code, more visible now):** with exactly one task, "When were
  these last done?" reads "This task won't come due until **they** have a start
  point" (`MaintenanceChecklist.tsx:162`, from Oct 23). Going to Free often
  leaves exactly one task there.
- **L2, Manual dialog:** pressing "Pro adds it to your checklist" in Manual &
  schedule replaces the dialog with About Pro, so Got it lands back on Tasks,
  not in the Manual dialog.
- **R5, no confirmation:** saving the Free bike pick on Pro gives no visible
  confirmation (it does save).
- **L8, Spending:** the Spending section, and with it the Pro button, appears
  only once a bike has a service record. With no records, there's no Pro prompt
  for spending.
- **Setup, the schedule on Pro:** adding Bike S on Pro applied its schedule
  automatically, so "Apply to my checklist" wasn't needed. This is expected.

## Results by case

### 0. Setup

| ID | Result | Notes |
|---|---|---|
| 0.1 | Pass | `npm test` 418/418, `tsc --noEmit` and `eslint .` clean. |
| 0.2–0.6 | Pass | Port 3000 was another project, so the dev server ran on 3001. The plans migration (`20261202120000`) is on swingarm-test. Reminder emails were already on for the new riders. A1's checklist was recorded: 38 manufacturer tasks starting Dec 2 at 5,000 mi, the manufacturer oil task starting Nov 29 at 4,900 mi, and 6 custom tasks starting Dec 1. |

### 1. Pro during early access

| ID | Result | Notes |
|---|---|---|
| P1 | Pass | Summary "Pro, free during early access"; "SwingArm Pro"; "Everything in SwingArm is free during early access."; About Pro. |
| P2 | Pass | "When Pro ends, keep tracking", a picker with three bikes, and Save. |
| P3 | Pass | Fourth bike, Specs, the printable page (`/history/<id>` renders), the Spending section and a seventh custom task all work, with no About Pro. The fourth bike and the seventh task were then removed. |
| P4 | Pass | Admin: "Pro · Founding rider", "You're a founding rider: SwingArm Pro is yours for good. Thank you!", no About Pro, no picker. |
| P5 | Pass | `plan.switched` 0, `preview` empty. |

### 2. Pro ending soon (date Dec 5)

| ID | Result | Notes |
|---|---|---|
| E1 | Pass | "Pro until Dec 4, 2026"; the detail text matches word for word; the picker uses Save. |
| E2 | Pass | `preview`: "Your SwingArm Pro ends on Dec 4, 2026" (key `plan-ending:2026-12-04`); `plan.switched` 0. No push (no device). |
| E3 | Pass | Rider B gets no notice, with no bikes or with one starter-task bike. |
| E4 | Pass | The real run sent 1; the dry run after it lists nothing. The email arrived. |
| E5 | Pass | With the date at Dec 12, nothing is listed. |

### 3. Grants

| ID | Result | Notes |
|---|---|---|
| G1 | Pass | No date, a grant through Jan 1, 2027: "Pro, free during early access". |
| G2 | Pass | Date Jan 31, 2027: "Pro until Jan 30, 2027". |
| G3 | Pass | Date Dec 22: "Pro until Jan 1, 2027". |
| G4 | Pass | The list says "For good"; Plan: "SwingArm Pro", "Everything in SwingArm, for every bike.", no picker. |
| G5 | Pass | "No rider signs in as … They need to sign up first." |
| G6 | Pass | Date Dec 2, a grant through Dec 6: "Pro until Dec 6, 2026"; `preview` "Your SwingArm Pro ends on Dec 6, 2026"; `plan.switched` 0. |
| G7 | Pass | Confirm box: "Take Pro away from …? Their garage moves to the Free plan." Then the list is empty. |

### 4. Pro ends: the daily job switches the garage

| ID | Result | Notes |
|---|---|---|
| J1 | Pass | `plan.switched` 1; `preview` "SwingArm now tracks your Norden 901" (key `plan-ended:2026-12-01`). |
| J2 | Pass | `plan.switched` 1, `failed` 0, sent 1, no errors. Before the app opened, the database showed the job had done it: 39 manufacturer tasks paused, 12 starter tasks added, and the pick A1 (`auto`). |
| J3 | Pass | Tasks starts with the card, the picker, "Keep my Norden 901" and "Pro tracks every bike", then "Husqvarna's schedule for the Norden 901 has 39 tasks. Pro adds them to your checklist." The checklist is the starter tasks. |
| J4 | Pass | The starter oil task counts "from Nov 29, 2026 at 4,900 mi". Ten matching starter tasks took Dec 2 at 5,000 mi. "Check battery and terminals" (no match) is under "When were these last done?". All 6 custom tasks are there. |
| J5 | Pass | The oil record logged on the manufacturer task is still in History. |
| J6 | Pass | `plan.switched` 0, no second email. |

### 5. Free: the bike Free keeps, read-only bikes

| ID | Result | Notes |
|---|---|---|
| F1 | Pass | "Free"; "Free plan"; the one-line summary matches word for word; "The bike Free tracks" with a picker; About Pro. |
| F2 | Pass (note) | Read-only card naming A1, with See Pro and Track this bike instead. No checklist, storage, booking, repairs or schedule cards. The odometer is plain text. Log service is shown but disabled (see the notes). |
| F3 | Pass | Records shown; no delete buttons and no Log a service. |
| F4 | Pass | "Read-only on the Free plan" on A2 and A3. Edit bike and Put in storage open About Pro with the read-only reason. Remove bike is still there. |
| F5 | Pass | The read-only reason, six features, "$3.99 a month or $29.99 a year, with a 14-day free trial.", "Subscribing opens soon…". Got it closes it. |
| F6 | Pass | Logged on the starter oil task today at 5,100 mi. |
| F7 | Pass | Confirm box: "Keep tracking your 2025 Husqvarna Norden 901? On the Free plan you can't change it again." Then the card is gone, and Plan reads "Your 2025 Husqvarna Norden 901. Your other bikes stay, read-only; Pro tracks every bike." with no picker. |
| F8 | Pass | Track this bike instead is gone on A2. |
| F9 | Pass | The card names the bike open last (the SV650). See X1 for a case where it doesn't. |
| F10 | Pass | Confirm box: "Track your 2020 Honda CB500X instead? On the Free plan you can't change it again." The CB500X became writable and the other bike read-only. The card is gone, and Plan has no picker. |
| F11 | Pass | After removing the tracked bike, the remaining one is tracked and writable, with no card. |

### 6. Pro comes back

| ID | Result | Notes |
|---|---|---|
| R1 | Pass | `plan.switched` 1 on both the dry run and the real run; no errors. |
| R2 | Pass (notes) | Manufacturer checklist back; the manufacturer oil task counts from F6 (Dec 2, 5,100 mi); F6's record is in History; A2 and A3 writable; no Free cards. See the notes: the leftover battery task, and F6's record showing as "One-off". |
| R3 | Pass | The P1 text. |
| R4 | Pass | `plan.switched` 0. |
| R5 | Pass | Saved A2 with no confirm box. With the date at T: no card, A1 read-only (the card names the CB500X), nothing paused on A1, and Plan "Your 2020 Honda CB500X…" with no picker. |
| R6 | Pass | Back to Pro, every bike writable. |
| R7 | Pass | The app made the switch on reload. No card, the starter tasks with start points carried over (oil from Dec 2 at 5,100 mi), the battery task not duplicated, A2 and A3 read-only. |
| R8 | Pass | Manufacturer checklist back, as in R2. |

### 7. Free limits (Rider B, one bike)

| ID | Result | Notes |
|---|---|---|
| L1 | Pass | 12 starter tasks (none from the schedule); "Husqvarna's schedule for the Norden 901 has 39 tasks. Pro adds them to your checklist." and About Pro with the schedule reason. |
| L2 | Pass | The schedule is listed; "Pro adds it to your checklist" opens About Pro (schedule). The manual link is there. Submitting a manual link works ("Thanks! You can use this link now…"); I removed my test link afterwards. |
| L3 | Pass | Add bike in the panel and in Garage opens About Pro: "The Free plan tracks one bike. Pro tracks every bike in your garage." No form. |
| L4 | Pass | Specs in the panel and on the Garage card opens About Pro (specs). No specs shown. |
| L5 | Pass | Five custom tasks saved; the sixth opens About Pro ("up to 5 custom tasks per bike"). |
| L6 | Pass | Share opens About Pro (share). |
| L7 | Pass | The menu item opens About Pro (print). `/history/<id>` says "The printable history is part of Pro", with "Back to your history". |
| L8 | Pass (note) | With a record: "Pro shows what this bike has cost" opens About Pro (spending). With no records it doesn't show. |
| L9 | Pass | CSV and account data both download. |
| L10 | Pass | Start points, odometer, Log service with a cost, how-to links, repairs, a shop, storage there and back. |
| L11 | Pass | Rider A's A1 share link opens signed out while Rider A is on Free. |

### 8. The server's own checks (stale tabs)

Each tab was loaded while the rider had a grant for good; the grant was then
removed in admin, and the tab was used without reloading.

| ID | Result | Error shown |
|---|---|---|
| S1 | Pass | "The Free plan tracks one bike. Pro tracks every bike in your garage." |
| S2 | Pass | All four actions (log service, edit bike, odometer, delete a record): "This bike is read-only on the Free plan, which tracks one bike. Its history is still in History. Pro tracks every bike." |
| S3 | Pass | "That's part of SwingArm Pro." |
| S4 | Pass | "That's part of SwingArm Pro." |
| S5 | Pass | "That's part of SwingArm Pro." |
| S6 | Pass | "The Free plan has up to 5 custom tasks per bike. Pro has as many as you like." |
| S7 | Pass | Two bikes: "The Free plan tracks one bike. Pro tracks every bike in your garage." One bike: imported. (But see X2.) |

### 9. Clean up

| ID | Result | Notes |
|---|---|---|
| 9 | Done | Date cleared and no grants left. Dry runs for Rider A and Rider B show nothing pending. |

**Test accounts left behind on swingarm-test:**
- **Rider A:** three bikes (A1 with its manufacturer checklist, 6 custom tasks
  and the leftover battery task; A2; A3), a share link for A1, and a saved Free
  pick of A1 (the rider's).
- **Rider B:** one bike, imported from Rider A's file in S7 (it has the X2
  problem), plus a test shop and a test repair.
- **Admin:** unchanged, apart from the date and grants, which were set and then
  cleared.

## Retest after the fixes (section 10)

Run on **Dec 3, 2026** (Pacific), about 09:45 to 10:30, against swingarm-test
from a local dev server on port 3001, code at `faffec6`, with migration
`20261203120000_plan_changes_v2.sql` on swingarm-test. Same accounts, browser
and job calls as the first run. Before starting, `npm test` (423 tests),
`npx tsc --noEmit` and `npx eslint .` all passed.

**Bottom line:** all six retest cases pass. The first run's X1 and X2 are
fixed, and so are three of its smaller notes (the leftover battery task, the
"One-off" record and the one-task wording). Two small notes follow the table.

| ID | Result | Notes |
|---|---|---|
| X1 | Pass | Rider B, two bikes: the Norden 901 (imported) and an SV650. On Free with the Norden open, SwingArm picked it (`free_bike_picked_by` `auto`). Gave Pro for good and reloaded: the pick was cleared (`free_bike_id` and `free_bike_picked_by` both null). Opened the SV650, removed the grant, reloaded: "SwingArm now tracks your SV650", "…so SwingArm picked your 2021 Suzuki SV650", and the pick is `auto` on the SV650. The first run named the old pick here. |
| X1b | Pass | Rider A's own pick (A1, `rider`) was kept through the job's switch to Free, a grant for good, and the grant's removal. No card after either reload, and More → Plan reads "Your 2025 Husqvarna Norden 901. Your other bikes stay, read-only; Pro tracks every bike." with no picker. |
| X2 | Pass | Free: Rider B, with no bikes, imported A1 from Rider A's file. Result: 39 manufacturer tasks, all with source `schedule` and paused; 12 starter tasks added; 6 custom tasks (the file's own; the first run gave 42). Tasks shows "Husqvarna's schedule for the Norden 901 has 39 tasks. Pro adds them to your checklist." The starter oil task took the file's start point (Nov 29, 4,900 mi). Pro: after removing that bike, the same import gave 39 `schedule` tasks, none paused, plus the 6 custom ones, and no starter tasks or card. |
| X3 | Pass | Rider A: the job switched A1 to Free, and the starter oil task was logged in the app (Dec 3, 5,200 mi). With Rider A's tabs closed, a grant for good; the dry run and the real run each had `plan.switched` 1, no errors. The record now points at the manufacturer oil task (shown as "Routine" in History), and that task counts from Dec 3, 5,200 mi. Every starter task left A1, including "Check battery and terminals", so A1 is 39 manufacturer tasks plus 6 custom, all "All good", with no "When were these last done?" section. (The words still appear in the Getting started tips.) |
| X4 | Pass | Rider A on Pro, More → Plan: Save showed "Saved. When Pro ends, SwingArm keeps your CB500X.", then "…keeps your Norden 901." after picking A1 again. The message goes away when the selection changes. |
| X5 | Pass | **Pro ends** (date Dec 6): the dry run listed "Your SwingArm Pro ends on Dec 5, 2026"; the real run sent it, and the next dry run had nothing. Body: "To keep Pro, subscribe on the More tab in the SwingArm app: $3.99 a month or $29.99 a year. Or stay on the Free plan, and nothing is deleted." and "Pick yours on the More tab, under Plan, …". **Pro has ended** (date Dec 3, Rider A's tabs closed): the dry run had `plan.switched` 1 and "SwingArm now tracks your Norden 901"; the real run had switched 1, sent 1 and no errors, and the next dry run had nothing. Body: "Your SwingArm Pro ended on Dec 2, 2026, so you're on the Free plan…", "You can change it once, on the More tab in the SwingArm app." and "To get Pro back, subscribe on the More tab in the SwingArm app: …". In neither email does the first paragraph repeat the heading. |

**Also confirmed:** with one task waiting for a start point, the card reads
"When was this last done?" and "This task won't come due until it has a start
point."

**Notes:**

- **X3, the record's name:** the moved record keeps the name it was logged
  under, so History lists "Replace engine oil and filter" (the starter task's
  name), shown as "Routine", not the manufacturer task's longer name. It is
  linked to the manufacturer task. If "shows under the manufacturer oil task"
  meant its name too, this would need a change.
- **X3, a record from the first run:** the Dec 2 oil change logged on Free in
  the first run still shows as "One-off". The fix moves records only when Pro
  comes back from now on, and doesn't repair ones already left without a task.
  This only affects test data, since the date has never been set on
  production.
- **X2, custom tasks over the limit:** an import on Free keeps all the file's
  custom tasks, here 6, one over Free's 5. That is the same as when Pro ends
  (J4 keeps all 6), and the 6th can't be added by hand. It's noted in case the
  limit should apply to imports.

**Clean up:** date cleared and no grants left. Both riders' tabs were
reloaded on Pro, and dry runs for Rider A and Rider B show nothing pending.
The dev server was stopped and the saved browser sessions were deleted.

**Test accounts now on swingarm-test:**
- **Rider A:** three bikes as before. A1 has its manufacturer checklist and 6
  custom tasks (the leftover battery task is gone) and one more oil change
  (Dec 3). Free pick: A1 (the rider's). Two more plan emails were sent (Pro
  ends on Dec 5; now tracks your Norden 901).
- **Rider B:** the first run's imported Norden (with the X2 problem) was
  removed. Rider B now has a Norden 901 imported on Pro (39 manufacturer tasks
  and 6 custom) and a 2021 Suzuki SV650 with starter tasks. No saved pick.
