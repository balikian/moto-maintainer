# Test plan: Free and Pro (paid tiers, step 1)

For a testing agent working in this repo. Step 1 builds the plans: who has
Pro, what Free limits, what happens when Pro ends or comes back, and the
notices the daily job sends. Nobody can subscribe yet; Pro comes from being a
founding rider, an admin's grant, or the free period before
`plan_settings.free_limits_start_on`.

Read first: `lib/plans.ts` (the rules, with comments), `ROADMAP.md` section 6
(the decisions), and this repo's `CLAUDE.md` (commands, PowerShell, never run
`npm run build` while a dev server runs).

**Report** each case as pass, fail or blocked, by its ID. For a failure, give
the steps, what you expected, what you saw, and a screenshot or the JSON. Put
the report in `docs/test-plans/free-and-pro-results.md`. Don't fix code unless
the owner asks.

## Ground rules

- **Test database only.** Local dev (`.env.local`) uses swingarm-test. Never
  link the Supabase CLI to production, and never run `supabase db reset`.
- **The date applies to everyone on swingarm-test** who isn't a founding
  rider or granted Pro. Tell the owner before setting it, and clear it when
  you're done (section 9). Where a case only needs one rider on Free or Pro,
  it uses a grant instead.
- **Every job call names one rider:** `?only=<email>`. Without `dry-run` the
  job really sends email and push, and changes that rider's garage.
- **No emails, secrets or tokens in files you write** (this repo is public).
  Call the accounts Rider A, Rider B and Admin in your report.
- **Dates** are relative to **T**, the day you run the tests, in this PC's
  time zone. "T+3" is three days after. The app shows dates like "Dec 5, 2026".
- **One ask at a time** when you need the owner.

## 0. Setup

1. In PowerShell, from `moto-maintainer/`: `npm test`, `npx tsc --noEmit`,
   `npx eslint .`. All three must pass (418+ tests).
2. **Start the dev server.** Port 3000 may be taken by another project on
   this PC, so check what answers there first. If it isn't SwingArm, run
   `npx next dev -p 3001` in the background and use `http://localhost:3001`.
   If it stops on first run with a printed message, start it again.
3. **Accounts.** Ask the owner for three sign-ins on swingarm-test, and how
   you'll get into each one in the browser. Email sign-in sends a 6-digit
   code: either the owner signs the browser in for you, or you read the code
   with a mail tool they let you use.
   - **Admin:** the owner's account, listed in `app_admins`. Used only for
     `/admin`.
   - **Rider A:** not a founding rider, not an admin, no grant.
   - **Rider B:** the same, with no bikes (a fresh sign-up is best).
4. **Bike S.** Ask the owner for a make, model and year with an approved
   schedule on swingarm-test. To check it, add it to a garage: the Manual &
   schedule dialog shows a schedule.
5. **Rider A's garage**, built while Pro (no date set):
   - **A1 = Bike S.** Apply its schedule (Manual & schedule → Apply to my
     checklist). Set start points (Start today). Log an oil change on the
     manufacturer oil task, dated a few days ago. Add **6** custom tasks.
   - **A2:** a bike without a schedule (generic starter tasks). Log one
     service.
   - **A3:** any third bike.
   - Turn on task reminder emails (More). Make A1 the open bike.
   - Create a share link for A1 (History → Share) and keep its address.
   - More → download account data; keep the file (section 8).
   - **Don't** save a pick in More's "When Pro ends, keep tracking" until
     R5. Saving it there makes it the rider's pick, which skips the card that
     J3 checks.
6. Write down A1's checklist (task names, last done) to compare in sections
   4 and 6.

### Calling the daily job

From `moto-maintainer/` in PowerShell. The secret is read from `.env.local`
and never printed:

```powershell
$secret = ((Select-String -Path .env.local -Pattern '^CRON_SECRET=(.*)$').Matches[0].Groups[1].Value).Trim('"')
$email = '<the rider's email>'
# Dry run: what would be sent and changed. Sends nothing, records nothing.
Invoke-RestMethod -Uri "http://localhost:3001/api/cron/reminders?dry-run&only=$email" -Headers @{ Authorization = "Bearer $secret" } | ConvertTo-Json -Depth 6
# Real run, one rider: sends, records, and changes their garage.
Invoke-RestMethod -Uri "http://localhost:3001/api/cron/reminders?only=$email" -Headers @{ Authorization = "Bearer $secret" } | ConvertTo-Json -Depth 6
```

In the result, `plan.switched` counts riders whose garage was switched (or
would be, on a dry run). `preview` lists each email and push with its
subject and keys.

### Setting the plan (Admin, at `/admin` → Plans)

- **Free plan's limits start:** a date and Save, or Clear. With no date,
  everyone has Pro.
- **Pro given by an admin:** email, last day (blank for good), note, Give Pro.
  Remove takes it away. Giving it again changes the date.

Each signed-in tab reads the plan when it loads, and switches the garage
then if it doesn't match. **Reload the rider's tab after every change in
admin**, except where a case says to keep a tab closed or stale.

## 1. Pro during early access (no date set)

| ID | Steps | Expected |
|---|---|---|
| P1 | Admin: Plans shows no date. Rider A: More → Plan. | Summary "Pro, free during early access"; "SwingArm Pro"; "Everything in SwingArm is free during early access."; an About Pro link. |
| P2 | Rider A: More → Plan. | "When Pro ends, keep tracking" with a bike picker and a **Save** button (don't press it yet). |
| P3 | Rider A: add a 4th bike, open Specs, Print / Save as PDF, Spending, add a 7th custom task on A1. Then delete the 4th bike and the 7th task. | All work; no About Pro anywhere. |
| P4 | A founding rider's account (ask the owner if Admin is one): More → Plan. | "Pro · Founding rider", "SwingArm Pro is yours for good", no About Pro, no bike picker. |
| P5 | Job dry run, Rider A. | `plan.switched` 0. No "Pro ends" or "now tracks" subject in `preview`. |

## 2. Pro ending soon

Admin: set the date to **T+3**, so Pro ends on T+2.

| ID | Steps | Expected |
|---|---|---|
| E1 | Rider A: reload, More → Plan. | Summary "Pro until <T+2>". Detail: "Everything in SwingArm, for every bike, until <T+2>. Then the Free plan, unless you keep Pro." The picker still uses Save. |
| E2 | Job dry run, Rider A. | `preview` has an email "Your SwingArm Pro ends on <T+2>", plus a push with that title if Rider A has push on. `plan.switched` 0. |
| E3 | Rider B with no bikes: dry run. Then give Rider B one bike without a schedule; dry run again. | No plan notice either time, since Pro ending changes nothing for them. |
| E4 | Real run, Rider A. Then a dry run, Rider A. | The real run sends the email. The dry run no longer lists it: it goes once. (The owner reads it, O3.) |
| E5 | Admin: date T+10. Dry run, Rider A. | No "Pro ends" email yet: more than 5 days away. |

## 3. Grants

| ID | Steps | Expected |
|---|---|---|
| G1 | Admin: clear the date. Give Rider A Pro, last day T+30. Rider A: reload, More → Plan. | Still "Pro, free during early access": with no date, the free period has no end, so it outlasts the grant. |
| G2 | Admin: set the date to T+60. Rider A: reload. | "Pro until <T+59>" (the later of the two ends). |
| G3 | Admin: set the date to T+20. Rider A: reload. | "Pro until <T+30>" (the grant now lasts longer). |
| G4 | Admin: give Rider A Pro again with a blank date. | The list says "For good". Rider A's Plan: "SwingArm Pro", "Everything in SwingArm, for every bike.", no bike picker. |
| G5 | Admin: give Pro to an email nobody signs in with. | "No rider signs in as … They need to sign up first." |
| G6 | Admin: set the date to **T** and give Rider A Pro ending **T+4**. Rider A: reload. Dry run, Rider A. | More → Plan: "Pro until <T+4>". `preview` has "Your SwingArm Pro ends on <T+4>" (a new notice: E4's was for another day). `plan.switched` 0. |
| G7 | **Close every Rider A tab.** Admin: remove Rider A's grant (a confirm box first). | Gone from the list. Rider A is now on Free, with the date at T. |

## 4. Pro ends: the daily job switches the garage (Rider A, app closed)

Rider A's tabs stay closed until J3: this tests a rider who hasn't visited.
The date is T, from G6.

| ID | Steps | Expected |
|---|---|---|
| J1 | Dry run, Rider A. | `plan.switched` 1. `preview` has an email "SwingArm now tracks your <A1 model>" (subject for several bikes). |
| J2 | Real run, Rider A. | `plan.switched` 1, `plan.failed` 0, no `errors`. The "now tracks" email is sent (the owner reads it, O3). |
| J3 | Rider A: open the dashboard on A1. | Tasks starts with the card "SwingArm now tracks your <A1 model>", a bike picker, and "Pro tracks every bike". The checklist is the **starter** tasks, not the manufacturer ones. |
| J4 | Compare with setup step 6. | The starter oil task ("Replace engine oil and filter") counts from the oil change logged on the manufacturer oil task: same date and miles. Other starter tasks with a matching manufacturer task take its start point. Starters with no match sit in "When were these last done?". All 6 custom tasks are still there and work. |
| J5 | History on A1. | Every record is still there, including the ones logged on manufacturer tasks. |
| J6 | Dry run again, Rider A. | `plan.switched` 0, and no second "now tracks" email. |

## 5. Free: the bike Free keeps, read-only bikes

Continue as Rider A, on Free.

| ID | Steps | Expected |
|---|---|---|
| F1 | More → Plan. | Summary "Free"; "Free plan"; "One bike, the starter checklist, up to 5 custom tasks, reminders and all your history."; "The bike Free tracks" with a picker; About Pro. |
| F2 | Switch to A2 (the bike list, or Garage → open A2). | Tasks shows "This bike is read-only on the Free plan", naming A1 as the tracked bike, with **See Pro** and **Track this bike instead**. No checklist, storage, booking, repairs or schedule cards. The odometer is plain text. Log service isn't offered (header or bottom bar). |
| F3 | History on A2. | Records shown; no delete buttons, no Log a service. |
| F4 | Garage: the A2 and A3 cards. | Each says "Read-only on the Free plan". Edit and Storage open About Pro (the read-only reason). Remove is still there (don't use it). |
| F5 | See Pro on A2. | About Pro: the read-only reason, six features, "$3.99 a month or $29.99 a year, with a 14-day free trial", "Subscribing opens soon…". Got it closes it. |
| F6 | Back on A1: log a service on the starter oil task, dated today. | Saves. Kept for R2. |
| F7 | On the card at the top of Tasks, press "Keep my <A1 model>". A confirm box says it can't be changed again on Free. Confirm. | The card goes away. More → Plan: "Your <A1>. Your other bikes stay, read-only; Pro tracks every bike." with no picker. |
| F8 | Switch to A2. | "Track this bike instead" isn't offered any more. |

The one change, on Rider B (a grant keeps the date out of it):

| ID | Steps | Expected |
|---|---|---|
| F9 | Admin: give Rider B Pro for good. Rider B: reload, add a second bike (two in all). Admin: remove Rider B's grant. Rider B: reload. | Rider B is on Free (date T). The "SwingArm now tracks your …" card shows, for the bike open last. |
| F10 | Rider B: open the other bike, Track this bike instead → confirm. | That bike becomes the tracked one: its checklist shows; the first turns read-only. The card is gone and More → Plan has no picker. |
| F11 | Rider B: Garage → Remove the tracked bike. | The remaining bike becomes the tracked one and is writable. (With two or more left, the card would come back: deleting the tracked bike frees the pick.) |

## 6. Pro comes back

Close every Rider A tab, then Admin: clear the date.

| ID | Steps | Expected |
|---|---|---|
| R1 | Dry run, Rider A; then a real run. | `plan.switched` 1 both times; no `errors`. |
| R2 | Rider A: open A1. | The manufacturer checklist is back as in setup step 6, and the manufacturer oil task counts from F6's service (today). Starter tasks that stood in for manufacturer tasks are gone; F6's record is still in History. A2 and A3 are writable again. No Free cards. |
| R3 | More → Plan. | Back to the P1 text. |
| R4 | Dry run, Rider A. | `plan.switched` 0. |
| R5 | Rider A, on Pro: More → Plan, pick **A2**, Save (no confirm box on Pro). Admin: set the date to T. Rider A: reload. | No card on Tasks: the pick was the rider's, so A2 is tracked and A1 is read-only. A2 has no manufacturer tasks, so nothing pauses. More → Plan shows A2 with no picker. |
| R6 | Admin: clear the date. Rider A: reload. | Back to Pro, every bike writable. |
| R7 | Rider A: More → Plan, pick **A1**, Save. Admin: set the date to T. Rider A: reload (this time the app makes the switch, not the job). | No card (the rider's pick). A1 shows the starter tasks, with start points carried over as in J4. A2 and A3 are read-only. |
| R8 | Admin: clear the date. Rider A: reload. | A1's manufacturer checklist is back, as in R2. |

## 7. Free limits (Rider B, one bike)

Admin: set the date to T. Rider B: delete any bikes left from section 5,
then reload.

| ID | Steps | Expected |
|---|---|---|
| L1 | Add Bike S, Rider B's only bike. | It gets the **starter** tasks, not the schedule. A card on Tasks: "<Make>'s schedule for the <model> has N tasks. Pro adds them to your checklist." with About Pro. |
| L2 | Manual & schedule. | The schedule is listed; its button says "Pro adds it to your checklist" and opens About Pro (schedule reason). The manual link opens; submitting a manual link still works. |
| L3 | Add a second bike (bike list, Garage, or the panel). | About Pro, "The Free plan tracks one bike…". No Add bike form. |
| L4 | Specs (panel and Garage card). | About Pro (specs). No starred specs on cards or tasks. |
| L5 | Add 5 custom tasks, then a 6th. | The first 5 save; the 6th opens About Pro ("up to 5 custom tasks per bike"). |
| L6 | History: Share. | About Pro (share). |
| L7 | History: Export → Print / Save as PDF. Then open `/history/<bike id>` directly. | The menu item opens About Pro (print). The page says "The printable history is part of Pro", with a link back to History. |
| L8 | History: Spending. | A Pro button that opens About Pro (spending). |
| L9 | Export → Download spreadsheet (CSV); More → download account data. | Both work. |
| L10 | Storage, repairs and upgrades, shops, how-to links, Log service, start points, odometer. | All work for this bike. |
| L11 | Open Rider A's A1 share link (setup step 5) signed out, while Rider A is on Free (date T, no grant). | It still works: existing links keep working on Free. |

## 8. The server's own checks (stale tabs)

The UI hides Pro actions, so check that the server refuses them anyway. Load
a tab while the rider has Pro (a grant for good), remove the grant in admin
(date still T), then act in the old tab **without reloading it**.

| ID | Steps | Expected error |
|---|---|---|
| S1 | Rider B with one bike: Add bike → submit. | "The Free plan tracks one bike. Pro tracks every bike in your garage." |
| S2 | Rider A, on A2 (read-only on Free, since R7 picked A1): log a service; edit the bike; update its odometer; delete one of its records. | "This bike is read-only on the Free plan, which tracks one bike…" each time. |
| S3 | Rider B, on Bike S: Manual & schedule → Apply to my checklist. | "That's part of SwingArm Pro." |
| S4 | Rider B: create a share link. | "That's part of SwingArm Pro." |
| S5 | Rider B: Specs → change a value → save. | "That's part of SwingArm Pro." |
| S6 | Rider B at 5 custom tasks: add a 6th. | "The Free plan has up to 5 custom tasks per bike. Pro has as many as you like." |
| S7 | Rider B on Free with no bikes (reload, not stale): More → import the account data file from setup step 5, choosing 2 bikes. Then choose 1. | 2 bikes: "The Free plan tracks one bike…". 1 bike: it imports. |

## 9. Clean up

Admin: clear the date and remove any grants you added. Tell the owner which
test accounts you changed. Stop the dev server if you started it.

## 10. Retest after the fixes (2026-12-03)

The fixes for the first run's results (`free-and-pro-results.md`): migration
`20261203120000_plan_changes_v2.sql`, on swingarm-test. Add the results to
the same file, under a new heading.

| ID | Steps | Expected |
|---|---|---|
| X1 | Repeat the first run's X1 steps on Rider B: Free with two bikes and SwingArm's pick; give Pro for good; reload and open the other bike; remove the grant; reload. | The card names the bike open last. The profile's pick is cleared while on Pro (`free_bike_picked_by` null), unless the rider picked. |
| X1b | Rider A (the rider's own pick): give Pro, then remove it. | The rider's pick is kept; no card. |
| X2 | Rider B on Free with no bikes: import Bike S from a file whose bike had the schedule applied. | The schedule's tasks come in paused, the starter tasks are added, the "Pro adds them" card shows, and custom tasks are only the file's own custom ones. On Pro, the same import gives the schedule's tasks source `schedule`. |
| X3 | Repeat R1–R2 (Free, log the starter oil task, back to Pro). | The record logged on Free shows under the manufacturer oil task, not "One-off". "Check battery and terminals" (added on Free, never used) is gone, so nothing new sits in "When were these last done?". |
| X4 | Pro, More → Plan: Save a pick. | "Saved. When Pro ends, SwingArm keeps your …". |
| X5 | Job dry run and real run for a rider with Pro ending (E2, E4), and one after it ends (J1–J2). | Emails: no paragraph repeats the heading; they point to "the More tab in the SwingArm app". |

## Owner items (not for the agent)

These need eyes on the layout, a phone, or a real inbox.

- **O1 Layout:** the Free cards on Tasks (keep or change the bike, the
  read-only bike), More's Plan group, About Pro, the printable-history
  notice, Garage's read-only line. Phone and desktop, light and dark.
- **O2 Wording:** every card, dialog and error above reads well.
- **O3 Emails and push:** the "Pro ends" and "Pro has ended" emails and
  pushes, on a phone and in a mail app. Buttons open the right page (Pick
  your bike → More). Reminders after the switch cover only the tracked bike.
- **O4 Phone apps:** the same flows in the Android and iPhone apps. They load
  the site, so nothing needs rebuilding.
- **O5 First impression:** as a brand-new rider on Free, does the app feel
  complete with one bike, and does Pro feel worth $3.99?
