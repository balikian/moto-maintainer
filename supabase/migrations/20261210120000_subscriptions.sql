-- Subscriptions (docs/payments-plan.md, approved 2026-12-10).
--
-- RevenueCat runs the purchases (Stripe on the web, Apple and Google in the
-- apps) and knows each rider by their SwingArm user id. SwingArm keeps its own
-- copy of what RevenueCat says about the rider's Pro, one row per rider, so
-- pages, server actions and the daily job read it without calling RevenueCat.
-- lib/plans.ts planFor counts it as a way to Pro, after founding riders and
-- before grants.
--
-- The row stays after the subscription ends (expires_at in the past): it says
-- when Pro ended (for the "Pro has ended" notice) and that the rider has
-- subscribed before (the web hides the trial from them). Deleting the account
-- deletes it.
--
-- Riders read their own row. Nobody writes it directly: the RevenueCat webhook
-- and the sync after a purchase (server code, which asks RevenueCat itself
-- rather than trusting what it was sent) save it through save_subscription,
-- which checks the server's secret like the daily job's functions do, so the
-- service-role key is still never used.

create table public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  -- RevenueCat's store: app_store, play_store, stripe, rc_billing, promotional…
  store text not null check (char_length(store) <= 40),
  product_id text check (char_length(product_id) <= 200),
  period text check (period in ('monthly', 'yearly')),
  -- Pro lasts until this moment (a store's grace period included); null: it doesn't end.
  expires_at timestamp with time zone,
  -- Renews at expires_at, unless the rider cancelled (then Pro ends there).
  will_renew boolean not null default false,
  in_trial boolean not null default false,
  -- When the store reported a failed renewal it's still retrying; null otherwise.
  billing_issue_at timestamp with time zone,
  -- The first purchase.
  first_purchased_at timestamp with time zone,
  -- Where the rider manages it (the store's page, or Link's on the web).
  management_url text check (char_length(management_url) <= 500),
  -- A store's test purchase (sandbox, TestFlight, a Play license tester).
  sandbox boolean not null default false,
  updated_at timestamp with time zone not null default now()
);

alter table public.subscriptions enable row level security;

create policy "Riders see their own subscription" on public.subscriptions for select to authenticated
  using ((select auth.uid()) = user_id);

grant select on table public.subscriptions to authenticated;

comment on table public.subscriptions is 'What RevenueCat says about each rider''s Pro subscription, saved by save_subscription. Kept after it ends.';
comment on column public.subscriptions.expires_at is 'Pro lasts until this moment; null: it doesn''t end.';

-- Saves what RevenueCat says about a rider's subscription, for the server
-- (the webhook, and the sync after a purchase), with the server's secret.
-- 'saved', or 'not_found' when the id isn't a SwingArm rider (RevenueCat's
-- anonymous ids, a deleted account).
create function public.save_subscription(
  job_secret text,
  rider uuid,
  p_store text,
  p_product_id text,
  p_period text,
  p_expires_at timestamp with time zone,
  p_will_renew boolean,
  p_in_trial boolean,
  p_billing_issue_at timestamp with time zone,
  p_first_purchased_at timestamp with time zone,
  p_management_url text,
  p_sandbox boolean
) returns text
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if not public.reminder_job_allowed(job_secret) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from auth.users where id = rider) then
    return 'not_found';
  end if;

  insert into public.subscriptions as s (
    user_id, store, product_id, period, expires_at, will_renew, in_trial,
    billing_issue_at, first_purchased_at, management_url, sandbox, updated_at
  ) values (
    rider, p_store, p_product_id, p_period, p_expires_at, coalesce(p_will_renew, false), coalesce(p_in_trial, false),
    p_billing_issue_at, p_first_purchased_at, p_management_url, coalesce(p_sandbox, false), now()
  )
  on conflict (user_id) do update set
    store = excluded.store,
    product_id = excluded.product_id,
    period = excluded.period,
    expires_at = excluded.expires_at,
    will_renew = excluded.will_renew,
    in_trial = excluded.in_trial,
    billing_issue_at = excluded.billing_issue_at,
    -- The earliest purchase RevenueCat has reported stays.
    first_purchased_at = coalesce(least(s.first_purchased_at, excluded.first_purchased_at), s.first_purchased_at, excluded.first_purchased_at),
    management_url = excluded.management_url,
    sandbox = excluded.sandbox,
    updated_at = now();
  return 'saved';
end;
$$;

revoke all on function public.save_subscription(text, uuid, text, text, text, timestamp with time zone, boolean, boolean, timestamp with time zone, timestamp with time zone, text, boolean) from public;
grant execute on function public.save_subscription(text, uuid, text, text, text, timestamp with time zone, boolean, boolean, timestamp with time zone, timestamp with time zone, text, boolean) to anon, authenticated;

-- The daily job's data, now with each rider's subscription (when Pro lasts
-- until, and whether it renews). Otherwise the same as in 20261202120000_plans.sql.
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
      'subscription', (
        select json_build_object('expires_at', s.expires_at, 'will_renew', s.will_renew)
        from public.subscriptions s
        where s.user_id = p.id
      ),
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
