-- Plan changes, second version (lib/plans.ts planChangesFor), from testing on
-- 2026-12-02 (docs/test-plans/free-and-pro-results.md):
--
-- * p_clear_auto_pick: back on Pro, SwingArm's own pick of the bike Free
--   keeps is forgotten, so the next time Pro ends it picks the bike the rider
--   has open then, not the one it picked last time (X1). A rider's own pick
--   stays.
-- * p_relink: the service records of starter tasks removed when Pro comes
--   back move to the manufacturer task each stood in for, instead of
--   becoming one-offs.
--
-- The three functions get new arguments, so they're dropped and made again.

drop function public.reminder_job_apply_plan_changes(text, uuid, uuid, uuid[], uuid[], jsonb, jsonb, uuid[]);
drop function public.apply_my_plan_changes(uuid, uuid[], uuid[], jsonb, jsonb, uuid[]);
drop function public.apply_plan_changes(uuid, uuid, uuid[], uuid[], jsonb, jsonb, uuid[]);

-- What planChangesFor worked out, for one rider, in one go: SwingArm's pick
-- for Free (not over the rider's own) or forgetting it, tasks to pause and
-- unpause, newer start points, starter tasks to add, service records to move,
-- and starter tasks to remove (records not moved stay, detached). Every
-- statement is limited to the rider's own rows. Not callable directly; see
-- the two below.
create function public.apply_plan_changes(
  p_rider uuid,
  p_free_bike uuid,
  p_clear_auto_pick boolean,
  p_pause uuid[],
  p_unpause uuid[],
  p_baselines jsonb,
  p_add jsonb,
  p_relink jsonb,
  p_remove uuid[]
) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if p_free_bike is not null and exists (select 1 from public.motorcycles where id = p_free_bike and user_id = p_rider) then
    update public.profiles
    set free_bike_id = p_free_bike, free_bike_picked_by = 'auto'
    where id = p_rider
      and free_bike_id is distinct from p_free_bike
      and (free_bike_id is null or free_bike_picked_by is distinct from 'rider');
  elsif coalesce(p_clear_auto_pick, false) then
    update public.profiles
    set free_bike_id = null, free_bike_picked_by = null
    where id = p_rider and free_bike_picked_by = 'auto';
  end if;

  update public.maintenance_tasks
  set paused_at = now()
  where user_id = p_rider and id = any(coalesce(p_pause, '{}')) and paused_at is null;

  update public.maintenance_tasks
  set paused_at = null
  where user_id = p_rider and id = any(coalesce(p_unpause, '{}'));

  update public.maintenance_tasks t
  set last_performed_mileage = (b ->> 'last_performed_mileage')::integer,
      last_performed_date = (b ->> 'last_performed_date')::date
  from jsonb_array_elements(coalesce(p_baselines, '[]'::jsonb)) b
  where t.user_id = p_rider and t.id = (b ->> 'id')::uuid;

  insert into public.maintenance_tasks (
    user_id, motorcycle_id, task_name, interval_mileage, interval_months, is_diy, category,
    last_performed_mileage, last_performed_date, source
  )
  select p_rider, m.id, a ->> 'task_name', (a ->> 'interval_mileage')::integer, (a ->> 'interval_months')::integer,
         coalesce((a ->> 'is_diy')::boolean, true), a ->> 'category',
         (a ->> 'last_performed_mileage')::integer, (a ->> 'last_performed_date')::date, 'starter'
  from jsonb_array_elements(coalesce(p_add, '[]'::jsonb)) a
  join public.motorcycles m on m.id = (a ->> 'motorcycle_id')::uuid and m.user_id = p_rider;

  -- Only to a task of the rider's on the same bike.
  update public.service_logs l
  set task_id = target.id
  from jsonb_array_elements(coalesce(p_relink, '[]'::jsonb)) r
  join public.maintenance_tasks target on target.id = (r ->> 'to')::uuid and target.user_id = p_rider
  where l.user_id = p_rider
    and l.task_id = (r ->> 'from')::uuid
    and l.motorcycle_id = target.motorcycle_id;

  update public.service_logs
  set task_id = null
  where user_id = p_rider and task_id = any(coalesce(p_remove, '{}'));

  delete from public.maintenance_tasks
  where user_id = p_rider and source = 'starter' and id = any(coalesce(p_remove, '{}'));
end;
$$;

revoke all on function public.apply_plan_changes(uuid, uuid, boolean, uuid[], uuid[], jsonb, jsonb, jsonb, uuid[]) from public, anon, authenticated;

-- The app, for the signed-in rider: nothing they couldn't do to their own rows anyway.
create function public.apply_my_plan_changes(
  p_free_bike uuid,
  p_clear_auto_pick boolean,
  p_pause uuid[],
  p_unpause uuid[],
  p_baselines jsonb,
  p_add jsonb,
  p_relink jsonb,
  p_remove uuid[]
) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Not signed in';
  end if;
  perform public.apply_plan_changes(
    (select auth.uid()), p_free_bike, p_clear_auto_pick, p_pause, p_unpause, p_baselines, p_add, p_relink, p_remove
  );
end;
$$;

revoke all on function public.apply_my_plan_changes(uuid, boolean, uuid[], uuid[], jsonb, jsonb, jsonb, uuid[]) from public, anon;
grant execute on function public.apply_my_plan_changes(uuid, boolean, uuid[], uuid[], jsonb, jsonb, jsonb, uuid[]) to authenticated;

-- The daily job, for any rider, with the job secret: so a rider who hasn't
-- opened SwingArm since Pro ended still gets reminders for their starter tasks.
create function public.reminder_job_apply_plan_changes(
  job_secret text,
  rider uuid,
  p_free_bike uuid,
  p_clear_auto_pick boolean,
  p_pause uuid[],
  p_unpause uuid[],
  p_baselines jsonb,
  p_add jsonb,
  p_relink jsonb,
  p_remove uuid[]
) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if not public.reminder_job_allowed(job_secret) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform public.apply_plan_changes(
    rider, p_free_bike, p_clear_auto_pick, p_pause, p_unpause, p_baselines, p_add, p_relink, p_remove
  );
end;
$$;

revoke all on function public.reminder_job_apply_plan_changes(text, uuid, uuid, boolean, uuid[], uuid[], jsonb, jsonb, jsonb, uuid[]) from public;
grant execute on function public.reminder_job_apply_plan_changes(text, uuid, uuid, boolean, uuid[], uuid[], jsonb, jsonb, jsonb, uuid[]) to anon, authenticated;
