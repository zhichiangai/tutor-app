
-- Install a public encryption key separately. No private material belongs here.
create table tutor_private.ops_backup_key(
 singleton boolean primary key default true check(singleton), pub bytea not null
);
create table tutor_private.ops_backup(
 created_at timestamptz primary key default now(), table_count int not null,
 sha256 text not null, ciphertext bytea not null
);
alter table tutor_private.ops_backup_key enable row level security;
alter table tutor_private.ops_backup enable row level security;
revoke all on tutor_private.ops_backup_key,tutor_private.ops_backup from public,anon,authenticated,service_role;
create function tutor_private.ops_snapshot() returns void language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare keydata bytea; q text; body text; n int; encrypted bytea;
begin
 perform pg_advisory_xact_lock(hashtextextended('ops_snapshot',62));
 select pub into strict keydata from tutor_private.ops_backup_key;
 if exists(select from tutor_private.ops_backup where created_at>now()-interval '20 hours') then return; end if;
 select string_agg(format('select %L n,coalesce(jsonb_agg(to_jsonb(t)),''[]''::jsonb) v from %I.%I t',
   table_schema||'.'||table_name,table_schema,table_name),' union all ' order by table_schema,table_name),count(*)
 into q,n from information_schema.tables where table_schema in ('public','tutor_private')
 and table_type='BASE TABLE' and table_name not in ('ops_backup','ops_backup_key');
 execute 'select jsonb_object_agg(n,v)::text from ('||q||') s' into body;
 encrypted:=extensions.pgp_pub_encrypt(body,keydata,'compress-algo=1,cipher-algo=aes256');
 if octet_length(encrypted)>8388608 then raise exception 'snapshot size limit'; end if;
 insert into tutor_private.ops_backup(table_count,sha256,ciphertext)
 values(n,encode(extensions.digest(body,'sha256'),'hex'),encrypted);
 -- Seven rolling daily copies only; local release archives remain independent.
 delete from tutor_private.ops_backup where created_at in
 (select created_at from tutor_private.ops_backup order by created_at desc offset 7);
end;$$;
revoke all on function tutor_private.ops_snapshot() from public,anon,authenticated,service_role;
create table tutor_private.ops_testers(
 user_id uuid primary key references auth.users on delete cascade,
 label text not null unique check(label ~ '^[A-H]$')
);
alter table tutor_private.ops_testers enable row level security;
revoke all on tutor_private.ops_testers from public,anon,authenticated,service_role;
-- Closed beta. No browser or authenticated RPC may initiate recurring payments.
revoke execute on function public.v57_start_plan_checkout(text) from public,anon,authenticated;
create table tutor_private.ops_access(
 workspace_id uuid primary key references public.workspaces on delete cascade,
 kind text not null check(kind in ('founder','trial','gift','test','education','credit','manual')),
 expires_at timestamptz, revision timestamptz not null, previous_plan text not null, previous_extra int not null
);
create table tutor_private.ops_support(
 id uuid primary key default gen_random_uuid(), actor uuid not null references auth.users on delete cascade,
 body text not null check(length(body) between 3 and 800), reply text check(length(reply) between 2 and 800),
 created_at timestamptz not null default now(),answered_at timestamptz,operator_id uuid
);
create table tutor_private.ops_announcements(
 id uuid primary key default gen_random_uuid(),body text not null check(length(body) between 2 and 500),
 created_at timestamptz not null default now(),author uuid not null, expires_at timestamptz not null
);
alter table tutor_private.ops_access enable row level security;
alter table tutor_private.ops_support enable row level security;
alter table tutor_private.ops_announcements enable row level security;
revoke all on tutor_private.ops_access,tutor_private.ops_support,tutor_private.ops_announcements from public,anon,authenticated;

create function public.ops_inbox(p_message text default null) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'login required';end if;
 if p_message is not null then
  perform pg_advisory_xact_lock(hashtextextended(u::text,61));
  if (select count(*) from tutor_private.ops_support where actor=u and created_at>now()-interval '1 hour')>=5 then
   raise exception '每小時最多送出五則'; end if;
  insert into tutor_private.ops_support(actor,body) values(u,btrim(p_message));
 end if;
 return jsonb_build_object('messages',coalesce((select jsonb_agg(x) from (
  select body,reply,created_at,answered_at from tutor_private.ops_support where actor=u order by created_at desc limit 20)x),'[]'),
 'news',coalesce((select jsonb_agg(x) from (
  select body,created_at from tutor_private.ops_announcements where expires_at>now() order by created_at desc limit 10)x),'[]'),
 'expiry',(select min(a.expires_at) from tutor_private.ops_access a join public.workspaces w on w.id=a.workspace_id where w.owner_id=u));
end;$$;
revoke all on function public.ops_inbox(text) from public,anon;
grant execute on function public.ops_inbox(text) to authenticated;

create function public.ops_manage(p_actor uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare w uuid; e public.v5_workspace_entitlements%rowtype; a tutor_private.ops_access%rowtype;
 k text:=p_data->>'kind'; days int; why text:=btrim(p_data->>'reason');
begin
 if p_actor is null then raise exception 'operator required';end if;
 if p_action='reply' then
  update tutor_private.ops_support set reply=btrim(p_data->>'body'),answered_at=now(),operator_id=p_actor
   where id=(p_data->>'id')::uuid and answered_at is null and length(btrim(p_data->>'body')) between 2 and 800;
  if not found then raise exception 'ticket changed';end if;
 elsif p_action='announce' then
  insert into tutor_private.ops_announcements(author,body,expires_at) values(p_actor,btrim(p_data->>'body'),now()+interval '7 days');
 elsif p_action='access' then
  w:=(p_data->>'workspace_id')::uuid;days:=(p_data->>'days')::int;
  select * into strict e from public.v5_workspace_entitlements where workspace_id=w for update;
  select * into a from tutor_private.ops_access where workspace_id=w;
  if e.updated_at is distinct from (p_data->>'revision')::timestamptz or a.kind='founder'
   or k is null or k='founder' or days is null or days not in (0,7,30,90,365)
   or (days=0 and k='trial') or coalesce(length(why),0) not between 10 and 500
   or exists(select 1 from tutor_private.v57_ecpay_subscriptions where workspace_id=w and status in ('active','cancel_pending'))
   then raise exception 'protected or stale grant';end if;
  perform tutor_private.v5_admin_grant_entitlement(w,p_data->>'plan',(p_data->>'extra_students')::int,p_actor::text,
   '['||k||'/'||days||'] '||left(why,465));
  insert into tutor_private.ops_access values(w,k,case when days>0 then now()+make_interval(days=>days) end,now(),
   case when a.expires_at is not null then a.previous_plan else e.plan_code end,
   case when a.expires_at is not null then a.previous_extra else e.extra_student_seats end)
   on conflict(workspace_id) do update set kind=excluded.kind,expires_at=excluded.expires_at,revision=excluded.revision,
   previous_plan=excluded.previous_plan,previous_extra=excluded.previous_extra;
 else raise exception 'unsupported';end if;
 return '{"ok":true}'::jsonb;
end;$$;
revoke all on function public.ops_manage(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.ops_manage(uuid,text,jsonb) to service_role;

create function tutor_private.ops_expire() returns void language plpgsql security definer set search_path='' as $$
declare a record;
begin
 for a in select g.* from tutor_private.ops_access g join public.v5_workspace_entitlements e using(workspace_id)
 where g.expires_at<=now() and e.updated_at=g.revision and g.kind<>'founder' for update of e,g loop
  perform tutor_private.v5_admin_grant_entitlement(a.workspace_id,a.previous_plan,a.previous_extra,'system','限期授權到期，自動還原原方案');
  delete from tutor_private.ops_access where workspace_id=a.workspace_id;
 end loop;
end;$$;
revoke all on function tutor_private.ops_expire() from public,anon,authenticated;

create function public.ops_dashboard() returns jsonb language sql security definer set search_path='' as $$
select jsonb_build_object(
 'users',(select count(*) from auth.users where deleted_at is null and id not in (select user_id from tutor_private.ops_testers)),
 'recent',(select count(*) from auth.users where deleted_at is null and id not in (select user_id from tutor_private.ops_testers) and last_sign_in_at>=now()-interval '30 days'),
 'teams',(select count(*) from public.v5_teams),
 'today',(select count(*) from public.lesson_records where lesson_date=(now() at time zone 'Asia/Taipei')::date and type in ('lesson','planned'))+
 (select count(*) from public.v5_team_lessons where (lesson_start at time zone 'Asia/Taipei')::date=(now() at time zone 'Asia/Taipei')::date and status<>'cancelled'),
 'accounts',coalesce((select jsonb_agg(x) from (select left(u.id::text,8) code,(select label from tutor_private.ops_testers where user_id=u.id) tester,
 left(u.email,1)||'•••@'||split_part(u.email,'@',2) email,u.email_confirmed_at is not null verified,
 (u.last_sign_in_at at time zone 'Asia/Taipei')::date last_seen,
 (select string_agg(distinct m.role::text,', ') from public.workspace_members m where m.user_id=u.id) roles
 from auth.users u where u.deleted_at is null order by u.created_at desc)x),'[]'),
 'access',coalesce((select jsonb_object_agg(e.workspace_id,jsonb_build_object('kind',a.kind,'expires',a.expires_at,'revision',e.updated_at))
 from public.v5_workspace_entitlements e left join tutor_private.ops_access a using(workspace_id)),'{}'),
 'orders',coalesce((select jsonb_agg(x) from (select left(s.merchant_trade_no,8) code,s.status,s.plan_code,s.amount_twd,s.created_at,
 s.last_payment_at from tutor_private.v57_ecpay_subscriptions s where not exists(select from tutor_private.ops_testers t where t.user_id=s.owner_id) order by created_at desc)x),'[]'),
 'tickets',coalesce((select jsonb_agg(x) from (select id,body,reply,created_at,answered_at from tutor_private.ops_support
 order by answered_at nulls first,created_at desc limit 100)x),'[]'),
 'audit',coalesce((select jsonb_agg(x) from (select created_at,left(workspace_id::text,8) code,before_plan,after_plan,before_extra_students,after_extra_students,
 left(operator_label,8) actor,reason from tutor_private.v5_entitlement_grant_audit order by created_at desc limit 80)x),'[]'),
 'news',coalesce((select jsonb_agg(x) from (select body,expires_at from tutor_private.ops_announcements where expires_at>now() order by created_at desc)x),'[]'),
 'backup_at',(select max(created_at) from tutor_private.ops_backup),
 'checked_at',now());
$$;
revoke all on function public.ops_dashboard() from public,anon,authenticated;
grant execute on function public.ops_dashboard() to service_role;
-- Serialize competing writes per teacher. Intervals are half-open in Taipei local time.
create index if not exists ops_teacher_team_time on public.v5_team_lessons(teacher_user_id,lesson_start);
create index if not exists ops_teacher_date on public.lesson_records(owner_id,lesson_date);
create function tutor_private.ops_busy_slot(p_teacher uuid, d date, a timestamp,b timestamp,
 personal uuid,team uuid,rule_id uuid,original date) returns boolean
 language sql volatile security definer set search_path='' as $$
 select exists(select from public.v5_team_lessons l where l.teacher_user_id=p_teacher and l.id is distinct from team
  and l.status<>'cancelled' and l.lesson_start<(b at time zone 'Asia/Taipei') and l.lesson_end>(a at time zone 'Asia/Taipei'))
 or exists(select from public.lesson_records l where l.owner_id=p_teacher and l.id is distinct from personal
  and l.type not in ('leave','moved','cancelled') and l.lesson_date=d
  and case when l.start_time ~ '^[0-2][0-9]:[0-5][0-9]$' and l.end_time ~ '^[0-2][0-9]:[0-5][0-9]$'
   then d+l.start_time::time<b and d+l.end_time::time>a else false end)
 or exists(select from public.recurring_schedules r where r.teacher_id=p_teacher and d>=r.starts_on
  and (r.id is distinct from rule_id or d is distinct from original)
  and (r.ends_on is null or d<=r.ends_on) and (r.cancelled_from is null or d<r.cancelled_from)
  and extract(isodow from d)::int=any(r.weekdays)
  and ((date_trunc('week',d::timestamp)::date-date_trunc('week',r.starts_on::timestamp)::date)/7)%r.every_weeks=0
  and d+r.start_time::time<b and d+r.end_time::time>a
  and not exists(select from public.schedule_exceptions e where e.schedule_id=r.id and e.original_date=d)
  and not exists(select from public.lesson_records l where l.schedule_id=r.id and l.scheduled_date=d))
$$;
revoke all on function tutor_private.ops_busy_slot(uuid,date,timestamp,timestamp,uuid,uuid,uuid,date) from public,anon,authenticated;
create function tutor_private.ops_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare u uuid; a timestamp; b timestamp; d date; personal uuid; team uuid; rule_id uuid; original date; last_day date;
begin
 if tg_table_name='v5_team_lessons' then
  if new.status='cancelled' then return new;end if;
  if tg_op='UPDATE' and old.status<>'cancelled' and (old.teacher_user_id,old.lesson_start,old.lesson_end) is not distinct from
    (new.teacher_user_id,new.lesson_start,new.lesson_end) then return new;end if;
  u:=new.teacher_user_id;team:=new.id;a:=new.lesson_start at time zone 'Asia/Taipei';b:=new.lesson_end at time zone 'Asia/Taipei';
 elsif tg_table_name='lesson_records' then
  if new.type in ('leave','moved','cancelled') or nullif(new.start_time,'') is null or nullif(new.end_time,'') is null then return new;end if;
  if tg_op='UPDATE' and old.type not in ('leave','moved','cancelled') and (old.owner_id,old.lesson_date,old.start_time,old.end_time)
    is not distinct from (new.owner_id,new.lesson_date,new.start_time,new.end_time) then return new;end if;
  u:=new.owner_id;personal:=new.id;rule_id:=new.schedule_id;original:=new.scheduled_date;
  a:=new.lesson_date+new.start_time::time;b:=new.lesson_date+new.end_time::time;
 else
  u:=new.teacher_id;rule_id:=new.id;
  if tg_op='UPDATE' and (old.teacher_id,old.starts_on,old.weekdays,old.every_weeks,old.start_time,old.end_time)
   is not distinct from (new.teacher_id,new.starts_on,new.weekdays,new.every_weeks,new.start_time,new.end_time)
   and coalesce(new.ends_on,'infinity')<=coalesce(old.ends_on,'infinity')
   and coalesce(new.cancelled_from,'infinity')<=coalesce(old.cancelled_from,'infinity') then return new;end if;
 end if;
 if u is null then return new;end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,42034));
 if tg_table_name='recurring_schedules' then
  -- The v34 triggers handle personal overlaps. Check team dates too.
  last_day:=least(new.ends_on,new.cancelled_from-1,'infinity'::date);
  for d in
   select distinct g::date from public.v5_team_lessons l cross join lateral generate_series(
     greatest((l.lesson_start at time zone 'Asia/Taipei')::date,new.starts_on)::timestamp,
     least((l.lesson_end at time zone 'Asia/Taipei')::date,last_day)::timestamp,interval '1 day') g
    where l.teacher_user_id=u and l.status<>'cancelled' and l.lesson_end>=new.starts_on::timestamp at time zone 'Asia/Taipei'
  loop
   if extract(isodow from d)::int=any(new.weekdays) and
     ((date_trunc('week',d::timestamp)::date-date_trunc('week',new.starts_on::timestamp)::date)/7)%new.every_weeks=0
     and not exists(select from public.schedule_exceptions e where e.schedule_id=rule_id and e.original_date=d)
     and not exists(select from public.lesson_records l where l.schedule_id=rule_id and l.scheduled_date=d)
     and tutor_private.ops_busy_slot(u,d,d+new.start_time::time,d+new.end_time::time,null,null,rule_id,d)
    then raise exception '老師已有其他課程，請改選時段' using errcode='23P01';end if;
  end loop;
 else
  if b<=a then raise exception '結束時間需晚於開始時間';end if;
  for d in select g::date from generate_series(a::date::timestamp,b::date::timestamp,interval '1 day') g loop
   if tutor_private.ops_busy_slot(u,d,a,b,personal,team,rule_id,original)
    then raise exception '老師已有其他課程，請改選時段' using errcode='23P01';end if;
  end loop;
 end if;
 return new;
end;$$;
revoke all on function tutor_private.ops_guard() from public,anon,authenticated;
create trigger ops_guard after insert or update on public.lesson_records for each row execute function tutor_private.ops_guard();
create trigger ops_guard after insert or update on public.v5_team_lessons for each row execute function tutor_private.ops_guard();
create trigger ops_guard after insert or update on public.recurring_schedules for each row execute function tutor_private.ops_guard();
