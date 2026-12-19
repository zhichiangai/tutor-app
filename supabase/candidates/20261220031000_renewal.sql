-- Isolated until recurring payment reconciliation and provider cancellation are approved.
begin;
create table tutor_private.renewal_receipts(
 trade text primary key check(length(trade) between 1 and 64),
 subscription uuid not null references tutor_private.v57_ecpay_subscriptions,
 paid_on date not null, received timestamptz not null default now(),
 unique(subscription,paid_on)
);
create table tutor_private.renewal_notices(
 subscription uuid not null references tutor_private.v57_ecpay_subscriptions,
 due date not null, milestone int not null check(milestone in (1,3,7,30,60)),
 state text not null default 'queued' check(state in ('queued','sending','sent','review','obsolete')),
 created timestamptz not null default now(),
 attempt uuid unique, claimed_at timestamptz, attempts int not null default 0,
 retry_at timestamptz not null default now(),
 primary key(subscription,due,milestone)
);
alter table tutor_private.renewal_receipts enable row level security;
alter table tutor_private.renewal_notices enable row level security;
revoke all on tutor_private.renewal_receipts,tutor_private.renewal_notices from public,anon,authenticated;
-- Reconciliation input must be verified by the provider adapter, never a browser.
create function tutor_private.renew_paid(sid uuid, tx text, amount int, paid date)
returns boolean language plpgsql set search_path='' as $$
declare s tutor_private.v57_ecpay_subscriptions%rowtype;
begin
 select * into strict s from tutor_private.v57_ecpay_subscriptions where id=sid for update;
 if s.status<>'active' or amount is distinct from s.amount_twd or paid is null
 or paid>(now() at time zone 'Asia/Taipei')::date or s.last_payment_at is null
 then raise exception 'unverified payment';end if;
 if exists(select from tutor_private.renewal_receipts where trade=tx and subscription=sid and paid_on=paid) then return false;end if;
 if paid <= (s.last_payment_at at time zone 'Asia/Taipei')::date or tx=s.last_trade_no then return false;end if;
 insert into tutor_private.renewal_receipts(trade,subscription,paid_on) values(tx,sid,paid);
 update tutor_private.v57_ecpay_subscriptions set last_payment_at=paid::timestamp at time zone 'Asia/Taipei',
 last_trade_no=tx,updated_at=clock_timestamp() where id=sid;
 update tutor_private.renewal_notices set state='obsolete' where subscription=sid and state='queued';
 return true;
end;$$;
create view tutor_private.renew_eligible as
 select s.id,s.workspace_id,s.plan_code,s.owner_id,
   ((s.last_payment_at at time zone 'Asia/Taipei')+interval '1 month')::date due
   from tutor_private.v57_ecpay_subscriptions s
   join public.workspaces w on w.id=s.workspace_id and w.owner_id=s.owner_id
   join public.v5_workspace_entitlements e on e.workspace_id=w.id and e.plan_code=s.plan_code
   join public.profiles p on p.id=w.owner_id
   where s.status='active' and s.last_payment_at is not null
   and ((s.plan_code='pro' and 'teacher'=any(p.enabled_roles)) or
    (s.plan_code='team' and exists(select from public.v5_team_governance g where g.workspace_id=w.id and g.manager_user_id=s.owner_id)))
   and not exists(select from tutor_private.ops_access a where a.workspace_id=w.id)
   and not exists(select from tutor_private.v57_ecpay_subscriptions b where b.workspace_id=w.id and b.id<>s.id and b.status in ('active','cancel_pending'));
revoke all on tutor_private.renew_eligible from public,anon,authenticated;

create function tutor_private.renew_day(today date default (now() at time zone 'Asia/Taipei')::date, only_sid uuid default null)
returns void language plpgsql set search_path='' as $$
declare r record; age int;
begin
 if only_sid is null then perform tutor_private.ops_expire();end if;
 update tutor_private.renewal_notices set state='review'
 where (only_sid is null or subscription=only_sid) and state='sending' and claimed_at<now()-interval '15 minutes';
 update tutor_private.renewal_notices n set state='obsolete' where (only_sid is null or subscription=only_sid) and state='queued' and
 (due+milestone<today or not exists(select from tutor_private.renew_eligible e where e.id=n.subscription and e.due=n.due));
 for r in select * from tutor_private.renew_eligible where only_sid is null or id=only_sid order by id for update
 loop
  age:=today-r.due;
  if age in (1,3,7,30,60) then
   insert into tutor_private.renewal_notices(subscription,due,milestone) values(r.id,r.due,age) on conflict do nothing;
  elsif age>60 then
   perform tutor_private.v5_admin_grant_entitlement(r.workspace_id,'free',0,'system','訂閱寬限六十日已結束，保留資料');
   -- Provider cancellation still needs an acknowledged response.
   update tutor_private.v57_ecpay_subscriptions set status='cancel_pending',updated_at=now() where id=r.id;
  end if;
 end loop;
end;$$;
-- Empty by default. Only explicitly approved QA accounts with matching addresses.
create table tutor_private.renew_qa(
 uid uuid primary key references auth.users on delete cascade,
 address text not null unique, expires timestamptz not null
);
alter table tutor_private.renew_qa enable row level security;
revoke all on tutor_private.renew_qa from public,anon,authenticated;
create view tutor_private.renew_verified as
 select e.id,e.due,u.email from tutor_private.renew_eligible e
 join auth.users u on u.id=e.owner_id
 join tutor_private.renew_qa q on q.uid=u.id and q.address=u.email and q.expires>now()
 where u.email_confirmed_at is not null and u.deleted_at is null
 and u.email ~ '^[^[:space:],;@<>]+@[^[:space:],;@<>]+$';
revoke all on tutor_private.renew_verified from public,anon,authenticated;
create function tutor_private.renew_claim(today date default (now() at time zone 'Asia/Taipei')::date)
returns jsonb language sql set search_path='' as $$
 with pick as (
  select n.subscription,n.due,n.milestone,e.email
  from tutor_private.renewal_notices n
  join tutor_private.renew_verified e on e.id=n.subscription and e.due=n.due
  where n.state='queued' and n.retry_at<=now() and n.due+n.milestone=today
  order by n.created,n.subscription limit 1 for update of n,e skip locked
 )
 update tutor_private.renewal_notices n set state='sending',attempt=gen_random_uuid(),
   attempts=attempts+1,claimed_at=now()
 from pick p where (n.subscription,n.due,n.milestone)=(p.subscription,p.due,p.milestone)
 returning jsonb_build_object('attempt',n.attempt,'recipient',p.email,'day',n.milestone,'free_on',n.due+61);
$$;
-- Only a confirmed pre-send rejection may be retried. Ambiguous delivery requires review.
create function tutor_private.renew_ack(ticket uuid,outcome text)
returns boolean language plpgsql set search_path='' as $$
begin
 update tutor_private.renewal_notices
 set state=case when outcome='sent' then 'sent'
                when outcome='not_started' and attempts<3 then 'queued' else 'review' end,
     retry_at=now()+interval '10 minutes'*attempts
 where attempt=ticket and state='sending';
 return found;
end;$$;
revoke all on function tutor_private.renew_claim(date),tutor_private.renew_ack(uuid,text) from public,anon,authenticated;
revoke all on function tutor_private.renew_day(date,uuid),tutor_private.renew_paid(uuid,text,int,date) from public,anon,authenticated,service_role;
create function public.renew_qa_exchange(action text,ticket uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'Asia/Taipei')::date;
begin
 if action='claim' and ticket is null then
  return tutor_private.renew_claim(today);
 elsif action='check' and ticket is not null then
  return (select jsonb_build_object('recipient',e.email) from tutor_private.renewal_notices n
    join tutor_private.renew_verified e on n.subscription=e.id and n.due=e.due
    where n.attempt=ticket and n.state='sending' and n.due+n.milestone=today
      and n.claimed_at>now()-interval '5 minutes');
 elsif action in ('sent','unknown','not_started') and ticket is not null then
  return to_jsonb(tutor_private.renew_ack(ticket,action));
 end if;
 raise exception 'invalid mail request';
end;$$;
revoke all on function public.renew_qa_exchange(text,uuid) from public,anon,authenticated;
grant execute on function public.renew_qa_exchange(text,uuid) to service_role;
commit;
