@AGENTS.md

# SwingArm

SwingArm (swingarm.app) is a motorcycle maintenance tracker: riders add bikes, track maintenance tasks by distance and time (whichever comes first), log service, and export or share a bike's service history. Web app first; it will later be wrapped as a phone app with Capacitor.

**Plans and open decisions are in `ROADMAP.md`. Read it at the start of a session; update it when something is decided or done.**

Stack: Next.js 16 (App Router, Turbopack), React 19, Tailwind CSS 4, Supabase (auth + Postgres), Anthropic SDK (schedule import). TypeScript throughout.

## Commands

Run Node commands in **PowerShell**: it has Node 22. Git Bash on this machine resolves an old Node 11 through nvm, which can't run the tooling.

- `npm run dev`: dev server on http://localhost:3000. The user usually has one running.
- `npm test`: unit tests (`lib/**/*.test.ts`, Node's test runner via tsx).
- `npx tsc --noEmit` and `npx eslint .`: typecheck and lint. Run both, plus tests, before committing.
- `npm run build`: production build. **Never run it while the dev server is running.** Both write `.next/`, and a concurrent build once corrupted the dev cache and hung the server. If the dev server ever hangs at high CPU: stop it, delete `.next/`, restart.
- `npm run sync:bikes`: refresh `lib/data/motorcycles.json` (makes and models) from the NHTSA API.
- `npm install` also runs `scripts/copy-pdf-worker.mjs`, which copies the pdf.js worker into `public/` (gitignored).
- Phone apps (Capacitor): `npx cap sync android` (or `ios`) after changing `capacitor.config.ts`, `mobile/` or Capacitor plugins. The app loads production unless synced with `$env:CAPACITOR_SERVER_URL='http://<PC's address>:3000'` (PowerShell), the dev server on this PC (test database); sync again without it before a store build. The test site can't be used: Vercel's login sends the app out to the phone's browser. `npm run app:icons` regenerates the icons and splash from `assets/app/`. Building and running needs Android Studio (`npx cap open android`). Command-line builds: `android\gradlew.bat installDebug` with `JAVA_HOME` set to Android Studio's downloaded JDK 21 (`%USERPROFILE%\.jdks\jbr-21.*`), not its bundled Java 25, which Gradle 8 can't run. Keep Gradle at 8.14.3 (`android/gradle/wrapper/`): Android Studio offers upgrades, and Gradle 9.6+ breaks Capacitor's Android build plugin (8.13).

## Layout

- `app/GarageApp.tsx` (rendered by `app/page.tsx`): the dashboard. Loads data, wires handlers to the components, and shows one of four screens picked in the bottom bar (`AppNav`): Tasks, History, Garage, More. The screen is kept in the URL (`/?view=garage`) by `useView`.
- `app/components/`: UI. Shared Tailwind class strings live in `ui.ts`; modals use `Modal.tsx`; the logo is `BrandLogo.tsx` (files in `public/brand/`).
- `app/hooks/`: `useSupabaseQuery` (keyed loading with `reload()`), `useAuthUser`, `usePreferences` (units, theme, active bike and reminder emails, saved to `profiles`; theme is Auto/Light/Dark, cached in localStorage so the boot script in `layout.tsx` applies it before the first paint), `useView` (the open screen), `useStoredToggle` (collapse state in localStorage).
- `app/components/HomePage.tsx`: the public home page (about, pricing, apps, FAQ): what signed-out visitors get at `/`, and `/about` for signed-in riders. `app/help`: the public how-to ("How SwingArm works"); update it when features change. `app/privacy` and `app/terms` (layout in `LegalPage.tsx`): update them, and their date, when the app starts collecting new data, uses a new service that handles riders' data (analytics, payments, push), or adds paid plans. Public pages share `SiteChrome.tsx` (header, footer); a new one goes in `app/sitemap.ts`, and if it sets its own `openGraph` it spreads `OPEN_GRAPH` (`lib/site.ts`) to keep the link preview picture (`app/opengraph-image.tsx`). Only production is indexable (`app/robots.ts`, and noindex in `layout.tsx` elsewhere). Sign-in is `app/login` (`LoginCard.tsx`): Google, Sign in with Apple (shown only with `NEXT_PUBLIC_APPLE_SIGN_IN=on`, set per environment once that database's Apple provider is set up; the iPhone app uses Apple's own sheet through `AppleSignInPlugin.swift` and `signInWithAppleToken`, everywhere else Apple's web page), and an emailed code. Public facts like the support address are in `lib/site.ts`.
- `app/history/[bikeId]`: owner-only printable history. `app/share/[token]`: public read-only shared history. `app/admin`: admin page: invite links and founding riders, import schedules for bikes that have a manual but no schedule, and review submitted manual links and new makes/models.
- Founding riders (`founding_riders`; free for good, the paid tier included) come through invite links, `app/join/[code]` (`lib/invites.ts`): `proxy.ts` saves the opened code in a cookie and redeems it (`redeem_invite`) on the first signed-in request, whichever way the rider signed in. Riders can only read their own row; admins add or remove riders and turn links on or off. Founding riders get a sprocket on their avatar (`FoundingBadge`).
- `lib/actions/`: server actions. Every database write goes through these, and each one checks the signed-in user.
- `lib/maintenance.ts`: due-state logic (`getTaskDueState`), urgency sorting, and default tasks: the manufacturer schedule if there is one, else generic starter tasks picked by final drive and cooling (`genericTasksFor`). Applying a schedule removes starter tasks that were never logged.
- `lib/modelData.ts`: lookups in the shared per-model tables (`bike_manuals`, `model_schedules`).
- `lib/bikeCatalog.ts`: the make/model dropdown lists: `lib/data/motorcycles.json` plus approved rider-added names from `custom_models`.
- `lib/scheduleExtraction.ts`: server-only Claude call that reads a maintenance schedule from manual page images.
- Reminder emails: `lib/reminders.ts` (what each rider gets), `lib/reminderEmail.ts` (templates), `lib/reminderJob.ts` (the daily run, called by Vercel Cron at `app/api/cron/reminders`), `lib/email.ts` (Resend). Unsubscribe links go to `app/unsubscribe` and `app/api/unsubscribe`.
- Web push: the same daily job also pushes (`lib/pushMessage.ts` text, `lib/push.ts` sending). Devices are rows in `push_subscriptions`, turned on per device on More (`app/hooks/usePush.ts`, `lib/actions/push.ts`); `public/sw.js` is the service worker that shows them. The phone app gets the phone's own notifications instead, through Firebase Cloud Messaging (`lib/fcm.ts`; Firebase project `swingarm-e40d2`, one for both app ids): its token is saved in `push_subscriptions` as kind `fcm`, and taps open the notification's page (`NativeAppLinks.tsx`). The Android build needs `android/app/google-services.json` from Firebase's Project settings, and the iPhone build the two `GoogleService-Info` files in `ios/App/App/Firebase/` (see its README; without them the app builds but can't turn on notifications); they're gitignored because the repo is public. On iPhone, `AppDelegate.swift` trades Apple's push address for a Firebase token, so the job sends to both phones the same way.
- Subscriptions (Pro, paid; `docs/payments-plan.md`): RevenueCat runs the purchases (Stripe on the web, Apple and Google in the apps) and knows riders by their user id. SwingArm keeps a copy in `subscriptions`, written only by `save_subscription`/`end_subscription` with the server's secret, from what RevenueCat's REST API v2 says (`lib/revenuecat.ts`; the pure part, `lib/subscriptionSync.ts`). The webhook `app/api/revenuecat` and `syncMySubscriptionAction` (after a purchase) both sync that way, never trusting what they were sent. `planFor` counts an active subscription as Pro.
- `supabase/migrations/`: SQL for the schema and row-level security.
- Phone apps: `capacitor.config.ts` (app id `app.swingarm`, which can't change once published; development builds are `app.swingarm.dev`, "SwingArm Dev", so they install beside the store app), `android/` and `ios/` (the native projects; each has the app's own print plugin, and Android a downloads one; iPhone saves files through the share sheet). The apps are a native shell whose web view loads the hosted site, so web changes reach them without a store update. `mobile/` is all that ships inside the app (the offline page). Icon and splash sources are SVGs in `assets/app/`. Links that open the app: `app.swingarm://` (Google sign-in's return) and the swingarm.app pages in `lib/appLinks.ts` (Android App Links: the manifest's intent filter lists the same paths, and `public/.well-known/assetlinks.json` holds Play's app signing key; iPhone universal links: `public/.well-known/apple-app-site-association` lists them for Team ID `W92KMFBD35`, which is also `DEVELOPMENT_TEAM` in the Xcode project). Store builds: bump `versionCode` in `android/app/build.gradle`, sync without `CAPACITOR_SERVER_URL`, then Android Studio's Build → Generate Signed App Bundle (upload key kept outside the repo) and upload to Play.

## Conventions

- **Distances are stored in miles.** Convert only at display and input, with `lib/units.ts`. Exception: `model_schedule_tasks` keeps the manual's own unit (km or mi) and converts when tasks are created.
- **Dates are calendar days** (`YYYY-MM-DD`). Use `lib/dates.ts`, never `new Date('YYYY-MM-DD')`, which parses as UTC and shows the previous day in US time zones.
- **A task needs a start point.** Tasks created for a bike start with none (`NO_START`, status `NoStart`: never due) until the rider logs a past service or picks Start today, Never done (`fromNewBaseline`: 0 miles, January 1 of the model year) or Since I bought it (`purchaseBaseline`, from the bike's optional purchase date and odometer). Logging a service moves the baseline forward. Custom tasks are the exception: the rider picks their baseline.
- **Task categories** live in `lib/taskCategories.ts` (keep the list in sync with the SQL check constraint). Older rows have no category; always read it through `taskCategory()`, which falls back to a guess from the name.
- **Confirmations use `ConfirmPopover`**, a small box next to the button, never `window.confirm`.
- **Reads go from the browser to Supabase; writes go through server actions.** Row-level security limits both to the user's own rows, so every new table needs RLS policies.
- **Sign-in cookies are always saved from the server**, because Safari keeps cookies written by script for only 7 days: `proxy.ts` renews the session before pages render, and the browser client hands its own renewals to `app/api/auth/session` (`lib/authCookies.ts`). Keep both when changing how Supabase clients are made.
- **Shared per-model data** (manuals, schedules) is submitted as `pending` and approved by an admin. Admins are listed in `app_admins`, which can only be changed in the Supabase SQL Editor.
- **Theme and colors:** use the design tokens from `app/globals.css` (`bg-page`, `bg-surface`, `bg-raised`, `border-line`, `text-fg`, `text-muted`, `bg-brand`/`text-on-brand`, `text-accent`, `text-danger`, `text-warn`, `text-good`, `text-info`), never raw Tailwind colors like `slate-500`. They switch with the `dark` class on `<html>`, so no `dark:` variants are needed; `.theme-light` keeps a section light (print and share pages). Font: Manrope. Labels and headings are sentence case.
- Pure logic goes in `lib/` with tests next to it.

## Environments

- **Production:** `main` deploys to https://swingarm.app (Vercel project `swingarm`) on the production database.
- **Test:** `develop` deploys to https://test.swingarm.app on swingarm-test. Vercel preview sites sit behind Vercel's login, so only the owner can open them (and Claude can't fetch them).
- **Local:** `.env.local` points at swingarm-test.

Work is committed to `develop`. Merging to `main` is a release, done only when the user asks.

## Database migrations

Two Supabase projects: **swingarm-test** (ref `hizfldkwauwhrgkmaphe`, us-east-1) and production **swingarm-prod** (ref `rybecfzjvkgfblbxcpct`, us-west-2). Migrations in `supabase/migrations/` are applied with the Supabase CLI (`npx supabase`), to test first, then production. `20261014100000_baseline.sql` is the whole schema as of 2026-10-14; the older SQL Editor migrations in `supabase/archive/` are history only.

The CLI is signed in to the user's account and linked to test (`supabase/.temp/project-ref`), and reaches the linked database without a password (it makes a temporary login role), so Claude can run `npx supabase migration list --remote` and `npx supabase db push --remote` against test (without `--remote` the CLI now aims at a local Docker stack, which isn't installed, and fails). Never put a database password in a file or command. For a new migration: write `supabase/migrations/<YYYYMMDDHHMMSS>_name.sql`, push it to test, and check it there. Production only with the user's go-ahead: `npx supabase link --project-ref rybecfzjvkgfblbxcpct`, `db push --remote`, then link back to test. Pushing to `main` deploys to production, so code that needs a migration ships only after the migration is on production.

To compare the two databases, the user dumps each with `pg_dump` (PostgreSQL 17 command-line tools, `C:\Program Files\PostgreSQL\17\bin`): `--schema-only --schema=public --no-owner`, through the project's session pooler URI. `supabase db dump` needs Docker, which isn't installed. Dumps go in `supabase/*-schema.sql` (gitignored).

## Secrets

`.env.local` (gitignored) holds `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (the publishable key, safe in the browser), `ANTHROPIC_API_KEY` and `RESEND_API_KEY` (server-only; never prefix them with `NEXT_PUBLIC_`), and `CRON_SECRET`: the reminder email job's secret, which must equal the database's Vault `reminder_job_secret` (local and Preview: test's; Production: prod's). Web push needs `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (server-only), one pair per database for the same reason: devices subscribe to one public key. The phone app's notifications need `FIREBASE_SERVICE_ACCOUNT` (server-only): the Firebase service account's key file, the whole JSON, the same in every environment. Subscriptions need `REVENUECAT_SECRET_KEY` (server-only; a v2 secret key that reads customers and subscriptions), `REVENUECAT_PROJECT_ID` (`projb078f4a4`, not a secret) and `REVENUECAT_WEBHOOK_AUTH` (server-only; the webhook's `Authorization: Bearer` value set in RevenueCat's dashboard), and `CRON_SECRET`, which `save_subscription` checks. `NEXT_PUBLIC_APPLE_SIGN_IN=on` shows Sign in with Apple (not a secret; Apple's keys live in Supabase). The app never uses the Supabase secret or service-role key; the reminder job gets into riders' data through security definer functions that check the job secret. Don't put secrets in files, commits or notes.

## Claude API

The schedule import uses `claude-opus-5-5` through `client.beta.messages.parse` with a Zod schema, plus `fallbacks: "default"` for refusals. Only the pages the user selects are sent, rendered to JPEG in the browser with pdf.js, because many manuals are encrypted PDFs. Import is admin-only for now, since every call is billed to the app's key.
