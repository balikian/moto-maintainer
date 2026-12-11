-- Ends a rider's saved subscription when RevenueCat no longer has one for
-- them: their purchase moved to another SwingArm account (restoring
-- purchases while signed in as someone else), or RevenueCat's customer was
-- deleted. The row stays, ended now (or earlier, if it already had), so the
-- rider is still known to have subscribed. For the server, with the server's
-- secret, like save_subscription. 'ended', or 'none' without a row.

create function public.end_subscription(job_secret text, rider uuid) returns text
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if not public.reminder_job_allowed(job_secret) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  update public.subscriptions
  set expires_at = least(coalesce(expires_at, now()), now()),
      will_renew = false,
      in_trial = false,
      billing_issue_at = null,
      updated_at = now()
  where user_id = rider;
  return case when found then 'ended' else 'none' end;
end;
$$;

revoke all on function public.end_subscription(text, uuid) from public;
grant execute on function public.end_subscription(text, uuid) to anon, authenticated;
