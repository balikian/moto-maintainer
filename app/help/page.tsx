import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { APP_STORE_URL, OPEN_GRAPH, PLAY_STORE_URL, SUPPORT_EMAIL } from '@/lib/site';
import { getSignedInClient } from '@/lib/supabase/server';
import { SITE_WRAP, SiteFooter, SiteHeader } from '../components/SiteChrome';
import { ui } from '../components/ui';

const title = 'How SwingArm works';
const description = 'Add your bike, see what’s due, log service, and share your bike’s history: SwingArm step by step.';

export const metadata: Metadata = { title, description, openGraph: { ...OPEN_GRAPH, title, description } };

// The how-to, public so it can be linked from anywhere (More → How SwingArm
// works, the home page). Keep it in step with the app when features change.

const SECTIONS = [
  { id: 'add-a-bike', title: 'Add your bike' },
  { id: 'what-is-due', title: 'How tasks come due' },
  { id: 'log-service', title: 'Log service' },
  { id: 'your-checklist', title: 'Change your checklist' },
  { id: 'repairs-and-upgrades', title: 'Repairs and upgrades' },
  { id: 'specs', title: 'Your bike’s specs' },
  { id: 'shops', title: 'Your shop' },
  { id: 'booking', title: 'Booking service' },
  { id: 'storage', title: 'Storing your bike' },
  { id: 'manual-and-schedule', title: 'Manual and manufacturer schedule' },
  { id: 'history', title: 'History, spending and sharing' },
  { id: 'settings', title: 'Settings and your account' },
] as const;

type SectionId = (typeof SECTIONS)[number]['id'];

function Section({ id, children }: { id: SectionId; children: ReactNode }) {
  const title = SECTIONS.find((section) => section.id === id)?.title;
  return (
    <section id={id} className="scroll-mt-6 space-y-3 border-t border-line pt-8">
      <h2 className="text-2xl font-extrabold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

function Steps({ children }: { children: ReactNode }) {
  return <ol className="list-decimal space-y-2 pl-6 marker:font-bold marker:text-accent">{children}</ol>;
}

function Bullets({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-2 pl-6 marker:text-muted">{children}</ul>;
}

/** A button or label as it appears in the app. */
function Ui({ children }: { children: ReactNode }) {
  return <strong className="font-bold">{children}</strong>;
}

const STATUSES = [
  { name: 'Soon', color: 'text-warn', meaning: 'the last quarter of the interval' },
  { name: 'Urgent', color: 'text-danger', meaning: 'the last tenth of the interval' },
  { name: 'Overdue', color: 'text-danger', meaning: 'past the interval' },
];

export default async function HelpPage() {
  const { user } = await getSignedInClient();

  return (
    <div className={ui.page}>
      <SiteHeader signedIn={user !== null} />

      <main className={`${SITE_WRAP} max-w-[760px] space-y-8 py-12 text-[16px] leading-relaxed sm:py-16`}>
        <div className="space-y-3">
          <h1 className="text-4xl font-extrabold tracking-tight">How SwingArm works</h1>
          <p className="text-lg text-muted">
            SwingArm keeps a checklist of maintenance jobs for each of your bikes and tells you when each one is due, by
            distance or by time, whichever comes first.
          </p>
          <p className="text-muted">
            On a phone, the navigation bar at the bottom has links to <Ui>Tasks</Ui>, <Ui>History</Ui>,{' '}
            <Ui>Garage</Ui> and <Ui>More</Ui>, with the red <Ui>Log service</Ui> button in the middle. On a computer
            they’re in the navigation bar at the top. Your avatar at the top right opens the <Ui>More</Ui> page.
          </p>
          <p className="text-muted">
            Sign in with Google, with Apple, or with a code emailed to you. Any of them opens the same garage as long as
            the email address is the same. With Apple, choose <Ui>Share My Email</Ui>: <Ui>Hide My Email</Ui> gives
            SwingArm a different address, so you’d start a new, empty garage.
          </p>
          <p className="text-muted">
            SwingArm works in any browser, and there are apps for iPhone on the{' '}
            <a href={APP_STORE_URL} className="font-bold text-accent hover:underline">
              App Store
            </a>{' '}
            and for Android on{' '}
            <a href={PLAY_STORE_URL} className="font-bold text-accent hover:underline">
              Google Play
            </a>
            . Your garage is the same everywhere you sign in.
          </p>
        </div>

        <nav aria-label="On this page" className={`${ui.card} p-4`}>
          <h2 className="mb-2 text-sm font-bold text-muted">On this page</h2>
          <ol className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`} className="font-bold text-accent hover:underline">
                  {section.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <Section id="add-a-bike">
          <Steps>
            <li>
              Open <Ui>Garage</Ui> and tap <Ui>Add bike</Ui>. (With more than one bike, you can also tap the bike’s name
              on Tasks, then <Ui>Add bike</Ui>.)
            </li>
            <li>
              Pick the year, make and model. If yours isn’t listed, choose <Ui>Other / Not Listed</Ui> and type it in.
            </li>
            <li>
              Enter the odometer reading. Not with the bike? Leave it blank and tap <Ui>Add reading</Ui> on Tasks later.
              Until then, tasks count by time only.
            </li>
            <li>
              Bought it used? Add when you bought it and the odometer reading then, so its tasks can count from there.
              It’s optional, and you can add it later with <Ui>Edit bike</Ui> in the bike’s <Ui>⋯</Ui> menu in Garage.
            </li>
            <li>
              Choose the final drive (chain, belt or shaft) and the engine cooling (liquid or air/oil). These pick the
              starter checklist, so a shaft-drive bike doesn’t get chain jobs.
            </li>
            <li>
              Tap <Ui>Add to garage</Ui>.
            </li>
          </Steps>
          <p>
            If we have the manufacturer’s maintenance schedule for your model, the checklist starts from it. Otherwise it
            starts with a sensible set of common jobs, which you can change any time. Then tell SwingArm when each job
            was last done (see <a href="#what-is-due" className="font-bold text-accent hover:underline">how tasks come due</a>).
          </p>
          <p>
            With more than one bike, tap the bike’s name on Tasks (where it says how many bikes you have) to switch
            between them, or pick one in Garage. Garage is also where you add a bike, and edit or remove one from its{' '}
            <Ui>⋯</Ui> menu.
          </p>
        </Section>

        <Section id="what-is-due">
          <p>
            Each task has a distance interval (“every 4,000 miles”), a time interval (“every 12 months”), or both.
            Whichever runs out first decides when it’s due, so a bike that sits all winter still gets its brake fluid
            changed.
          </p>
          <p>
            As a task gets close, it changes status. For an oil change every 4,000 miles or 12 months, Soon starts at
            3,000 miles or 9 months, and Urgent at 3,600 miles or about 11 months:
          </p>
          <ul className="space-y-1.5 pl-1">
            {STATUSES.map((status) => (
              <li key={status.name}>
                <span className={`font-extrabold ${status.color}`}>{status.name}</span>: {status.meaning}
              </li>
            ))}
          </ul>
          <p>
            Tasks that need attention are shown as cards at the top of Tasks, most due first. Everything else is under{' '}
            <Ui>All good</Ui>. Tap any task to see its interval, when it was last done, a line on why it matters, and{' '}
            <Ui>How to do it</Ui>: your bike’s owner’s manual (when we have it), a YouTube search for your exact bike and
            job, and <Ui>Ask ChatGPT</Ui> or <Ui>Ask Claude</Ui>, which open that app with the question already typed in.
            Nothing is sent until you tap one.
          </p>
          <p>
            Manufacturer schedules list lots of quick checks (the radiator fan, the brake lines, the screws and nuts).
            Checks that come due together are one <Ui>Inspection</Ui>: open it to see each check and how to do it, and{' '}
            <Ui>Log all</Ui> to tick them off at once. Real jobs like the oil, chain, brake pads, tires and valves keep
            their own cards. Log service and reminders list the inspection as one line too; in Log service, open it to
            untick any check you didn’t do.
          </p>
          <p>
            <Ui>Each task needs a start point.</Ui> A new bike’s tasks are listed under{' '}
            <Ui>When were these last done?</Ui> at the top of Tasks, and they won’t come due until you choose one of
            these for each task:
          </p>
          <ul className="list-disc space-y-1.5 pl-6">
            <li>
              <Ui>Log a past service</Ui>: the last time you know it was done (an old receipt or a dealer stamp is fine).
              The task counts from that date and odometer reading. Tick every task done at that visit to fill them in
              at once; the next past service starts on the same date.
            </li>
            <li>
              <Ui>Since I bought it</Ui>: if you added when you bought the bike, the task counts from that date and
              odometer reading. Handy for a used bike that was serviced when you got it.
            </li>
            <li>
              <Ui>Start today</Ui>: if you don’t know, the task counts a full interval from today’s odometer reading.
              If you find an old receipt later, log it and the task counts from that instead.
            </li>
            <li>
              <Ui>Never done</Ui>: if it hasn’t been done since the bike was new, the task counts from 0 miles and
              January 1 of the bike’s model year. On a used bike, this can show it as overdue.
            </li>
          </ul>
          <p>
            Open a task to choose for that task, or use the buttons at the top of the group (<Ui>Start all today</Ui>,{' '}
            <Ui>None done yet</Ui> and so on) for all of them at once.
          </p>
          <p>
            <Ui>Keep the odometer up to date.</Ui> Distance-based tasks can only count miles you’ve told SwingArm
            about. On Tasks, tap <Ui>Update</Ui> next to the odometer and enter the new reading.
          </p>
        </Section>

        <Section id="log-service">
          <Steps>
            <li>
              Tap <Ui>Log service</Ui> in the bar, or open a task and tap its <Ui>Log service</Ui> button.
            </li>
            <li>
              Tick everything done at that visit. Tasks that need attention are listed first, and related jobs coming up
              too (like the air filter with the oil change) say <Ui>Do it with this</Ui>. <Ui>Show all tasks</Ui> lists
              the rest. Your <Ui>repairs and upgrades</Ui> are on the list too. Tick{' '}
              <Ui>Something else (one-off job)</Ui> for work that isn’t on either, like a new tire or fork seals.
            </li>
            <li>
              Enter the date and, if you have it, the odometer reading when it was done. Without a reading, the tasks’
              miles count from your current odometer.
            </li>
            <li>
              <Ui>Where</Ui>, cost and notes (oil type, parts) are optional. Where is <Ui>Home</Ui> or the shop’s name;
              the bike’s shop and places you’ve used before show up as choices. The cost is for the whole visit.
            </li>
            <li>
              Tap <Ui>Save service</Ui>.
            </li>
          </Steps>
          <p>
            Each ticked task’s countdown starts again from that date and reading. History shows the visit as one entry,
            listing everything done. Services on the same day, at the same odometer and place, are one visit, even if
            you logged them separately.
          </p>
        </Section>

        <Section id="your-checklist">
          <p>Tap a task to open it. Its buttons:</p>
          <Bullets>
            <li>
              <Ui>Edit interval</Ui> (pencil): change the distance, the months, or the category. Set either one to 0 if
              it doesn’t apply.
            </li>
            <li>
              <Ui>Reset to default interval</Ui> (circular arrow): go back to the manufacturer’s interval, or the
              starter one.
            </li>
            <li>
              <Ui>Delete task</Ui> (trash can): take it off the checklist. Service you already logged for it stays in
              your history.
            </li>
          </Bullets>
          <p>
            To track something else, tap <Ui>Add task</Ui> at the top of Tasks (or <Ui>Add a custom task</Ui> at the
            bottom). Give it a name, an interval,
            and when it was last done, so it counts from the right place.
          </p>
        </Section>

        <Section id="repairs-and-upgrades">
          <p>
            Some jobs only happen once: a cracked mirror to replace, or crash bars you’re thinking of fitting. Keep them
            under <Ui>Repairs &amp; upgrades</Ui>, below your tasks. Tap <Ui>Add</Ui> and pick:
          </p>
          <Bullets>
            <li>
              <Ui>Repair</Ui>: something to fix. Repairs are listed first.
            </li>
            <li>
              <Ui>Upgrade</Ui>: a mod or accessory you want. Add an estimated cost and links to the products you’re
              comparing (give each link a label, like the brand and price). The list adds up the estimates.
            </li>
          </Bullets>
          <p>
            When it’s done, tap <Ui>Log it</Ui>, or tick it in Log service along with anything else done at that
            visit. It moves to <Ui>Done</Ui> and goes in your history, marked Repair or Upgrade, with the date, odometer,
            where it was done and what it cost. Upgrades get their own line in the spending summary.
          </p>
          <p>
            Tap the pencil to change one or remove it. Deleting its service record from History puts it back on the
            list.
          </p>
        </Section>

        <Section id="specs">
          <p>
            Oil grade and amount, tire pressures, torques: the numbers you look up again and again. Tap <Ui>Specs</Ui> under
            the odometer on Tasks, or a bike’s specs (or <Ui>Specs</Ui> in its <Ui>⋯</Ui> menu) in Garage, to see them. When we’ve read your model’s owner’s manual, its values are filled in
            and marked with the manual’s page, like <Ui>Manual p. 142</Ui>.
          </p>
          <p>
            Tap <Ui>Edit</Ui> to fill in the rest or use your own, like a different tire size. Yours show instead of the
            manual’s; leave a field empty to keep the manual’s value. Torques show in both N·m and lb-ft.
          </p>
          <p>
            Tap the star next to a spec, or one of your own rows, to show it on the bike’s card in Garage and at the top of
            Tasks. Fuel grade, oil grade and tire pressures are starred to start with; tap a star again to remove it.
          </p>
          <p>
            Open a task to see the specs that go with it, like the oil and drain plug torque on an oil change.{' '}
            <Ui>Log service</Ui> shows them for everything you tick.
          </p>
        </Section>

        <Section id="shops">
          <p>
            Keep the shop or mechanic you take your bike to, so their number and address are a tap away. In Garage, tap{' '}
            <Ui>Add a shop</Ui> under your bikes: only the name is needed, and phone, email, address, website and notes
            are up to you.
          </p>
          <p>
            Copying from Google? On a phone, Google shows the details as buttons. For the website, press and hold it
            and copy the link: SwingArm finds the real website in Google’s. For the address, copy the address, or paste
            a Google Maps link, which is kept so <Ui>Directions</Ui> opens that exact place. For the phone, press and
            hold the shop’s text (message) button and copy the link: SwingArm reads the number out of it. No text
            button? Tap <Ui>Call</Ui>, and copy the number from your phone’s dialer. (Google’s phone number itself
            copies as a link to the search page, without the number.)
          </p>
          <p>
            Then pick it for each bike in <Ui>Edit bike</Ui> (the bike’s <Ui>⋯</Ui> menu in Garage), or choose{' '}
            <Ui>Add a shop…</Ui> right there. The bike’s card shows the shop with <Ui>Call</Ui> and{' '}
            <Ui>Directions</Ui>, and <Ui>Log service</Ui> offers it under Where.
          </p>
          <p>
            Edit or remove a shop from its card in Garage. Removing one leaves its bikes without a shop; your service
            history keeps the name it was logged with.
          </p>
        </Section>

        <Section id="booking">
          <p>
            Tap <Ui>Schedule service</Ui> on Tasks. Tick everything you want done (what&apos;s coming due is ticked for you) and
            pick where. If the shop has a phone or email, there&apos;s a message ready to send, with your bike, its
            odometer and the work: tap <Ui>Text</Ui> or <Ui>Email</Ui>, or <Ui>Copy</Ui> it.
          </p>
          <p>
            Once you have a day, pick it (and the time, if there is one) and tap <Ui>Save booking</Ui>. It shows at the
            top of Tasks, and each task in it says <Ui>Booked</Ui>. Tap <Ui>Add to calendar</Ui> for Google Calendar or
            a calendar file for any other calendar app, with a reminder the day before.
          </p>
          <p>
            On the day, tap <Ui>Log it</Ui>: Log service opens with the booked tasks ticked and the shop filled in, and
            saving it clears the booking. Tap the pencil to change a booking, or <Ui>Cancel</Ui> to remove it.
          </p>
        </Section>

        <Section id="storage">
          <p>
            Putting a bike away for the season? In Garage, tap <Ui>⋯</Ui> on its card, then <Ui>Put in storage</Ui>. A
            checklist walks you through it: the battery, fuel stabilizer, oil, a wash, tire pressure, plugging the
            exhaust, and asking your insurer about cheaper storage coverage. Tick items as you go; they&apos;re saved, so
            you can come back to the list over a few days.
          </p>
          <p>
            Say what battery it has: a lithium battery needs a lithium-safe charger, and shouldn&apos;t sit on a regular
            trickle charger, so the advice changes.
          </p>
          <Bullets>
            <li>
              While it&apos;s stored, Tasks says so, and reminders ask about the battery every four weeks. Odometer
              check-ins pause, since it isn&apos;t being ridden.
            </li>
            <li>
              Ready to ride? Tap <Ui>Back on the road</Ui> on Tasks (or in the card&apos;s <Ui>⋯</Ui> menu). Its
              checklist starts with restoring full insurance, and it shows the tasks that came due while the bike sat.
            </li>
          </Bullets>
        </Section>

        <Section id="manual-and-schedule">
          <p>
            Tap <Ui>Manual</Ui> in your bike’s card at the top of Tasks to open its owner’s manual and see whether we have
            its manufacturer schedule.
          </p>
          <Bullets>
            <li>
              <Ui>No manual yet?</Ui> Use the links there to find it on the maker’s site, then paste the link and tap{' '}
              <Ui>Save link</Ui>. You can use it right away; we review links before sharing them with other riders.
            </li>
            <li>
              <Ui>Schedule available?</Ui> Tasks shows a banner with <Ui>Review &amp; apply</Ui>. Applying it gives
              matching tasks the manufacturer’s intervals and adds the ones you’re missing. Starter tasks it replaces are
              removed, unless you’ve logged service for them. Tasks you added yourself are kept.
            </li>
          </Bullets>
          <p>Schedules are added model by model, from the manuals riders send in.</p>
        </Section>

        <Section id="history">
          <p>
            <Ui>History</Ui> lists every service you’ve logged for the bike, newest first, with a spending summary by
            category.
          </p>
          <p>
            <Ui>Share</Ui> on History, then <Ui>Create share link</Ui>, gives you a read-only page anyone with the link
            can open, handy when you sell the bike or hand it to a shop. It shows dates, odometer readings, where it
            was done, costs and notes, and the bike’s specs, never your email. <Ui>Turn off link</Ui> stops it working.
          </p>
          <p>
            <Ui>Export</Ui> on History gives you:
          </p>
          <Bullets>
            <li>
              <Ui>Download spreadsheet (CSV)</Ui>, for Excel, Numbers or Google Sheets
            </li>
            <li>
              <Ui>Print / Save as PDF</Ui>, a clean printable history. Only you can open that page, so to show
              someone else, send a share link instead of its address.
            </li>
          </Bullets>
        </Section>

        <Section id="settings">
          <p>
            <Ui>More</Ui> has your settings:
          </p>
          <Bullets>
            <li>
              <Ui>Distance</Ui>: miles or kilometers. Everything converts, history included.
            </li>
            <li>
              <Ui>Theme</Ui>: Auto follows your device’s light or dark mode, or pick Light or Dark.
            </li>
            <li>
              <Ui>Reminder emails</Ui>: tasks coming due (and a battery check every four weeks for a bike in storage),
              an odometer check-in when a bike’s reading hasn’t changed in 30 days, and a monthly summary. Turn each on
              or off.
            </li>
            <li>
              <Ui>Push notifications</Ui>: the same task and odometer reminders as notifications on your phone or
              computer. Turn them on for each device under <Ui>On this device</Ui>, and use <Ui>Test</Ui> to check one
              arrives. On an iPhone or iPad, add SwingArm to your Home Screen first and turn them on from the Home Screen
              app. In the SwingArm app for Android, turning them on asks the phone&apos;s permission. Tapping a reminder
              (or the button in a reminder email) opens the bike it&apos;s about, with the odometer ready to update if
              that&apos;s what it asks for; one about several bikes opens <Ui>Garage</Ui>. Signing out turns them off on that device, so the next person to sign in there doesn&apos;t get
              your reminders; they come back on when you sign in there again.
            </li>
            <li>
              <Ui>Add to Home Screen</Ui>: SwingArm then opens full screen from its own icon, like an app. On an iPhone or
              iPad, open Safari’s Share menu and tap <Ui>Add to Home Screen</Ui>; in Chrome or Edge, use{' '}
              <Ui>Install SwingArm</Ui> on More. If you sign in there with your email, type in the code from the email:
              the link opens in Safari, which doesn’t share the Home Screen app’s sign-in.
            </li>
            <li>
              <Ui>Download my data</Ui>: every bike, with its specs, tasks and service records, in one file, to keep as
              a backup.
            </li>
            <li>
              <Ui>Import a backup</Ui>: adds bikes from that file, with their tasks and history, e.g. to restore them or
              move them to another account. Pick which bikes first; bikes already in your garage start unticked, and
              nothing you have is changed.
            </li>
            <li>
              <Ui>Delete account</Ui>: erases your bikes, tasks and history for good. The dialog lets you download a copy
              of your data first.
            </li>
          </Bullets>
        </Section>

        <section className="space-y-2 border-t border-line pt-8">
          <h2 className="text-2xl font-extrabold tracking-tight">Still stuck?</h2>
          <p>
            Write to{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="font-bold text-accent hover:underline">
              {SUPPORT_EMAIL}
            </a>
            . Ideas and bug reports are welcome too.
          </p>
          <p>
            <Link href="/" className="font-bold text-accent hover:underline">
              {user ? 'Back to your garage' : 'SwingArm home'}
            </Link>
          </p>
        </section>
      </main>

      <SiteFooter signedIn={user !== null} />
    </div>
  );
}
