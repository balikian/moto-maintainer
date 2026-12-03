'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  addBikeAction,
  deleteBikeAction,
  updateBikeAction,
  updateBikeSpecsAction,
  updateOdometerAction,
  updateStorageAction,
  type StorageChange,
} from '@/lib/actions/bikes';
import { deleteBookingAction, saveBookingAction } from '@/lib/actions/bookings';
import { createJobAction, deleteJobAction, updateJobAction } from '@/lib/actions/jobs';
import { chooseFreeBikeAction, syncPlanAction } from '@/lib/actions/plan';
import { feedbackNoteAction } from '@/lib/actions/profile';
import { createShopAction, deleteShopAction, updateShopAction } from '@/lib/actions/shops';
import {
  createMaintenanceTaskAction,
  deleteServiceLogAction,
  deleteTaskAction,
  logServiceAction,
  setTaskStartAction,
  updateTaskIntervalsAction,
} from '@/lib/actions/tasks';
import type { CustomModel } from '@/lib/bikeCatalog';
import { bookedDates, type BookingInput } from '@/lib/bookings';
import { todayIsoDate } from '@/lib/dates';
import { feedbackNoteState, shouldShowFeedbackNote } from '@/lib/feedbackNote';
import { splitJobs, type JobInput } from '@/lib/jobs';
import { countTasksByStatus, findDefaultTask, hasStartPoint, scheduleOverlapsTasks, type TaskStart } from '@/lib/maintenance';
import { fetchManuals, fetchModelSchedule, fetchModelSpecs, isHttpUrl } from '@/lib/modelData';
import { canAddBike, canAddCustomTask, canChangeFreeBike, isBikeWritable, needsFreeBikeConfirm, planChangesFor } from '@/lib/plans';
import { trackEvent } from '@/lib/analytics';
import { shopSuggestions } from '@/lib/serviceVisits';
import type { ShopInput } from '@/lib/shops';
import { cleanBikeSpecs, cleanSpecValues, favoriteSpecRows, resolveSpecs, type BikeSpecs, type SpecValues } from '@/lib/specs';
import { guessBatteryType } from '@/lib/storage';
import { createClient } from '@/lib/supabase/client';
import type { BikeJob, BikeManual, MaintenanceTask, ModelSchedule, ModelSpecs, Motorcycle, ServiceBooking, ServiceLog, Shop } from '@/lib/types';
import BikeFormModal, { type BikeFormValues } from './components/BikeFormModal';
import BikeJobs from './components/BikeJobs';
import AddCustomTaskModal, { type NewTaskValues } from './components/AddCustomTaskModal';
import AppNav from './components/AppNav';
import BikeManualPanel from './components/BikeManualPanel';
import BikeList from './components/BikeList';
import BikePanel from './components/BikePanel';
import BikeSpecsModal from './components/BikeSpecsModal';
import BookedService from './components/BookedService';
import DesktopHeader from './components/DesktopHeader';
import ErrorList from './components/ErrorList';
import FeedbackNote from './components/FeedbackNote';
import GarageView from './components/GarageView';
import GettingStarted from './components/GettingStarted';
import JobFormModal from './components/JobFormModal';
import LoadingScreen from './components/LoadingScreen';
import LoginCard from './components/LoginCard';
import LogServiceModal, { type LogServiceValues } from './components/LogServiceModal';
import MaintenanceChecklist from './components/MaintenanceChecklist';
import MoreView from './components/MoreView';
import { FreeBikeCard, ReadOnlyBikeCard } from './components/PlanCards';
import ProDialog, { type ProReason } from './components/ProDialog';
import ScheduleServiceModal from './components/ScheduleServiceModal';
import ServiceHistoryView from './components/ServiceHistoryView';
import ShareHistoryModal from './components/ShareHistoryModal';
import ShopFormModal from './components/ShopFormModal';
import StorageCard from './components/StorageCard';
import StorageModal from './components/StorageModal';
import TopBar from './components/TopBar';
import { ui } from './components/ui';
import { useAuthUser } from './hooks/useAuthUser';
import { usePlan } from './hooks/usePlan';
import { usePreferences } from './hooks/usePreferences';
import { restorePushAfterSignIn } from './hooks/usePush';
import { useSupabaseQuery } from './hooks/useSupabaseQuery';
import { useView, viewHref, type View } from './hooks/useView';

// Reads go straight from the browser to Supabase; writes go through the server
// actions in lib/actions. Row-level security keeps both scoped to the user.

const NO_CUSTOM_MODELS: CustomModel[] = [];

/** How wide each screen gets on desktop: Tasks has two columns; lists and settings read better narrower. */
const DESKTOP_WIDTH: Record<View, string> = {
  tasks: 'lg:max-w-[1180px]',
  history: 'lg:max-w-3xl',
  garage: 'lg:max-w-4xl',
  more: 'lg:max-w-2xl',
};

type OpenDialog =
  | { type: 'addBike' }
  | { type: 'editBike'; bike: Motorcycle }
  // By id, so saved specs show as soon as the bikes reload.
  | { type: 'specs'; bikeId: string }
  // Any bike's, from Garage or Tasks.
  | { type: 'storage'; bikeId: string; mode: 'store' | 'return' }
  | { type: 'addTask' }
  // From a booking: its tasks, day and shop fill in, and logging it removes the booking. From a repair or upgrade: it's ticked.
  // From an inspection: its checks are ticked.
  | { type: 'logService'; task: MaintenanceTask | null; past?: boolean; booking?: ServiceBooking; job?: BikeJob; taskIds?: string[] }
  | { type: 'addJob' }
  | { type: 'editJob'; job: BikeJob }
  | { type: 'schedule'; booking?: ServiceBooking; task?: MaintenanceTask }
  | { type: 'share' }
  | { type: 'manual' }
  | { type: 'addShop' }
  | { type: 'editShop'; shop: Shop }
  // About Pro, where a Free rider reached for a Pro feature.
  | { type: 'pro'; reason: ProReason }
  | null;

export default function GarageApp() {
  const [supabase] = useState(createClient);
  const [view, setView] = useView();
  const user = useAuthUser(supabase);
  const userId = user?.id ?? null;

  const [errors, setErrors] = useState<string[]>([]);
  const reportError = (message: string) => setErrors((previous) => [...previous, message]);

  const { preferences, updatePreferences, loading: preferencesLoading, profile, reloadProfile } = usePreferences(supabase, userId, reportError);
  // Closed this visit; the account remembers it too (saveFeedbackNote).
  const [feedbackNoteHidden, setFeedbackNoteHidden] = useState(false);
  const saveFeedbackNote = async (outcome: 'done' | 'closed') => {
    const result = await feedbackNoteAction(outcome);
    if (result.error) reportError(result.error);
  };
  const { unitSystem, theme } = preferences;

  // The bike you last picked, saved to your profile so it follows you across devices and sign-ins.
  // An id that isn't one of your bikes (e.g. just removed) falls back to the first.
  const selectedBikeId = preferences.activeBikeId;
  const setSelectedBikeId = (bikeId: string | null) => {
    setOdometerLinkBikeId(null);
    void updatePreferences({ activeBikeId: bikeId });
  };

  // Log service on the bottom bar of the pages outside the dashboard (Help, About…) links to /?log=service.
  const searchParams = useSearchParams();
  const logRequested = searchParams.get('log') === 'service';
  const [dialog, setDialog] = useState<OpenDialog>(() => (logRequested ? { type: 'logService', task: null } : null));
  // A reminder about one bike links to it (/?bike=…, see bikePath in lib/reminders.ts), with its odometer box
  // open if it's an odometer check-in. Kept until the reading is saved or cancelled, or another bike is picked.
  const [linkedBikeId] = useState(() => searchParams.get('bike'));
  const [odometerLinkBikeId, setOdometerLinkBikeId] = useState(() =>
    searchParams.get('odometer') === 'update' ? searchParams.get('bike') : null
  );
  const linkParams = logRequested || searchParams.has('bike');
  useEffect(() => {
    // Opened once: a reload or Back shouldn't open it again.
    if (linkParams) window.history.replaceState(null, '', viewHref(view));
  }, [linkParams, view]);

  const bikesQuery = useSupabaseQuery<Motorcycle[]>(userId, () =>
    supabase.from('motorcycles').select('*').order('created_at', { ascending: true })
  );
  const bikes = bikesQuery.data ?? [];
  const activeBike = bikes.find((bike) => bike.id === selectedBikeId) ?? bikes[0] ?? null;
  const activeBikeId = activeBike?.id ?? null;
  const specsBike = dialog?.type === 'specs' ? (bikes.find((bike) => bike.id === dialog.bikeId) ?? null) : null;
  const storageBike = dialog?.type === 'storage' ? (bikes.find((bike) => bike.id === dialog.bikeId) ?? null) : null;

  // Switches to the linked bike once the bikes load. One that isn't yours (signed in to another account) is skipped.
  const linkedBikeHandled = useRef(false);
  useEffect(() => {
    if (!linkedBikeId || !bikesQuery.data || linkedBikeHandled.current) return;
    linkedBikeHandled.current = true;
    if (bikesQuery.data.some((bike) => bike.id === linkedBikeId)) void updatePreferences({ activeBikeId: linkedBikeId });
  }, [linkedBikeId, bikesQuery.data, updatePreferences]);

  const tasksQuery = useSupabaseQuery<MaintenanceTask[]>(activeBikeId, (bikeId) =>
    supabase.from('maintenance_tasks').select('*').eq('motorcycle_id', bikeId).order('interval_mileage', { ascending: true })
  );
  // Paused tasks (a manufacturer's, on the Free plan) aren't shown anywhere; they come back with Pro.
  const tasks = (tasksQuery.data ?? []).filter((task) => !task.paused_at);

  const logsQuery = useSupabaseQuery<ServiceLog[]>(activeBikeId, (bikeId) =>
    supabase
      .from('service_logs')
      .select('*')
      .eq('motorcycle_id', bikeId)
      .order('performed_at', { ascending: false })
      .order('created_at', { ascending: false })
  );
  const loggedTaskIds = new Set((logsQuery.data ?? []).flatMap((log) => (log.task_id ? [log.task_id] : [])));

  // Places used on any bike, newest first, offered as choices when logging service.
  const placesQuery = useSupabaseQuery<Pick<ServiceLog, 'shop'>[]>(userId, () =>
    supabase
      .from('service_logs')
      .select('shop')
      .not('shop', 'is', null)
      .order('performed_at', { ascending: false })
      .limit(100)
  );
  // The rider's shops and mechanics; each bike can have one (Garage).
  const shopsQuery = useSupabaseQuery<Shop[]>(userId, () => supabase.from('shops').select('*').order('name'));
  const shops = shopsQuery.data ?? [];
  const activeShop = shops.find((shop) => shop.id === activeBike?.shop_id) ?? null;

  // The bike's booked service, soonest first.
  const bookingsQuery = useSupabaseQuery<ServiceBooking[]>(activeBikeId, (bikeId) =>
    supabase
      .from('service_bookings')
      .select('*')
      .eq('motorcycle_id', bikeId)
      .order('booked_on', { ascending: true })
      .order('booked_time', { ascending: true, nullsFirst: true })
  );
  const bookings = bookingsQuery.data ?? [];

  // The bike's repairs and upgrades; the service records say which are done.
  const jobsQuery = useSupabaseQuery<BikeJob[]>(activeBikeId, (bikeId) =>
    supabase.from('bike_jobs').select('*').eq('motorcycle_id', bikeId).order('created_at', { ascending: true })
  );
  const jobs = splitJobs(jobsQuery.data ?? [], logsQuery.data ?? []);

  // The date of the last past service entered, so the next one starts there (most were done together).
  const [lastPastDate, setLastPastDate] = useState<string | undefined>(undefined);

  // Every bike's tasks, for the "2 overdue · 1 soon" lines in Garage and the desktop bike list.
  const allTasksQuery = useSupabaseQuery<MaintenanceTask[]>(userId, () =>
    supabase.from('maintenance_tasks').select('*')
  );
  const allTasks = allTasksQuery.data?.filter((task) => !task.paused_at) ?? null;
  const reloadTasks = () => {
    tasksQuery.reload();
    allTasksQuery.reload();
  };

  // A rider who had push on here when they signed out gets it back on signing in.
  useEffect(() => {
    if (userId) void restorePushAfterSignIn(userId);
  }, [userId]);

  // Admins see a link to the review page. The page itself re-checks on the server.
  const adminQuery = useSupabaseQuery<boolean>(userId, () => supabase.rpc('is_app_admin'));
  const isAdmin = adminQuery.data === true;

  // Admins: rider submissions waiting on the review page (manual links, makes and models), as a badge on the
  // avatar and in More. Refreshes when the dashboard loads again, e.g. coming back from the review page.
  const reviewCountQuery = useSupabaseQuery<number>(isAdmin ? userId : null, async () => {
    const [manuals, models] = await Promise.all([
      supabase.from('bike_manuals').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('custom_models').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    ]);
    const error = manuals.error ?? models.error;
    return { data: error ? null : (manuals.count ?? 0) + (models.count ?? 0), error };
  });
  const reviewCount = reviewCountQuery.data ?? 0;

  // Founding riders (invited at launch; free for good) get a sprocket on their avatar.
  // Filtered by user: admins can read every rider's row.
  const foundingQuery = useSupabaseQuery<boolean>(userId, async (uid) => {
    const { data, error } = await supabase.from('founding_riders').select('user_id').eq('user_id', uid).maybeSingle();
    return { data: data !== null, error };
  });
  const founding = foundingQuery.data === true;

  // The rider's plan (lib/plans.ts). On Free, other bikes than the one it keeps are read-only.
  const { plan, choice: freeBikeChoice, freeBikeId, loading: planLoading } = usePlan(supabase, userId, {
    founding,
    foundingLoading: foundingQuery.loading,
    profile,
    bikes,
    activeBikeId: preferences.activeBikeId,
  });
  const pro = plan.pro;
  const activeWritable = !activeBike || isBikeWritable(plan, freeBikeId, activeBike.id);
  const readOnlyBikeIds = new Set(pro ? [] : bikes.filter((bike) => bike.id !== freeBikeId).map((bike) => bike.id));
  const openPro = (reason: ProReason) => {
    trackEvent('About Pro opened', { reason });
    setDialog({ type: 'pro', reason });
  };

  // When the garage doesn't match the plan (Pro just ended, or came back), the server makes the switch: on
  // Free, SwingArm's pick of bike is saved and its manufacturer tasks give way to the starter tasks; on Pro
  // they come back. Each mismatch is sent once; the daily job does the same for riders who don't open the app.
  const planChanges =
    !planLoading && bikesQuery.data && allTasksQuery.data && !preferencesLoading
      ? planChangesFor({ plan, choice: freeBikeChoice, activeBikeId: preferences.activeBikeId, bikes, tasks: allTasksQuery.data })
      : null;
  const planChangesKey = planChanges ? JSON.stringify(planChanges) : null;
  const syncedPlanKey = useRef<string | null>(null);
  const afterPlanSync = useEffectEvent((result: Awaited<ReturnType<typeof syncPlanAction>>) => {
    if (result.error) reportError(result.error);
    if (!result.data?.changed) return;
    reloadProfile();
    tasksQuery.reload();
    allTasksQuery.reload();
    logsQuery.reload();
  });
  useEffect(() => {
    if (!planChangesKey || syncedPlanKey.current === planChangesKey) return;
    syncedPlanKey.current = planChangesKey;
    void syncPlanAction().then(afterPlanSync);
  }, [planChangesKey]);

  // Makes/models riders added; approved ones (and your own) join the bike form's lists.
  const customModelsQuery = useSupabaseQuery<CustomModel[]>(userId, () =>
    supabase.from('custom_models').select('make,model').neq('status', 'rejected')
  );
  const customModels = customModelsQuery.data ?? NO_CUSTOM_MODELS;

  // The bike's manufacturer schedule, to point out one that hasn't been applied yet.
  const scheduleKey = activeBike ? `${activeBike.id}|${activeBike.year}|${activeBike.make}|${activeBike.model}` : null;
  const scheduleQuery = useSupabaseQuery<ModelSchedule | null>(scheduleKey, () => fetchModelSchedule(supabase, activeBike!));
  const unappliedSchedule =
    scheduleQuery.data && !tasksQuery.loading && !scheduleOverlapsTasks(scheduleQuery.data, tasks) ? scheduleQuery.data : null;

  // The bike's owner's manual, for the how-to links on each task.
  const manualsQuery = useSupabaseQuery<BikeManual[]>(scheduleKey, () => fetchManuals(supabase, activeBike!));
  const manualUrl = manualsQuery.data?.map((manual) => manual.url).find(isHttpUrl) ?? null;

  // The bike's specs (its own over the manual's), shown on the tasks they go with.
  const specsQuery = useSupabaseQuery<ModelSpecs | null>(scheduleKey, () => fetchModelSpecs(supabase, activeBike!));
  // Specs are part of Pro: on Free none show, and Specs opens About Pro.
  const activeSpecs = activeBike && pro
    ? resolveSpecs(specsQuery.data ? cleanSpecValues(specsQuery.data.specs) : null, cleanBikeSpecs(activeBike.specs))
    : [];
  const activeFavoriteSpecs = activeBike && pro ? favoriteSpecRows(activeSpecs, cleanBikeSpecs(activeBike.specs), unitSystem) : [];
  const openSpecs = (bikeId: string) => (pro ? setDialog({ type: 'specs', bikeId }) : openPro('specs'));

  // Every bike's manual specs, for the starred specs on Garage's cards; loaded only on Garage.
  const garageSpecsKey =
    view === 'garage' && bikes.length > 0 ? bikes.map((bike) => `${bike.id}|${bike.year}|${bike.make}|${bike.model}`).join(',') : null;
  const garageSpecsQuery = useSupabaseQuery<Record<string, SpecValues | null>>(garageSpecsKey, async () => {
    // A bike whose lookup fails just shows its own values.
    const results = await Promise.all(bikes.map((bike) => fetchModelSpecs(supabase, bike)));
    const manual = bikes.map((bike, index) => [bike.id, results[index].data ? cleanSpecValues(results[index].data.specs) : null]);
    return { data: Object.fromEntries(manual), error: null };
  });
  const garageFavoriteSpecs = Object.fromEntries(
    bikes.map((bike) => {
      const own = cleanBikeSpecs(bike.specs);
      return [bike.id, pro ? favoriteSpecRows(resolveSpecs(garageSpecsQuery.data?.[bike.id], own), own, unitSystem) : []];
    })
  );

  const loadErrors = [bikesQuery.error, tasksQuery.error, logsQuery.error, allTasksQuery.error, shopsQuery.error, bookingsQuery.error, jobsQuery.error]
    .filter((message): message is string => Boolean(message))
    .map((message) => `Couldn't load your garage: ${message}`);

  // --- Plan ----------------------------------------------------------------

  /** Add a bike, or About Pro once Free's one bike is taken. */
  const addBike = () => (canAddBike(plan, bikes.length) ? setDialog({ type: 'addBike' }) : openPro('bikes'));

  /** Saves the bike Free keeps; on Free its checklist switches to the starter tasks right away. */
  const handleChooseFreeBike = async (bikeId: string) => {
    const result = await chooseFreeBikeAction(bikeId);
    if (result.error) return result.error;
    trackEvent('Free bike picked');
    reloadProfile();
    reloadTasks();
    logsQuery.reload();
    return null;
  };

  // --- Bikes ---------------------------------------------------------------

  const handleAddBike = async (values: BikeFormValues) => {
    const result = await addBikeAction(values);
    if (!result.data) return result.error ?? 'Unable to add this motorcycle right now.';

    trackEvent('Bike added', { make: values.make, model: values.model });
    // The bike was saved even if seeding its default tasks failed.
    if (result.error) reportError(result.error);
    setSelectedBikeId(result.data.id);
    setDialog(null);
    bikesQuery.reload();
    allTasksQuery.reload();
    // A make or model the rider typed in joins the form's lists right away.
    customModelsQuery.reload();
    return null;
  };

  const handleEditBike = async (bike: Motorcycle, values: BikeFormValues) => {
    const result = await updateBikeAction(bike.id, {
      year: values.year,
      make: values.make,
      model: values.model,
      purchase: values.purchase,
      shopId: values.shopId,
    });
    if (result.error) return result.error;
    setDialog(null);
    bikesQuery.reload();
    customModelsQuery.reload();
    return null;
  };

  // --- Shops ---------------------------------------------------------------

  /** From Add a shop in Garage, or the bike form's picker (which then picks it). */
  const handleAddShop = async (input: ShopInput): Promise<Shop | string> => {
    const result = await createShopAction(input);
    if (!result.data) return result.error ?? 'Unable to save this shop right now.';
    trackEvent('Shop added');
    shopsQuery.reload();
    return result.data;
  };

  const handleEditShop = async (shop: Shop, input: ShopInput) => {
    const result = await updateShopAction(shop.id, input);
    if (result.error) return result.error;
    setDialog(null);
    shopsQuery.reload();
    return null;
  };

  const handleRemoveShop = async (shop: Shop) => {
    const result = await deleteShopAction(shop.id);
    if (result.error) {
      reportError(`Unable to remove ${shop.name}: ${result.error}`);
      return;
    }
    shopsQuery.reload();
    // Its bikes now have no shop.
    bikesQuery.reload();
  };

  const handleSaveSpecs = async (bike: Motorcycle, specs: BikeSpecs) => {
    const result = await updateBikeSpecsAction(bike.id, specs);
    if (result.error) return result.error;
    bikesQuery.reload();
    return null;
  };

  // --- Storage -------------------------------------------------------------

  const handleStorage = async (bike: Motorcycle, change: StorageChange) => {
    const result = await updateStorageAction(bike.id, change);
    if (result.error) return result.error;
    if ('storedOn' in change) {
      if (change.storedOn && !bike.stored_on) trackEvent('Bike stored');
      if (change.storedOn === null) trackEvent('Bike back on the road');
      setDialog(null);
    }
    bikesQuery.reload();
    return null;
  };

  /** Put in storage from Garage's menu, or back on the road when it's already stored. */
  const openStorage = (bike: Motorcycle) => setDialog({ type: 'storage', bikeId: bike.id, mode: bike.stored_on ? 'return' : 'store' });

  /** The bike's battery spec (its own, else the manual's), for a first guess at its battery type. */
  const batterySpecFor = (bike: Motorcycle) => {
    const manual = bike.id === activeBikeId ? (specsQuery.data ? cleanSpecValues(specsQuery.data.specs) : null) : garageSpecsQuery.data?.[bike.id];
    const battery = resolveSpecs(manual, cleanBikeSpecs(bike.specs)).find((spec) => spec.key === 'battery')?.value;
    return battery && 'text' in battery ? battery.text : null;
  };

  const handleRemoveBike = async (bike: Motorcycle) => {
    const name = `${bike.year} ${bike.make} ${bike.model}`;
    const result = await deleteBikeAction(bike.id);
    if (result.error) {
      reportError(`Unable to remove ${name}: ${result.error}`);
      return;
    }
    if (selectedBikeId === bike.id) setSelectedBikeId(null);
    allTasksQuery.reload();
    bikesQuery.reload();
  };

  // Import a backup (More) added bikes: show them in Garage, with the first one active.
  const handleImported = (bikeIds: string[]) => {
    if (bikeIds[0]) setSelectedBikeId(bikeIds[0]);
    bikesQuery.reload();
    allTasksQuery.reload();
    setView('garage');
  };

  const handleUpdateOdometer = async (miles: number) => {
    if (!activeBike) return 'Select a bike first.';
    const result = await updateOdometerAction(activeBike.id, miles);
    if (result.error) return result.error;
    setOdometerLinkBikeId(null);
    bikesQuery.reload();
    return null;
  };

  // --- Tasks ---------------------------------------------------------------

  const handleCreateTask = async (values: NewTaskValues) => {
    if (!activeBike) return 'Select a bike before adding a task.';
    const result = await createMaintenanceTaskAction({ motorcycleId: activeBike.id, ...values });
    if (result.error) return result.error;
    trackEvent('Custom task added');
    setDialog(null);
    reloadTasks();
    return null;
  };

  const handleSaveIntervals = async (task: MaintenanceTask, intervals: { intervalMileage: number; intervalMonths: number }) => {
    const result = await updateTaskIntervalsAction(task.id, intervals);
    if (result.error) return result.error;
    reloadTasks();
    return null;
  };

  const handleResetTask = async (task: MaintenanceTask) => {
    if (!activeBike) return;
    // If the schedule can't be loaded, fall back to the generic defaults.
    const schedule = await fetchModelSchedule(supabase, activeBike);
    const defaults = findDefaultTask(schedule.data, task.task_name);
    if (!defaults) {
      reportError(`"${task.task_name}" is a custom task, so it has no default interval to reset to.`);
      return;
    }

    const result = await updateTaskIntervalsAction(task.id, {
      intervalMileage: defaults.interval_mileage,
      intervalMonths: defaults.interval_months,
    });
    if (result.error) {
      reportError(`Unable to reset ${task.task_name}: ${result.error}`);
      return;
    }
    reloadTasks();
  };

  const handleSetStart = async (startTasks: MaintenanceTask[], start: TaskStart) => {
    if (!activeBike) return;
    const result = await setTaskStartAction({
      motorcycleId: activeBike.id,
      taskIds: startTasks.map((task) => task.id),
      start,
      today: todayIsoDate(),
    });
    if (result.error) reportError(`Unable to set a start point: ${result.error}`);
    else trackEvent('Start points set', { start, tasks: startTasks.length });
    reloadTasks();
  };

  const handleDeleteTask = async (task: MaintenanceTask) => {
    const result = await deleteTaskAction(task.id);
    if (result.error) {
      reportError(`Unable to delete ${task.task_name}: ${result.error}`);
      return;
    }
    reloadTasks();
    logsQuery.reload();
  };

  // --- Bookings ------------------------------------------------------------

  const handleSaveBooking = async (input: BookingInput, booking?: ServiceBooking) => {
    if (!activeBike) return 'Select a bike first.';
    const result = await saveBookingAction({ ...input, motorcycleId: activeBike.id, bookingId: booking?.id });
    if (result.error) return result.error;
    if (!booking) trackEvent('Service booked', { tasks: input.taskIds.length });
    setDialog(null);
    bookingsQuery.reload();
    return null;
  };

  const handleCancelBooking = async (booking: ServiceBooking) => {
    const result = await deleteBookingAction(booking.id);
    if (result.error) reportError(`Unable to remove the booking: ${result.error}`);
    bookingsQuery.reload();
  };

  // --- Repairs and upgrades ------------------------------------------------

  const handleSaveJob = async (input: JobInput, job?: BikeJob) => {
    if (!activeBike) return 'Select a bike first.';
    const result = job ? await updateJobAction(job.id, input) : await createJobAction(activeBike.id, input);
    if (result.error) return result.error;
    if (!job) trackEvent('Repair or upgrade added', { kind: input.kind === 'upgrade' ? 'upgrade' : 'repair' });
    setDialog(null);
    jobsQuery.reload();
    // A done one's record took its kind.
    if (job) logsQuery.reload();
    return null;
  };

  const handleRemoveJob = async (job: BikeJob) => {
    const result = await deleteJobAction(job.id);
    if (result.error) {
      reportError(`Unable to remove ${job.name}: ${result.error}`);
      return;
    }
    setDialog(null);
    jobsQuery.reload();
    logsQuery.reload();
  };

  // --- Service logs --------------------------------------------------------

  const handleLogService = async (values: LogServiceValues) => {
    if (!activeBike) return 'Select a bike before logging service.';
    const result = await logServiceAction({
      motorcycleId: activeBike.id,
      taskIds: values.taskIds,
      jobIds: values.jobIds,
      oneOffName: values.oneOffName,
      performedAt: values.performedAt,
      odometerAtService: values.odometer,
      cost: values.cost,
      notes: values.notes,
      shop: values.shop,
    });
    if (result.error) return result.error;

    // Logged from a booking: it's done, so the booking goes.
    if (dialog?.type === 'logService' && dialog.booking) {
      const removed = await deleteBookingAction(dialog.booking.id);
      if (removed.error) reportError(`Service saved, but the booking couldn't be removed: ${removed.error}`);
      bookingsQuery.reload();
    }

    const past = values.performedAt !== todayIsoDate();
    trackEvent('Service logged', { tasks: values.taskIds.length + values.jobIds.length + (values.oneOffName ? 1 : 0), past });
    if (past) setLastPastDate(values.performedAt);
    setDialog(null);
    bikesQuery.reload();
    reloadTasks();
    logsQuery.reload();
    placesQuery.reload();
    return null;
  };

  const handleDeleteLog = async (log: ServiceLog) => {
    const result = await deleteServiceLogAction(log.id);
    if (result.error) return result.error;
    reloadTasks();
    logsQuery.reload();
    return null;
  };

  // --- Render --------------------------------------------------------------

  // Waits for the profile too, so the saved active bike shows from the start instead of the first bike flashing up.
  if (user === undefined || (userId && (bikesQuery.loading || preferencesLoading))) {
    return <LoadingScreen />;
  }

  if (!user) {
    return <LoginCard />;
  }

  const email = user.email ?? null;
  const avatarUrl = (user.user_metadata?.avatar_url || user.user_metadata?.picture || null) as string | null;
  const statusCounts = activeBike && !tasksQuery.loading && tasks.length > 0
    ? countTasksByStatus(tasks, activeBike.current_mileage, new Date())
    : null;
  // Shown in place of Getting started (one card at a time), which comes back after it if not closed.
  const showFeedbackNote = !feedbackNoteHidden && shouldShowFeedbackNote(user.created_at, feedbackNoteState(profile), new Date());

  const addFirstBike = (
    <div className={ui.emptyState}>
      Your garage is empty.{' '}
      <button type="button" onClick={() => setDialog({ type: 'addBike' })} className="font-bold text-accent hover:underline">
        Add your first bike
      </button>{' '}
      to start tracking maintenance.
    </div>
  );

  const logService = () => setDialog({ type: 'logService', task: null });

  return (
    // A column at least as tall as the screen, so the phone's bottom bar
    // (sticky, not fixed, so it shares the page's width and doesn't shift
    // when a scrollbar comes and goes) always sits at the bottom.
    <div className="flex min-h-[calc(100dvh_-_env(safe-area-inset-top))] flex-col bg-page text-fg">
      <DesktopHeader
        view={view}
        avatarUrl={avatarUrl}
        email={email}
        reviewCount={reviewCount}
        founding={founding}
        onNavigate={setView}
        onLogService={logService}
        canLogService={activeBike !== null && activeWritable}
      />

      {/* grid-cols-1 lets columns shrink below their longest unbroken line (a long bike name) instead of overflowing. */}
      <main className={`mx-auto grid w-full max-w-2xl flex-1 grid-cols-1 content-start gap-6 px-4 pb-8 pt-4 md:px-8 md:pt-8 lg:pb-12 lg:pt-7 ${DESKTOP_WIDTH[view]}`}>
        <TopBar
          avatarUrl={avatarUrl}
          email={email}
          reviewCount={reviewCount}
          founding={founding}
          onNavigate={setView}
          showAvatar={view !== 'more'}
        />
        {view === 'tasks' ? (
          <h1 className="sr-only">Your tasks</h1>
        ) : (
          <h1 className={ui.pageTitle}>{{ history: 'History', garage: 'Garage', more: 'More' }[view]}</h1>
        )}

        <ErrorList
          errors={[...loadErrors, ...errors]}
          onDismiss={(index) => {
            // Load errors clear themselves on the next successful load; only action errors are dismissible state.
            const actionIndex = index - loadErrors.length;
            if (actionIndex >= 0) setErrors((previous) => previous.filter((_, i) => i !== actionIndex));
          }}
        />

        {view === 'tasks' && (activeBike ? (
          // Desktop: the bike and the garage in a left column that stays put, tasks on the right.
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-7">
            <aside className="grid grid-cols-1 gap-4 lg:sticky lg:top-24">
              <BikePanel
                bikes={bikes}
                activeBike={activeBike}
                statusCounts={statusCounts}
                unitSystem={unitSystem}
                onSelectBike={setSelectedBikeId}
                onAddBike={addBike}
                onUpdateOdometer={handleUpdateOdometer}
                editOdometer={odometerLinkBikeId === activeBike.id}
                onCancelOdometer={() => setOdometerLinkBikeId(null)}
                onOpenSpecs={() => openSpecs(activeBike.id)}
                onOpenManual={() => setDialog({ type: 'manual' })}
                favoriteSpecs={activeFavoriteSpecs}
                readOnly={!activeWritable}
              />
              <BikeList
                className="hidden lg:block"
                bikes={bikes}
                activeBikeId={activeBike.id}
                allTasks={allTasks}
                unitSystem={unitSystem}
                onSelect={setSelectedBikeId}
                onAdd={addBike}
              />
            </aside>

            <div className="grid min-w-0 grid-cols-1 gap-6">
              {/* One card at a time: after Pro ends, confirming the bike Free keeps comes first. */}
              {needsFreeBikeConfirm(plan, freeBikeChoice, bikes) ? (
                <FreeBikeCard bikes={bikes} freeBikeId={freeBikeId} onChoose={handleChooseFreeBike} onOpenPro={() => openPro('bikes')} />
              ) : showFeedbackNote ? (
                <FeedbackNote onSave={(outcome) => void saveFeedbackNote(outcome)} onHide={() => setFeedbackNoteHidden(true)} />
              ) : (
                <GettingStarted />
              )}
              {!activeWritable ? (
                <ReadOnlyBikeCard
                  bike={activeBike}
                  freeBike={bikes.find((bike) => bike.id === freeBikeId) ?? null}
                  canChange={canChangeFreeBike(plan, freeBikeChoice, bikes)}
                  onTrackThisBike={() => {
                    void handleChooseFreeBike(activeBike.id).then((error) => {
                      if (error) reportError(error);
                    });
                  }}
                  onOpenPro={() => openPro('readOnly')}
                />
              ) : (
              <>
              <StorageCard
                bike={activeBike}
                onChecklist={() => setDialog({ type: 'storage', bikeId: activeBike.id, mode: 'store' })}
                onReturn={() => setDialog({ type: 'storage', bikeId: activeBike.id, mode: 'return' })}
              />
              <BookedService
                bookings={bookings}
                bike={activeBike}
                tasks={tasks}
                shops={shops}
                onLog={(booking) => setDialog({ type: 'logService', task: null, booking })}
                onEdit={(booking) => setDialog({ type: 'schedule', booking })}
                onCancel={(booking) => void handleCancelBooking(booking)}
              />
              {unappliedSchedule &&
                (pro ? (
                  <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${ui.infoBox}`}>
                    <span>
                      The manufacturer&apos;s maintenance schedule for your {activeBike.make} {activeBike.model} is available (
                      {unappliedSchedule.model_schedule_tasks.length} tasks). Your checklist doesn&apos;t use it yet.
                    </span>
                    <button type="button" onClick={() => setDialog({ type: 'manual' })} className={`${ui.primaryButton} px-3 py-1.5 text-xs`}>
                      Review &amp; apply
                    </button>
                  </div>
                ) : (
                  // Free: show what Pro would add on this very bike.
                  <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${ui.infoBox}`}>
                    <span>
                      {activeBike.make}&apos;s schedule for the {activeBike.model} has {unappliedSchedule.model_schedule_tasks.length}{' '}
                      tasks. Pro adds them to your checklist.
                    </span>
                    <button type="button" onClick={() => openPro('schedule')} className={`${ui.primaryButton} px-3 py-1.5 text-xs`}>
                      About Pro
                    </button>
                  </div>
                ))}

              <MaintenanceChecklist
                bike={activeBike}
                tasks={tasks}
                loggedTaskIds={loggedTaskIds}
                loading={tasksQuery.loading}
                unitSystem={unitSystem}
                onAddTask={() => (canAddCustomTask(plan, tasks) ? setDialog({ type: 'addTask' }) : openPro('customTasks'))}
                onLogTask={(task) => setDialog({ type: 'logService', task })}
                onLogTasks={(logTasks, past) => setDialog({ type: 'logService', task: null, past, taskIds: logTasks.map((task) => task.id) })}
                manualUrl={manualUrl}
                onLogPast={() => setDialog({ type: 'logService', task: null, past: true })}
                onSaveIntervals={handleSaveIntervals}
                onResetTask={(task) => void handleResetTask(task)}
                onDeleteTask={(task) => void handleDeleteTask(task)}
                onSetStart={(startTasks, start) => void handleSetStart(startTasks, start)}
                specs={activeSpecs}
                onOpenSpecs={() => openSpecs(activeBike.id)}
                bookedOn={bookedDates(bookings)}
                onSchedule={() => setDialog({ type: 'schedule' })}
              />

              <BikeJobs
                open={jobs.open}
                done={jobs.done}
                loading={jobsQuery.loading}
                onAdd={() => setDialog({ type: 'addJob' })}
                onEdit={(job) => setDialog({ type: 'editJob', job })}
                onLog={(job) => setDialog({ type: 'logService', task: null, job })}
              />
              </>
              )}
            </div>
          </div>
        ) : addFirstBike)}

        {view === 'history' && (activeBike ? (
          <ServiceHistoryView
            bike={activeBike}
            logs={logsQuery.data ?? []}
            tasks={tasks}
            loading={logsQuery.loading}
            unitSystem={unitSystem}
            onAddLog={logService}
            onDeleteLog={handleDeleteLog}
            onShare={() => setDialog({ type: 'share' })}
            pro={pro}
            onPro={openPro}
            readOnly={!activeWritable}
          />
        ) : addFirstBike)}

        {view === 'garage' && (
          <GarageView
            bikes={bikes}
            activeBikeId={activeBikeId}
            allTasks={allTasks}
            favoriteSpecs={garageFavoriteSpecs}
            shops={shops}
            unitSystem={unitSystem}
            onOpen={(bikeId) => {
              setSelectedBikeId(bikeId);
              setView('tasks');
            }}
            onAdd={addBike}
            onEdit={(bike) => (readOnlyBikeIds.has(bike.id) ? openPro('readOnly') : setDialog({ type: 'editBike', bike }))}
            onSpecs={(bike) => openSpecs(bike.id)}
            onRemove={(bike) => void handleRemoveBike(bike)}
            onStorage={(bike) => (readOnlyBikeIds.has(bike.id) ? openPro('readOnly') : openStorage(bike))}
            onAddShop={() => setDialog({ type: 'addShop' })}
            onEditShop={(shop) => setDialog({ type: 'editShop', shop })}
            onRemoveShop={(shop) => void handleRemoveShop(shop)}
            readOnlyBikeIds={readOnlyBikeIds}
          />
        )}

        {view === 'more' && (
          <MoreView
            supabase={supabase}
            userId={user.id}
            email={email}
            avatarUrl={avatarUrl}
            provider={(user.app_metadata?.provider as string | undefined) ?? null}
            unitSystem={unitSystem}
            theme={theme}
            reminders={preferences.reminders}
            push={preferences.push}
            isAdmin={isAdmin}
            reviewCount={reviewCount}
            founding={founding}
            bikes={bikes}
            onImported={handleImported}
            onChangeUnits={(next) => void updatePreferences({ unitSystem: next })}
            onChangeTheme={(next) => void updatePreferences({ theme: next })}
            onChangeReminders={(next) => void updatePreferences({ reminders: next })}
            onChangePush={(next) => void updatePreferences({ push: next })}
            plan={plan}
            freeBikeChoice={freeBikeChoice}
            freeBikeId={freeBikeId}
            onChooseFreeBike={handleChooseFreeBike}
            onOpenPro={() => openPro('plan')}
          />
        )}
      </main>

      <AppNav
        view={view}
        onNavigate={setView}
        onLogService={logService}
        canLogService={activeBike !== null && activeWritable}
      />

      {dialog?.type === 'pro' && <ProDialog reason={dialog.reason} onClose={() => setDialog(null)} />}

      {dialog?.type === 'addBike' && (
        <BikeFormModal
          customModels={customModels}
          shops={shops}
          onAddShop={handleAddShop}
          unitSystem={unitSystem}
          onClose={() => setDialog(null)}
          onSubmit={handleAddBike}
        />
      )}

      {dialog?.type === 'specs' && specsBike && (
        <BikeSpecsModal
          supabase={supabase}
          bike={specsBike}
          unitSystem={unitSystem}
          onClose={() => setDialog(null)}
          onSave={(specs) => handleSaveSpecs(specsBike, specs)}
        />
      )}

      {dialog?.type === 'storage' && storageBike && (
        <StorageModal
          bike={storageBike}
          mode={dialog.mode}
          tasks={(allTasks ?? []).filter((task) => task.motorcycle_id === storageBike.id)}
          batteryGuess={guessBatteryType(batterySpecFor(storageBike))}
          unitSystem={unitSystem}
          onClose={() => setDialog(null)}
          onChecklist={(checklist) => handleStorage(storageBike, { checklist })}
          onStore={(storedOn, batteryType) => handleStorage(storageBike, { storedOn, batteryType })}
          onReturn={() => handleStorage(storageBike, { storedOn: null })}
        />
      )}

      {dialog?.type === 'editBike' && (
        <BikeFormModal
          bike={dialog.bike}
          customModels={customModels}
          shops={shops}
          onAddShop={handleAddShop}
          unitSystem={unitSystem}
          onClose={() => setDialog(null)}
          onSubmit={(values) => handleEditBike(dialog.bike, values)}
        />
      )}

      {dialog?.type === 'addTask' && activeBike && (
        <AddCustomTaskModal
          unitSystem={unitSystem}
          currentOdometer={activeBike.current_mileage}
          onClose={() => setDialog(null)}
          onSubmit={handleCreateTask}
        />
      )}

      {dialog?.type === 'logService' && activeBike && (
        <LogServiceModal
          tasks={tasks}
          task={dialog.task}
          past={dialog.past}
          unitSystem={unitSystem}
          defaultOdometer={activeBike.current_mileage}
          initialDate={
            dialog.booking
              ? // A booking logged early is done today.
                (dialog.booking.booked_on < todayIsoDate() ? dialog.booking.booked_on : undefined)
              : dialog.past || (dialog.task && !hasStartPoint(dialog.task))
                ? lastPastDate
                : undefined
          }
          initialTaskIds={dialog.taskIds ?? dialog.booking?.task_ids}
          initialShop={shops.find((shop) => shop.id === dialog.booking?.shop_id)?.name}
          jobs={jobs.open}
          initialJobIds={dialog.job ? [dialog.job.id] : undefined}
          shopChoices={shopSuggestions(placesQuery.data ?? [], [activeShop?.name ?? null])}
          specs={activeSpecs}
          onClose={() => setDialog(null)}
          onSubmit={handleLogService}
        />
      )}

      {dialog?.type === 'schedule' && activeBike && (
        <ScheduleServiceModal
          bike={activeBike}
          tasks={tasks}
          shops={shops}
          booking={dialog.booking}
          task={dialog.task}
          unitSystem={unitSystem}
          onAddShop={handleAddShop}
          onClose={() => setDialog(null)}
          onSubmit={(input) => handleSaveBooking(input, dialog.booking)}
        />
      )}

      {dialog?.type === 'manual' && activeBike && (
        <BikeManualPanel
          supabase={supabase}
          bike={activeBike}
          currentUserId={user.id}
          isAdmin={isAdmin}
          customModels={customModels}
          pro={pro}
          onPro={() => openPro('schedule')}
          onTasksChanged={() => {
            reloadTasks();
            logsQuery.reload();
          }}
          onClose={() => {
            setDialog(null);
            // Specs imported from the manual show on the tasks and in Garage.
            specsQuery.reload();
            garageSpecsQuery.reload();
            // A manual link saved there shows on the tasks' how-to.
            manualsQuery.reload();
          }}
        />
      )}

      {dialog?.type === 'addShop' && (
        <ShopFormModal
          onClose={() => setDialog(null)}
          onSubmit={async (input) => {
            const result = await handleAddShop(input);
            if (typeof result === 'string') return result;
            setDialog(null);
            return null;
          }}
        />
      )}

      {dialog?.type === 'editShop' && (
        <ShopFormModal shop={dialog.shop} onClose={() => setDialog(null)} onSubmit={(input) => handleEditShop(dialog.shop, input)} />
      )}

      {dialog?.type === 'addJob' && (
        <JobFormModal onClose={() => setDialog(null)} onSubmit={(input) => handleSaveJob(input)} />
      )}

      {dialog?.type === 'editJob' && (
        <JobFormModal
          job={dialog.job}
          doneOn={jobs.done.find((entry) => entry.job.id === dialog.job.id)?.log.performed_at.slice(0, 10) ?? null}
          onClose={() => setDialog(null)}
          onSubmit={(input) => handleSaveJob(input, dialog.job)}
          onRemove={() => void handleRemoveJob(dialog.job)}
        />
      )}

      {dialog?.type === 'share' && activeBike && (
        <ShareHistoryModal supabase={supabase} bike={activeBike} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
