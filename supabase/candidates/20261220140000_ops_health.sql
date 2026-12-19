begin;
-- Global operational counts only. No identity, recipient or invoice data.
create function public.ops_health_counts() returns jsonb
language sql stable security definer set search_path='' as $$
 with runs as (
  select j.* from tutor_private.renew_qa_runs j
  join tutor_private.renew_qa q on q.uid=j.tester
  where j.expires>now() and q.expires>now()
 ), deliveries as (
  select state,claimed_at started from tutor_private.renewal_notices
  union all select state,tried from tutor_private.event_delivery
 )
 select jsonb_build_object(
  'expectedTables',(select count(*) from information_schema.tables where table_type='BASE TABLE'
    and table_schema in ('public','tutor_private') and table_name not in ('ops_backup','ops_backup_key')),
  'review',(select count(*) from deliveries where state='review' or (state='sending' and started<now()-interval '15 minutes')),
  'lateGrants',(select count(*) from tutor_private.ops_access where kind<>'founder' and expires_at<now()-interval '30 minutes'),
  'scheduled',(select count(*) from runs),
  'late',(select count(*) from runs where checked_at is null or checked_at<now()-interval '65 minutes' or failed_at is not null),
  'pendingCancel',(select count(*) from tutor_private.v57_ecpay_subscriptions where status='cancel_pending')
 )
$$;
revoke all on function public.ops_health_counts() from public,anon,authenticated;
grant execute on function public.ops_health_counts() to service_role;
create function public.ops_report_summary() returns jsonb
language sql stable security definer set search_path='' as $$
 select public.ops_three_day_digest() || jsonb_build_object(
  'allReview',h->'review','lateGrants',h->'lateGrants','lateChecks',h->'late','pendingCancel',h->'pendingCancel')
 from public.ops_health_counts() h
$$;
revoke all on function public.ops_report_summary() from public,anon,authenticated;
grant execute on function public.ops_report_summary() to service_role;
commit;
