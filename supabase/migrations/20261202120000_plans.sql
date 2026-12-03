-- Free and Pro (decided 2026-12-02; ROADMAP.md section 6, logic in lib/plans.ts).
--
-- Who has Pro: founding riders (founding_riders), riders an admin gave Pro
-- (pro_grants), and everyone until plan_settings.free_limits_start_on (null:
-- not set, so everyone has Pro; that's how it starts). Payments add a
-- subscriptions table later.
--
-- Going back to Free deletes nothing: the rider keeps one bike
-- (profiles.free_bike_id, picked by SwingArm or the rider), and on it the
-- manufacturer's tasks are paused (maintenance_tasks.paused_at) while the
-- starter tasks come back. apply_plan_changes makes those changes, for the
-- app (apply_my_plan_changes) and the daily job (reminder_job_apply_plan_changes).

-- --- Settings ---------------------------------------------------------------

create table public.plan_settings (
  id boolean primary key default true check (id),
  -- The first day Free's limits apply; before it everyone has Pro.
  free_limits_start_on date,
  updated_at timestamp with time zone not null default now()
);

insert into public.plan_settings (id) values (true);

alter table public.plan_settings enable row level security;

-- Public: the home page can say how long Pro is free.
create policy "Anyone reads plan settings" on public.plan_settings for select to anon, authenticated using (true);

create policy "Admins change plan settings" on public.plan_settings for update to authenticated
  using ((select public.is_app_admin())) with check ((select public.is_app_admin()));

grant select on table public.plan_settings to anon, authenticated;
grant update on table public.plan_settings to authenticated;

comment on table public.plan_settings is 'One row. free_limits_start_on: the first day Free''s limits apply; null means everyone has Pro.';

-- --- Pro given by an admin -------------------------------------------------

create table public.pro_grants (
  user_id uuid primary key references auth.users(id) on delete cascade,
  -- The last day of Pro; null for good.
  ends_on date,
  note text check (char_length(note) <= 200),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamp with time zone not null default now()
);

alter table public.pro_grants enable row level security;

create policy "Riders see their own Pro grant" on public.pro_grants for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Admins manage Pro grants" on public.pro_grants to authenticated
  using ((select public.is_app_admin())) with check ((select public.is_app_admin()));

grant select, insert, update, delete on table public.pro_grants to authenticated;

comment on table public.pro_grants is 'Pro given by an admin (a reviewer, a friend, testing), through ends_on or for good.';

-- Admin page: grants with the rider's sign-in email.
create function public.admin_pro_grants()
    returns table (user_id uuid, email text, ends_on date, note text, created_at timestamp with time zone)
    language plpgsql stable security definer
    set search_path to ''
    as $$
begin
  if not public.is_app_admin() then
    raise exception 'Admins only';
  end if;
  return query
    select g.user_id, u.email::text, g.ends_on, g.note, g.created_at
    from public.pro_grants g
    join auth.users u on u.id = g.user_id
    order by g.created_at desc;
end;
$$;

revoke all on function public.admin_pro_grants() from public, anon;
grant execute on function public.admin_pro_grants() to authenticated;

-- Admin page: gives a rider Pro by their sign-in email, or changes their
-- grant. 'added', 'updated' or 'not_found'.
create function public.admin_grant_pro(p_email text, p_ends_on date, p_note text) returns text
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  rider uuid;
  existed boolean;
begin
  if not public.is_app_admin() then
    raise exception 'Admins only';
  end if;

  select u.id into rider from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1;
  if rider is null then
    return 'not_found';
  end if;

  select exists (select 1 from public.pro_grants where user_id = rider) into existed;
  insert into public.pro_grants (user_id, ends_on, note)
  values (rider, p_ends_on, nullif(btrim(p_note), ''))
  on conflict (user_id) do update set ends_on = excluded.ends_on, note = excluded.note;
  return case when existed then 'updated' else 'added' end;
end;
$$;

revoke all on function public.admin_grant_pro(text, date, text) from public, anon;
grant execute on function public.admin_grant_pro(text, date, text) to authenticated;

-- --- Where tasks came from, and paused tasks -------------------------------

alter table public.maintenance_tasks
  -- starter: the generic list (lib/maintenance.ts); schedule: the
  -- manufacturer's; custom: the rider's (Free has up to 5 per bike).
  add column source text not null default 'custom' check (source in ('starter', 'schedule', 'custom')),
  -- A manufacturer task on a bike that went back to Free: hidden, never reminded, back with Pro.
  add column paused_at timestamp with time zone;

comment on column public.maintenance_tasks.source is 'starter (generic list), schedule (manufacturer) or custom (the rider''s).';
comment on column public.maintenance_tasks.paused_at is 'Set while a manufacturer task is paused on Free; null otherwise.';

-- Existing tasks: the generic names (today's and the older ones) are starter tasks...
update public.maintenance_tasks
set source = 'starter'
where regexp_replace(lower(btrim(task_name)), '\s+', ' ', 'g') in (
  'replace engine oil and filter', 'check tire pressure and tread', 'check brake pads and discs',
  'replace brake fluid', 'lubricate and adjust cables and controls', 'check battery and terminals',
  'replace air filter', 'replace spark plugs', 'check steering and wheel bearings', 'check valve clearance',
  'clean, lube and adjust chain', 'check drive belt', 'replace final drive oil', 'replace coolant',
  'engine oil & filter', 'chain clean & tension', 'valve clearance check'
);

-- ...a task named like one in its bike's approved manufacturer schedule is a
-- schedule task, and the rest are the rider's own.
update public.maintenance_tasks t
set source = 'schedule'
from public.motorcycles m
where m.id = t.motorcycle_id
  and t.source = 'custom'
  and exists (
    select 1
    from public.model_schedules s
    join public.model_schedule_tasks st on st.schedule_id = s.id
    where s.status = 'approved'
      and lower(btrim(s.make)) = lower(btrim(m.make))
      and lower(btrim(s.model)) = lower(btrim(m.model))
      and m.year between s.year_from and s.year_to
      and regexp_replace(lower(btrim(st.task_name)), '\s+', ' ', 'g') = regexp_replace(lower(btrim(t.task_name)), '\s+', ' ', 'g')
  );

-- --- The bike Free keeps ---------------------------------------------------

alter table public.profiles
  add column free_bike_id uuid references public.motorcycles(id) on delete set null,
  add column free_bike_picked_by text check (free_bike_picked_by in ('auto', 'rider'));

comment on column public.profiles.free_bike_id is 'The bike the Free plan keeps tracking; the others are read-only on Free.';
comment on column public.profiles.free_bike_picked_by is 'auto: SwingArm picked it (the rider may change it once); rider: the rider did.';

-- --- Making the changes ----------------------------------------------------

-- What lib/plans.ts planChangesFor worked out, for one rider, in one go:
-- SwingArm's pick for Free (not over the rider's own), tasks to pause and
-- unpause, newer start points, starter tasks to add, and starter tasks to
-- remove (their service records stay, detached). Every statement is limited
-- to the rider's own rows. Not callable directly; see the two below.
create function public.apply_plan_changes(
  p_rider uuid,
  p_free_bike uuid,
  p_pause uuid[],
  p_unpause uuid[],
  p_baselines jsonb,
  p_add jsonb,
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

  update public.service_logs
  set task_id = null
  where user_id = p_rider and task_id = any(coalesce(p_remove, '{}'));

  delete from public.maintenance_tasks
  where user_id = p_rider and source = 'starter' and id = any(coalesce(p_remove, '{}'));
end;
$$;

revoke all on function public.apply_plan_changes(uuid, uuid, uuid[], uuid[], jsonb, jsonb, uuid[]) from public, anon, authenticated;

-- The app, for the signed-in rider: nothing they couldn't do to their own rows anyway.
create function public.apply_my_plan_changes(
  p_free_bike uuid,
  p_pause uuid[],
  p_unpause uuid[],
  p_baselines jsonb,
  p_add jsonb,
  p_remove uuid[]
) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Not signed in';
  end if;
  perform public.apply_plan_changes((select auth.uid()), p_free_bike, p_pause, p_unpause, p_baselines, p_add, p_remove);
end;
$$;

revoke all on function public.apply_my_plan_changes(uuid, uuid[], uuid[], jsonb, jsonb, uuid[]) from public, anon;
grant execute on function public.apply_my_plan_changes(uuid, uuid[], uuid[], jsonb, jsonb, uuid[]) to authenticated;

-- The daily job, for any rider, with the job secret: so a rider who hasn't
-- opened SwingArm since Pro ended still gets reminders for their starter tasks.
create function public.reminder_job_apply_plan_changes(
  job_secret text,
  rider uuid,
  p_free_bike uuid,
  p_pause uuid[],
  p_unpause uuid[],
  p_baselines jsonb,
  p_add jsonb,
  p_remove uuid[]
) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if not public.reminder_job_allowed(job_secret) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform public.apply_plan_changes(rider, p_free_bike, p_pause, p_unpause, p_baselines, p_add, p_remove);
end;
$$;

revoke all on function public.reminder_job_apply_plan_changes(text, uuid, uuid, uuid[], uuid[], jsonb, jsonb, uuid[]) from public;
grant execute on function public.reminder_job_apply_plan_changes(text, uuid, uuid, uuid[], uuid[], jsonb, jsonb, uuid[]) to anon, authenticated;

-- --- The job's data --------------------------------------------------------

-- Now with what decides each rider's plan (founding, a grant), their Free
-- pick and last-opened bike, and each task's source and paused time. The job
-- reads plan_settings itself. Otherwise the same as before.
create or replace function public.reminder_job_data(job_secret text, spend_from date default null, spend_to date default null) returns json
    language plpgsql stable security definer
    set search_path to ''
    as $$
begin
  if not public.reminder_job_allowed(job_secret) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  return (
    select coalesce(json_agg(json_build_object(
      'user_id', p.id,
      'email', u.email,
      'email_token', p.email_token,
      'unit_system', coalesce(p.unit_system, 'imperial'),
      'task_reminders', p.email_task_reminders,
      'odometer_reminders', p.email_odometer_reminders,
      'monthly_summary', p.email_monthly_summary,
      'push_task_reminders', p.push_task_reminders,
      'push_odometer_reminders', p.push_odometer_reminders,
      'founding', exists (select 1 from public.founding_riders f where f.user_id = p.id),
      'grant', (select json_build_object('ends_on', g.ends_on) from public.pro_grants g where g.user_id = p.id),
      'free_bike_id', p.free_bike_id,
      'free_bike_picked_by', p.free_bike_picked_by,
      'active_bike_id', p.active_bike_id,
      'push', coalesce((
        select json_agg(json_build_object('kind', s.kind, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth) order by s.created_at)
        from public.push_subscriptions s
        where s.user_id = p.id
      ), '[]'::json),
      'sent', coalesce((select json_agg(n.key) from public.notifications_sent n where n.user_id = p.id), '[]'::json),
      'bikes', coalesce((
        select json_agg(json_build_object(
          'id', m.id,
          'year', m.year,
          'make', m.make,
          'model', m.model,
          'current_mileage', m.current_mileage,
          'created_at', m.created_at,
          'odometer_updated_at', m.odometer_updated_at,
          'stored_on', m.stored_on,
          'battery_type', m.battery_type,
          'tasks', coalesce((
            select json_agg(json_build_object(
              'id', t.id,
              'task_name', t.task_name,
              'interval_mileage', t.interval_mileage,
              'interval_months', coalesce(t.interval_months, 0),
              'last_performed_mileage', t.last_performed_mileage,
              'last_performed_date', t.last_performed_date,
              'source', t.source,
              'paused_at', t.paused_at
            ))
            from public.maintenance_tasks t
            where t.motorcycle_id = m.id
          ), '[]'::json),
          'spent', case when spend_from is null then null else (
            select json_build_object('services', count(*), 'total', coalesce(sum(l.cost), 0))
            from public.service_logs l
            where l.motorcycle_id = m.id
              and (l.performed_at at time zone 'UTC')::date >= spend_from
              and (l.performed_at at time zone 'UTC')::date < spend_to
          ) end
        ) order by m.created_at)
        from public.motorcycles m
        where m.user_id = p.id
      ), '[]'::json)
    )), '[]'::json)
    from public.profiles p
    join auth.users u on u.id = p.id
    where u.email is not null
      and u.email_confirmed_at is not null
      and u.deleted_at is null
      and (
        p.email_task_reminders or p.email_odometer_reminders or p.email_monthly_summary
        or ((p.push_task_reminders or p.push_odometer_reminders)
            and exists (select 1 from public.push_subscriptions s where s.user_id = p.id))
      )
  );
end;
$$;
