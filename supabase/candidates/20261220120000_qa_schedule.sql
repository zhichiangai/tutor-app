begin;
-- A payment recorded after a gift must not be reverted by the older grant.
create or replace function tutor_private.ops_expire() returns void language plpgsql security definer set search_path='' as $$
declare a record; paid record;
begin
 for a in select g.*,e.updated_at,e.plan_code from tutor_private.ops_access g
 join public.v5_workspace_entitlements e using(workspace_id)
 where g.expires_at<=now() and g.kind<>'founder'
 order by g.workspace_id for update of e,g
 loop
  select count(*) n,count(*) filter(where s.status='active' and s.plan_code=a.plan_code
    and s.last_payment_at<=now() and s.owner_id=w.owner_id
    and (s.last_payment_at>=a.revision or exists(
      select from tutor_private.renewal_receipts r where r.subscription=s.id and r.trade=s.last_trade_no
      and r.received>=a.revision and r.paid_on>=(a.revision at time zone 'Asia/Taipei')::date
      and r.paid_on=(s.last_payment_at at time zone 'Asia/Taipei')::date))) matched
   into paid from tutor_private.v57_ecpay_subscriptions s
   join public.workspaces w on w.id=s.workspace_id
   where s.workspace_id=a.workspace_id and s.status in ('active','cancel_pending');
  if paid.n=0 and a.updated_at=a.revision then
   perform tutor_private.v5_admin_grant_entitlement(a.workspace_id,a.previous_plan,a.previous_extra,'system','限期授權到期，自動還原原方案');
  elsif paid.n<>1 or paid.matched<>1 then
   -- Ambiguous or changed grants require review, never overwrite them.
   continue;
  end if;
  delete from tutor_private.ops_access where workspace_id=a.workspace_id;
 end loop;
end;$$;
revoke all on function tutor_private.ops_expire() from public,anon,authenticated,service_role;
-- Mail approval alone never authorizes entitlement changes.
create table tutor_private.renew_qa_runs(
 subscription uuid primary key references tutor_private.v57_ecpay_subscriptions on delete cascade,
 tester uuid not null references tutor_private.ops_testers(user_id) on delete cascade,
 expires timestamptz not null,
 checked_at timestamptz,
 failed_at timestamptz
);
alter table tutor_private.renew_qa_runs enable row level security;
revoke all on tutor_private.renew_qa_runs from public,anon,authenticated,service_role;

create function tutor_private.renew_qa_tick() returns void language plpgsql set search_path='' as $$
declare r record;
begin
 if not pg_try_advisory_xact_lock(1220,6101) then return;end if;
 for r in select j.subscription from tutor_private.renew_qa_runs j
 join tutor_private.ops_testers t on t.user_id=j.tester
 join tutor_private.v57_ecpay_subscriptions s on j.subscription=s.id and s.owner_id=t.user_id
 join tutor_private.renew_qa q on q.uid=t.user_id
 join auth.users u on u.id=q.uid and u.email=q.address
 where j.expires>now() and q.expires>now() and u.email_confirmed_at is not null and u.deleted_at is null
 order by j.subscription for update of j,s,q,t,u skip locked
 loop
  begin
   perform tutor_private.renew_day(only_sid=>r.subscription);
   update tutor_private.renew_qa_runs set checked_at=now(),failed_at=null where subscription=r.subscription;
  exception when others then
   update tutor_private.renew_qa_runs set failed_at=now() where subscription=r.subscription;
   raise warning 'QA renewal failed (SQLSTATE %)',sqlstate;
  end;
 end loop;
end;$$;
revoke all on function tutor_private.renew_qa_tick() from public,anon,authenticated,service_role;
commit;
