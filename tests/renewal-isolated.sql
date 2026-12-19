begin;
do $$
declare u uuid:=gen_random_uuid();w uuid;sid uuid;d date;rev timestamptz; job jsonb;ticket uuid;i int;
begin
 if has_function_privilege('authenticated','tutor_private.renew_day(date,uuid)','execute')
 or has_function_privilege('service_role','tutor_private.renew_qa_tick()','execute') then raise exception 'access';end if;
 insert into auth.users(id,email) values(u,u::text||'@local.invalid');
 insert into public.workspaces(owner_id) values(u) returning id into w;
 insert into public.profiles(id,display_name,last_role,enabled_roles,roles_configured)
 values(u,'QA','teacher',array['teacher'],true) on conflict(id) do update set enabled_roles=array['teacher'],roles_configured=true;
 select updated_at into rev from public.v5_workspace_entitlements where workspace_id=w;
 perform public.ops_manage(u,'access',jsonb_build_object('workspace_id',w,'revision',rev,'days',30,'kind','gift','plan','pro','extra_students',0,'reason','isolated gift check'));
 insert into tutor_private.v57_ecpay_subscriptions(merchant_trade_no,workspace_id,owner_id,plan_code,amount_twd,status,last_payment_at)
 values('QA1220',w,u,'pro',99,'active','2024-01-31 12:00+08') returning id into sid;
 perform tutor_private.renew_day('2024-03-01');
 if exists(select from tutor_private.renewal_notices where subscription=sid) then raise exception 'gift';end if;
 delete from tutor_private.ops_access where workspace_id=w;
 if has_function_privilege('authenticated','tutor_private.renew_claim(date)','execute')
 or has_function_privilege('anon','tutor_private.renew_ack(uuid,text)','execute') then raise exception 'mail access';end if;
 for i in 0..60 loop
  d:=date '2024-02-29'+i;
  perform tutor_private.renew_day(d);
  perform tutor_private.renew_day(d);
  if i=1 then
   if tutor_private.renew_claim(d) is not null then raise exception 'unverified';end if;
   update auth.users set email_confirmed_at=now() where id=u;
   if tutor_private.renew_claim(d) is not null then raise exception 'not in QA';end if;
   insert into tutor_private.renew_qa values(u,u::text||'@local.invalid',now()+interval '1 hour');
   update public.profiles set enabled_roles=array['student'],last_role='student' where id=u;
   if tutor_private.renew_claim(d) is not null then raise exception 'student';end if;
   update public.profiles set enabled_roles=array['teacher'],last_role='teacher' where id=u;
   job:=tutor_private.renew_claim(d);
   if job->>'recipient' is distinct from (u::text||'@local.invalid') or tutor_private.renew_claim(d) is not null then raise exception 'claim';end if;
   ticket:=(job->>'attempt')::uuid;
   if not tutor_private.renew_ack(ticket,'not_started') or tutor_private.renew_claim(d) is not null then raise exception 'backoff';end if;
   update tutor_private.renewal_notices set retry_at=now() where subscription=sid;
   job:=tutor_private.renew_claim(d);
   if job is null or tutor_private.renew_ack(ticket,'sent') then raise exception 'stale';end if;
   if not tutor_private.renew_ack((job->>'attempt')::uuid,'unknown') or tutor_private.renew_claim(d) is not null then raise exception 'ambiguous';end if;
  elsif i=3 then
   job:=tutor_private.renew_claim(d);
   ticket:=(job->>'attempt')::uuid;
   if not tutor_private.renew_ack(ticket,'sent') or tutor_private.renew_ack(ticket,'sent') then raise exception 'duplicate';end if;
  elsif i=7 then
   insert into tutor_private.ops_access(workspace_id,kind,revision,previous_plan,previous_extra)
   values(w,'gift',now(),'pro',0);
   if tutor_private.renew_claim(d) is not null then raise exception 'gift after enqueue';end if;
   perform tutor_private.renew_day(d);
   if not exists(select from tutor_private.renewal_notices where subscription=sid and milestone=7 and state='obsolete') then raise exception 'stale gift';end if;
   delete from tutor_private.ops_access where workspace_id=w;
  elsif i=30 then
   job:=tutor_private.renew_claim(d);
   ticket:=(job->>'attempt')::uuid;
   update tutor_private.renewal_notices set claimed_at=now()-interval '16 minutes' where attempt=ticket;
   perform tutor_private.renew_day(d);
   if not exists(select from tutor_private.renewal_notices where attempt=ticket and state='review')
     or tutor_private.renew_claim(d) is not null then raise exception 'expired delivery';end if;
  end if;
 end loop;
 if (select count(*) from tutor_private.renewal_notices where subscription=sid)<>5 then raise exception 'milestones';end if;
 if has_function_privilege('authenticated','public.renew_period_receipt(text,text,integer,integer,timestamptz)','execute')
  or has_function_privilege('service_role','public.renew_period_receipt(text,text,integer,integer,timestamptz)','execute') then raise exception 'payment gate';end if;
 begin
  begin
   perform public.renew_period_receipt('QA1220','101',99,3,'2024-03-01 10:00+08');
   raise exception 'gap accepted';
  exception when others then if sqlerrm<>'needs reconciliation' then raise;end if;end;
  perform public.renew_period_receipt('QA1220','101',99,2,'2024-03-01 10:00+08');
  perform public.renew_period_receipt('QA1220','101',99,2,'2024-03-01 10:00+08');
  if (select count(*) from tutor_private.renewal_receipts where subscription=sid)<>1 or
   exists(select from tutor_private.renewal_notices where subscription=sid and state='queued') then raise exception 'renewal replay';end if;
  perform public.renew_period_receipt('QA1220','102',99,3,'2024-04-01 00:01+08');
  if (select due from tutor_private.renew_eligible where id=sid) is distinct from date '2024-05-01' then raise exception 'period timezone';end if;
  raise sqlstate 'Z0001';
 exception when sqlstate 'Z0001' then null;end;
 if not tutor_private.renew_paid(sid,'QAreceipt',99,'2024-04-29') or tutor_private.renew_paid(sid,'QAreceipt',99,'2024-04-29') then raise exception 'receipt';end if;
 if exists(select from tutor_private.renewal_notices where subscription=sid and state='queued') then raise exception 'stop';end if;
 perform tutor_private.renew_day(date '2024-05-29'+60);
 if (select plan_code from public.v5_workspace_entitlements where workspace_id=w)<>'pro' then raise exception 'early';end if;
 perform tutor_private.renew_day(date '2024-05-29'+61);
 if (select plan_code from public.v5_workspace_entitlements where workspace_id=w)<>'free' then raise exception 'late';end if;
 if has_function_privilege('authenticated','public.renew_qa_exchange(text,uuid)','execute')
 or not has_function_privilege('service_role','public.renew_qa_exchange(text,uuid)','execute') then raise exception 'exchange permissions';end if;
 d:=(now() at time zone 'Asia/Taipei')::date;
 -- Pick a milestone whose due date exists in the preceding month.
 for i in select unnest(array[1,3,7,30,60]) loop
  if ((d-i-interval '1 month')+interval '1 month')::date<>d-i then continue;end if;
  perform tutor_private.v5_admin_grant_entitlement(w,'pro',0,'fixture','exchange fixture');
  update tutor_private.v57_ecpay_subscriptions set status='active',
   last_payment_at=(d-i-interval '1 month') at time zone 'Asia/Taipei' where id=sid;
  perform tutor_private.renew_qa_tick();
  if public.renew_qa_exchange('claim') is not null then raise exception 'mail alone';end if;
  insert into tutor_private.ops_testers values(u,'A');
  insert into tutor_private.renew_qa_runs(subscription,tester,expires) values(sid,u,now());
  perform tutor_private.renew_qa_tick();
  if public.renew_qa_exchange('claim') is not null then raise exception 'expired run';end if;
  update tutor_private.renew_qa_runs set expires=now()+interval '1 hour' where subscription=sid;
  perform tutor_private.renew_qa_tick();
  perform tutor_private.renew_qa_tick();
  if not exists(select from tutor_private.renew_qa_runs where subscription=sid and checked_at is not null and failed_at is null)
   then raise exception 'schedule';end if;
  job:=public.renew_qa_exchange('claim');
  ticket:=(job->>'attempt')::uuid;
  if ticket is null or public.renew_qa_exchange('check',ticket)->>'recipient' is distinct from (u::text||'@local.invalid')
   then raise exception 'exchange claim';end if;
  perform tutor_private.renew_paid(sid,'QAfinal',99,d);
  if public.renew_qa_exchange('check',ticket) is not null then raise exception 'paid after claim';end if;
  if public.renew_qa_exchange('not_started',ticket) is distinct from 'true'::jsonb then raise exception 'exchange ack';end if;
  if public.renew_qa_exchange('claim') is not null then raise exception 'unexpected resend';end if;
  insert into tutor_private.ops_access values(w,'gift',now()-interval '1 hour',now(),'free',0);
  update tutor_private.v57_ecpay_subscriptions set status='cancel_pending' where id=sid;
  perform tutor_private.ops_expire();
  if not exists(select from tutor_private.ops_access where workspace_id=w)
   or not exists(select from public.v5_workspace_entitlements where workspace_id=w and plan_code='pro')
   then raise exception 'ambiguous payment must not revoke access';end if;
  -- The verified receipt holds the timestamp; last_payment_at is day precision.
  update tutor_private.v57_ecpay_subscriptions set status='active' where id=sid;
  perform tutor_private.ops_expire();
  if exists(select from tutor_private.ops_access where workspace_id=w)
   or not exists(select from public.v5_workspace_entitlements where workspace_id=w and plan_code='pro')
   then raise exception 'gift expired after payment';end if;
  exit;
 end loop;
 if ticket is null then raise exception 'no valid milestone tested';end if;
end;$$;
rollback;
