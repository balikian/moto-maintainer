import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { todayIsoDate } from '@/lib/dates';
import { fetchModelSpecs } from '@/lib/modelData';
import { loadRiderPlan } from '@/lib/planServer';
import { PRO_PRICE_MONTHLY, PRO_PRICE_YEARLY } from '@/lib/plans';
import { cleanBikeSpecs, cleanSpecValues, resolveSpecs } from '@/lib/specs';
import { getSignedInClient } from '@/lib/supabase/server';
import type { Motorcycle, ServiceLog } from '@/lib/types';
import HistoryReport from '../../components/HistoryReport';
import NoticeCard from '../../components/NoticeCard';
import PrintButton from '../../components/PrintButton';
import ShareButton from '../../components/ShareButton';

export const metadata: Metadata = {
  title: 'Service History · SwingArm',
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Shown when someone opens another rider's printable page, usually a copied address instead of a share link. */
function PrivatePageNotice({ signedIn }: { signedIn: boolean }) {
  return (
    <NoticeCard title="This page is private">
      <p>Only the bike&apos;s owner can open this printable service history.</p>
      <p>
        If someone sent you this address, ask them for a share link instead: in SwingArm, History →{' '}
        <strong className="text-fg">Share</strong>.
      </p>
      {!signedIn && (
        <p>
          Is it your bike?{' '}
          <Link href="/login" className="font-bold text-accent hover:underline">
            Sign in
          </Link>{' '}
          and open it again.
        </p>
      )}
    </NoticeCard>
  );
}

/** The owner's printable service history for one bike. */
export default async function PrintHistoryPage({ params }: { params: Promise<{ bikeId: string }> }) {
  const { bikeId } = await params;
  if (!UUID_PATTERN.test(bikeId)) notFound();

  const { supabase, user } = await getSignedInClient();
  if (!user) return <PrivatePageNotice signedIn={false} />;

  // Row-level security limits these to the signed-in user's own rows.
  const [bikeResult, logsResult, profileResult] = await Promise.all([
    supabase.from('motorcycles').select('*').eq('id', bikeId).maybeSingle(),
    supabase
      .from('service_logs')
      .select('*')
      .eq('motorcycle_id', bikeId)
      .order('performed_at', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase.from('profiles').select('unit_system').eq('id', user.id).maybeSingle(),
  ]);

  if (bikeResult.error || logsResult.error) {
    throw new Error(bikeResult.error?.message ?? logsResult.error?.message);
  }
  if (!bikeResult.data) return <PrivatePageNotice signedIn />;

  const bike = bikeResult.data as Motorcycle;

  // The printable history is part of Pro. If the plan can't be checked, the page still shows.
  const riderPlan = await loadRiderPlan(supabase, user.id);
  if ('data' in riderPlan && !riderPlan.data.plan.pro) {
    return (
      <NoticeCard title="The printable history is part of Pro">
        <p>
          SwingArm Pro prints your service records, or saves them as a PDF, and shares them with a link. It&apos;s{' '}
          {PRO_PRICE_MONTHLY} a month or {PRO_PRICE_YEARLY} a year.
        </p>
        <p>
          Your records are all still in the app, and the spreadsheet download (History → Export) is free.
        </p>
        <p>
          <Link href="/?view=history" className="font-bold text-accent hover:underline">
            Back to your history
          </Link>
        </p>
      </NoticeCard>
    );
  }
  // Without the manual's specs (e.g. they didn't load), the bike's own still show.
  const manualSpecs = await fetchModelSpecs(supabase, bike);
  const specs = resolveSpecs(cleanSpecValues(manualSpecs.data?.specs), cleanBikeSpecs(bike.specs));

  return (
    <div className="theme-light min-h-screen w-full bg-page text-fg print:min-h-0 print:bg-white">
      <div className="mx-auto max-w-3xl p-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/" className="text-sm font-bold text-muted hover:text-fg">
            ← Back to garage
          </Link>
          <div className="flex flex-wrap gap-2">
            <ShareButton bike={bike} />
            <PrintButton />
          </div>
        </div>
        <p className="mt-2 text-xs text-muted">
          Only you can open this page. To show someone else, send them a share link.
        </p>
      </div>
      <div className="pb-10 print:pb-0">
        <HistoryReport
          bike={bike}
          logs={(logsResult.data ?? []) as ServiceLog[]}
          unitSystem={profileResult.data?.unit_system === 'metric' ? 'metric' : 'imperial'}
          generatedOn={todayIsoDate()}
          specs={specs}
        />
      </div>
    </div>
  );
}
