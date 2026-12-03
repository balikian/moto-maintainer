# Regression checklist

The core flows the QA tester walks on every pass, by tracing each one from the
screen through the server action and database and back. One line per flow;
add a line when a feature ships. Main code paths are in brackets.

## Sign-in and account

- Sign in with Google: lands on the garage; `next` can only be a path on this site. [`lib/actions/auth.ts`, `app/auth/callback`]
- Sign in by email: the email has a code and a link; the code typed into the card signs in anywhere (iPhone Home Screen app too), the link on the same browser. [`sendMagicLink`, `verifyEmailCode`, `supabase/templates/magic-link.html`]
- Sign out: push is turned off on this device first, then back to the home page. The device remembers it was on; the same rider signing in there again gets it back without a tap (if the browser allows), another rider doesn't; turning push off in More forgets it. [`MoreView`, `turnOffPushOnThisDevice`, `restorePushAfterSignIn`, `logout`]
- Delete account: only after typing DELETE; everything the rider owns is gone, submitted manuals stay; home shows "account deleted". [`deleteAccountAction`, `delete_my_account`]
- Signed-out visitors get the home page at `/`; signed-in riders get it at `/about`. [`app/page.tsx`, `HomePage`]

## Tasks

- New bike's tasks: the manufacturer schedule if there is one, else generic tasks by final drive and cooling, all without a start point. [`addBikeAction`, `getDefaultTasks`, `genericTasksFor`]
- "When were these last done?": Log a past service (any of these tasks, the next one starts on the same date), Start today, Never done, and Start all today / None done yet, each with a confirm. [`MaintenanceChecklist`, `setTaskStartAction`]
- Start today needs an odometer reading; Never done counts from 0 and January 1 of the model year. [`setTaskStartAction`, `fromNewBaseline`]
- Since I bought it (per task and for the group) shows only when the bike has a purchase date, and counts from that date and odometer. Without one, the group's text says where to add it. [`purchaseBaseline`, `setTaskStartAction`]
- Purchase date and odometer on Add and Edit bike: optional, both or neither, not in the future, not before the model year went on sale, not above the current odometer; clearing both removes it. In the data export and import. [`checkPurchase`, `addBikeAction`, `updateBikeAction`]
- Due states: distance or time, whichever comes first; Soon at 25% left, Urgent at 10%, Overdue past due; no-interval and no-start tasks. [`getTaskDueState`]
- Sorting: no-start group first, then cards most due first, then "All good" rows; ties by name. [`groupTasksByUrgency`]
- Odometer update: saves in miles, the same reading counts as a check-in, no reading shows Add reading. [`OdometerControl`, `updateOdometerAction`]
- Edit a task's intervals and category; Reset to default; Delete a task keeps its service records as one-offs. [`TaskCard`, `updateTaskIntervalsAction`, `deleteTaskAction`]
- Add a custom task: name, intervals, last done at (blank = current odometer; required when the bike has no reading) and on (not in the future), category. [`AddCustomTaskModal`, `createMaintenanceTaskAction`]
- Manual and schedule: submit a manual link (pending for riders), apply a schedule (updates, additions, starter tasks removed if never logged). [`BikeManualPanel`, `submitManualAction`, `applyModelScheduleAction`, `planScheduleApply`]
- Bike panel status counts and "N tasks need a start point". [`BikePanel`, `countTasksByStatus`]
- Getting started card at the top of Tasks: three steps; Got it or X hides it for good on that browser. [`GettingStarted`]

## Booking service

- Schedule service (Tasks): every task listed, most urgent first, any number can be ticked; due ones ticked to start; Where defaults to the bike's shop (Add a shop… there too); with a phone or email, the message (bike, odometer, ticked work) updates with the ticks until edited, and Text/Email/Call/Copy open it; saving needs a day, time optional. Only the bike's own tasks are saved. [`ScheduleServiceModal`, `saveBookingAction`, `cleanBooking`, `bookingRequestMessage`]
- Booked card at the top of Tasks, soonest first: when ("Tomorrow, 9:30 AM"), shop, tasks, notes; Add to calendar (Google Calendar link, .ics with a reminder the day before; timed = one hour, floating; else all day); Call/Directions; pencil changes it; Cancel removes it. Booked tasks say "Booked Nov 14". [`BookedService`, `bookingEvent`, `googleCalendarHref`, `bookingIcs`, `bookedDates`]
- From the booked day on, the card says "did it happen?" with Log it: Log service opens with its tasks ticked, its shop as Where, its day (if past); saving removes the booking. A removed shop leaves the booking without one; a removed bike removes its bookings. [`GarageApp` `handleLogService`, `service_bookings` foreign keys]

## Log service (bottom bar and task cards)

- Log service from the bar or a task card: tick any tasks plus an optional one-off, date (not in the future), optional odometer, where (Home and earlier places as choices), cost for the visit, notes; each task's baseline moves only if this is its newest service. [`LogServiceModal`, `logServiceAction`]
- The first logged service replaces a guessed start point (today, never done), however old. [`logServiceAction`]
- A task card's related jobs say "Do it with this" at the top of the list; tasks needing attention come next, the rest behind Show all tasks. [`batchCandidates`, `LogServiceModal`]
- Logging with a higher odometer raises the bike's odometer; a lower one never lowers it. [`logServiceAction`]
- Log service from pages outside the dashboard (`/?log=service`) opens the dialog once. [`AppNav`, `GarageApp`]

## History

- Service records newest first, grouped into visits (same day, odometer and place), with odometer (when there is one), where, cost and notes; delete a record with a confirm. [`ServiceHistoryView`, `groupServiceVisits`, `deleteServiceLogAction`]
- Deleting the record a task counts from moves the task back to its latest remaining record, or to no start point. [`rewindTaskIfNeeded`, `baselineFromLogs`]
- Spending: this year or all time, by category. [`SpendSummary`, `summarizeSpend`]
- Share button, and Export: CSV (with Where; formulas neutralized), printable page (owner only; anyone else gets "This page is private"). [`ExportMenu`, `ShareButton`, `buildServiceHistoryCsv`]

## Storage

- Garage ⋯ → Put in storage: battery type (guessed lithium from a battery spec saying so), the storage checklist (lithium: charge then disconnect, no trickle charger), the day (not in the future). Ticks save as they're made and survive closing. The card says "In storage since …". [`StorageModal`, `updateStorageAction`, `storageChecklist`, `checkStoredOn`]
- Tasks shows the stored card (since, weeks, checklist count) with Back on the road and Storage checklist (which can change the day and battery). [`StorageCard`]
- Back on the road: tasks due now, the road checklist (insurance first); Not yet keeps the ticks; Back on the road clears the day and all ticks. [`StorageModal`, `roadChecklist`]
- Storage day and battery type are in Download my data and Import a backup (a future day is dropped). [`buildAccountExport`, `parseAccountImport`]

## Garage

- Add a bike (year, make, model, optional odometer, drive, cooling); typed-in make/model joins the lists at once and goes for review. [`BikeFormModal`, `addBikeAction`, `suggestCustomModel`]
- Edit a bike's year, make or model; tasks and history stay. [`updateBikeAction`]
- Remove a bike with a confirm; its tasks, records and share links go; if it was active, the first bike becomes active. [`deleteBikeAction`, `GarageApp`]
- Switch the active bike (Garage, the bike name with 2+ bikes, desktop list); saved to the profile. [`BikeSwitcher`, `updatePreferencesAction`]
- Each bike shows its odometer and "1 overdue · 2 soon · N to set up". [`GarageView`, `BikeStatusLine`]
- Shops: add, edit and remove in Garage (name required; phone needs 3+ digits, email and website checked, website made https); removing one leaves its bikes with none and history unchanged. Pasted Google links are read on leaving the field and on the server: `tel:` and `sms:` → the number, a google.com/search link → a message saying the number isn't in it, google.com/url redirects → the site (utm_ dropped), a Google or Apple Maps link as the address → kept for Directions, with the address from it if spelled out. [`ShopFormModal`, `cleanShop`, `readPhone`, `readWebsite`, `readAddress`, `lib/actions/shops.ts`]
- A bike's shop: picked in Add and Edit bike (or Add a shop… there, which picks the new one); the card shows it with Call and Directions; Log service offers it right after Home. A bike can only point at its owner's shops. [`BikeFormModal`, `ShopLinks`, `shopSuggestions`, `motorcycles_shop_fkey`]

## More

- Each group (Preferences, Reminder emails, Push, Your data, SwingArm, Admins only) opens and closes; closed by default with a one-line summary; remembered per browser. [`MoreView` `Group`, `useStoredToggle`]
- Distance units (miles or km) change every distance shown and typed; stored values stay in miles. [`usePreferences`, `lib/units.ts`]
- Theme Auto/Light/Dark, cached so the first paint matches. [`usePreferences`, `THEME_BOOT_SCRIPT`]
- Reminder email switches (tasks, odometer, monthly summary). [`updatePreferencesAction`]
- Push: turn on for this device, send a test, the two type switches; iPhone Safari asks for Add to Home Screen first. [`usePush`, `lib/actions/push.ts`]
- Download my data (JSON, with shops and booked service); Import a backup adds bikes as new, all or nothing, duplicates unticked; a bike's shop reuses one with the same name or is added. [`buildAccountExport`, `importAccountDataAction`, `parseAccountImport`]
- Install SwingArm row where the browser offers it. [`useInstallPrompt`]
- `?view=` with a junk value falls back to Tasks. [`useView`]

## Public pages

- Home, `/help`, `/privacy`, `/terms` render signed out; signed-in riders on a phone also get the bottom bar. [`SiteChrome`, `AppNav`]
- `/help` matches what the app does (update it when buttons or behavior change). [`app/help/page.tsx`]
- Analytics only on production; addresses sent without share tokens, bike ids or query strings (except `view`); events carry no names, emails or ids. [`SiteAnalytics`, `redactAnalyticsUrl`, `trackEvent`]

## Share and print pages

- Printable history `/history/<bikeId>`: owner only (others get 404), light theme, prints cleanly. [`app/history/[bikeId]`]
- Shared history `/share/<token>`: read-only for anyone with an active token; revoked or short tokens show "isn't available"; no email shown. [`app/share/[token]`, `get_shared_history`]
- Revoke a share link: the old link stops at once; a new one gets a new token. [`revokeShareLinkAction`, `createShareLinkAction`]

## Plans (Free and Pro)

Full walk-through: `docs/test-plans/free-and-pro.md`.

- Who has Pro: founding riders, then an admin's grant, then everyone until Admin → Plans' date; no date means everyone. More → Plan says which. [`planFor`, `usePlan`, `PlanGroupContent`]
- Free: one bike (Add bike opens About Pro), starter tasks only (a schedule is offered as Pro), up to 5 custom tasks, no specs, share, print or spending. The server refuses each even from a stale tab. [`lib/planServer.ts`, `ProDialog`]
- Pro ends: the app or the daily job keeps one bike (the rider's pick, else the open bike, else the first), pauses its manufacturer tasks and brings back the starter tasks with start points carried over; other bikes are read-only. The rider may change SwingArm's pick once. [`planChangesFor`, `apply_plan_changes`, `FreeBikeCard`, `ReadOnlyBikeCard`]
- Pro comes back: paused tasks return, taking newer start points from service logged on Free; the starter tasks that stood in are removed. [`planProSwitch`]
- Notices: "Pro ends on …" 5 days before and "Pro has ended" once after, by email and push, only to riders it changes something for. [`planNoticeFor`, `lib/planNotice.ts`]

## Admin

- `/admin` is 404 for non-admins; admins see manuals without a schedule, new makes/models and manual links to review. [`app/admin/page.tsx`, `is_app_admin`]
- Founding riders: New invite link shows a `/join/<code>` link for this site; signing up through it (Google, Apple or an email code, in a private window) makes the rider a founding rider (sprocket on the avatar, a line on More, counted on the link); a link turned off says it has ended and signs up without the sprocket; Add founding rider by email, and Remove (with a confirmation). [`FoundingRidersAdmin`, `app/join/[code]`, `proxy.ts`, `redeem_invite`]
- Import a schedule from manual pages (admin-only Claude call), review, save as approved; older copies for the same model and years are replaced. [`extractScheduleAction`, `saveModelScheduleAction`]
- "Also use this schedule for" (admins): other models of the same make each get a copy of the schedule (and the manual link, when read from a link); a re-import with the same models replaces each copy. [`ImportScheduleModal`, `saveModelScheduleAction` `alsoModels`, `otherModelsOf`]
- Add a schedule (admin page): year dropdowns and the bike form's make/model dropdowns (shared `MakeModelFields`, Other / Not Listed to type), manual link saved as approved (new make/model added to the lists), then import reading the PDF from the link; links also prefill the import on "manual but no schedule" rows and Manual & schedule. Link fetch is admin-only and only to public addresses, re-checked on redirects. [`AddScheduleForm`, `addManualAsAdminAction`, `app/api/admin/manual-pdf`, `parseManualUrl`]
- Approve or reject manual links and makes/models; review badge on the avatar and in More. [`reviewManualAction`, `reviewCustomModelAction`, `CountBadge`]

## Reminders and push

- Daily job (15:00 UTC): only with the cron secret; off production needs `?only=` or `?dry-run`. [`app/api/cron/reminders`]
- Task reminders at Soon and Overdue, once each per service cycle, not in a bike's first 7 days, never for tasks without a start point. [`planDailyReminders`]
- Odometer check-in every 30 days the reading stays the same, not while the bike is stored. [`planDaily`]
- Stored bike: a battery check every 28 days in storage (under the task reminder switches, `storage:` keys), lithium wording when the battery is lithium; one bike's links to it. [`planDaily`, `storageSentence`, `dailyPush`]
- Monthly summary on the 1st to 3rd, about last month, if turned on. [`planMonthlySummary`]
- Push: same reminders under `push:` keys, one push a day to every device, gone devices deleted, failures released for the next run. [`planPushReminders`, `runReminderJob`, `lib/push.ts`]
- Email cap of 80 a run; claims before sending, releases on failure. [`runReminderJob`]
- Admin review email: once a day to each admin while manual links or makes/models are pending; manual links show the site only, never a clickable link; a wrong job secret is refused. [`admin_review_digest`, `adminReviewEmail`, `runReminderJob`]

## Unsubscribe

- The email's "Turn off these emails" asks first, then turns off that kind; push is left alone. [`app/unsubscribe`, `unsubscribe_reminders`]
- One-click List-Unsubscribe POST works without signing in; a bad token is refused. [`app/api/unsubscribe`]
