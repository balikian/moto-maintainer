# Payments: the plan

Step 2 of paid tiers: riders can subscribe to Pro ($3.99 a month or $29.99 a
year, 14-day free trial) on the web, on Android and on the iPhone. It has to
be live on production by **Feb 23, 2027**, when the "Pro ends" emails go out
for a March 1 start. Written 2026-12-07; approved by the owner 2026-12-10,
with the picks below on every decision.

## How it fits together

- **Web:** Stripe, with Managed Payments (Stripe's Link is the seller and
  handles sales tax, VAT, refunds and disputes).
- **Android and iPhone:** Google Play's and Apple's own purchases. Both
  stores require that for digital subscriptions sold in the app.
- **RevenueCat** sits over all three. It runs the store and Stripe
  purchases, and answers one question: does this rider have Pro? Each
  rider is known to it by their SwingArm user id, so a subscription bought
  on the iPhone also unlocks the web and Android.
- **SwingArm** keeps its own copy of the answer in a new `subscriptions`
  table, so pages, server actions and the daily job read it without calling
  RevenueCat each time. `planFor` gets a new source of Pro, ranked after
  founding riders and before grants.

When a rider buys, cancels or renews, RevenueCat calls a new SwingArm
webhook. The webhook doesn't trust the message: it asks RevenueCat for that
rider's current state and saves that. The app does the same right after a
purchase, so Pro switches on without waiting for the webhook.

## What riders see

- **About Pro** (today "Subscribing opens soon") gets two buttons, monthly
  and yearly, with the trial. On the web they open Stripe's checkout page; in
  the apps, the store's purchase sheet.
- **More → Plan** shows the subscription ("Pro, yearly, renews Mar 1, 2027")
  and a **Manage** button: the store's subscription page in the apps, Link's
  page on the web. The iPhone app also gets **Restore purchases** (Apple
  requires it).
- **Web receipts and card statements come from Link**, not SwingArm: "Sold
  through Link", "LINK.COM* SWINGARM" on the statement. That's how Managed
  Payments works. Riders manage web subscriptions at link.com.
- Founding riders and riders with a grant never see the subscribe buttons.
- **The trial:** the stores give it once per Apple or Google account. On the
  web, SwingArm hides the trial from anyone who has subscribed before.
- **Deleting an account** cancels a web subscription. A store subscription
  can only be cancelled by the rider, so the delete dialog says how.

## What gets built (Claude)

1. **Database:** a `subscriptions` table (rider, store, monthly or yearly,
   renews or ends on, trial), readable only by its rider. It's written only
   through a security definer function that checks a webhook secret, the
   same way the daily job works, so the service-role key is still never
   used. Test database first.
2. **Plan logic:** `planFor` and its tests learn about subscriptions; the
   daily job and the "Pro ends" notices skip riders who subscribed.
3. **Webhook and sync:** `app/api/revenuecat`, and a server action the app
   calls after a purchase.
4. **Web checkout** through RevenueCat's web SDK and Stripe's sandbox, on
   the test site.
5. **App purchases:** RevenueCat's Capacitor plugin, called from the site
   when it runs inside the app. The plugin is native code, so **both apps
   need a store update** (a new Android version and an iPhone build from the
   Mac) before subscribing opens.
6. **Words:** About Pro, More → Plan, help, the home page's pricing, the
   privacy policy (Stripe and Link, RevenueCat, purchase data) and the terms
   (subscriptions, renewal, trial, cancelling, refunds).
7. **Test plan**, like the Free and Pro one: one for a testing agent, a
   short one for you.

## What you do (owner)

1. **Create a RevenueCat account** (free) and a project, "SwingArm". This is
   the first step and unblocks the web build.
2. Connect Stripe to RevenueCat (its Stripe app), sandbox first.
3. When Apple's Paid Apps agreement is active:
   - apply for Apple's Small Business Program;
   - create the subscription group and the two subscriptions, with the
     14-day trial as an introductory offer;
   - make an In-App Purchase key for RevenueCat.
4. Google Play:
   - upload a test build that includes the billing library (Play won't let
     you create subscriptions until one exists);
   - create the two subscriptions and the trial offer;
   - give RevenueCat access through a service account.
5. Sandbox testers: a test Apple account for the iPhone, and your Google
   account as a license tester on Android.
6. Put the keys in Vercel and `.env.local` (Claude will name each one; never
   in chat or files).
7. The store builds: Android from this PC, iPhone on the Mac, then each
   store's review.

## Decided (2026-12-10: the owner took every pick)

1. **When subscribing opens.** My pick: Feb 23, with the "Pro ends"
   emails. The 14-day trial carries past March 1, so the first charges
   come around March 9. Opening earlier would let keen riders subscribe
   while Pro is still free for everyone, which mostly confuses.
2. **Emails when a subscription lapses.** My pick: no "Pro ends on…" email
   for subscribers, since the stores and Link already send renewal and
   cancellation notices. But keep SwingArm's "Pro has ended" email, because
   it explains what changed in their garage.
3. **The web price.** My pick: show "$3.99 a month", with tax added at
   checkout where it applies, the same as the stores do in the US. To
   confirm in the sandbox.
4. **The apps sell only through the stores.** My pick: yes. Apple now
   allows US apps to link to a web checkout, but it adds review risk and
   more to build, for a few cents a month.

## Costs, per payment

- **Stripe on the web:**
  - 2.9% + 30¢;
  - plus 0.7% for subscriptions (Stripe Billing);
  - plus 3.5% for Managed Payments.
- **Apple and Google:** 15% (Apple's needs the Small Business Program).
- **RevenueCat:** free until $2.5k a month in subscriptions, then 1%.

## Risks and checks

- **RevenueCat's Managed Payments support:** one RevenueCat post called it
  invite-only. Check in its dashboard first; if it's not available yet, the
  web falls back to plain Stripe checkout, and we decide again about sales
  tax.
- **Stripe products need a tax code** (SaaS, personal use). Without one,
  checkout quietly falls back to plain Stripe, and the tax is ours.
- **The webhook can't reach the test site**, because test.swingarm.app is
  behind Vercel's login. Either Vercel's bypass for automation, or test
  with the sync after purchase alone.
- **First subscriptions on Apple go through review with an app build.** A
  rejection costs days, so the iPhone build should be in review by about
  mid-January.
- **The Mac and the iPhone are borrowed.** iPhone purchase testing needs
  both, so book them for January.

## Rough timeline

- **December:**
  - RevenueCat set up;
  - database, plan logic, webhook;
  - web checkout working on the test site;
  - the words drafted.
- **Early January:** both stores' subscriptions set up; the app purchases
  built and tested in the sandbox, Android first.
- **Mid-January:** store builds sent for review; test plans run.
- **By Feb 9:** everything on production, with subscribing hidden.
- **Feb 23:** subscribing opens with the "Pro ends" emails.
- **March 1:** Free's limits start.
