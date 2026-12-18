-- Operations console v2. All writes except the account's own inbox go through the operator endpoint.
create table tutor_private.center_log(
 id bigint generated always as identity primary key, at timestamptz not null default now(),
 actor uuid not null, event text not null, target text not null, detail jsonb not null default '{}',
 scope text not null check(scope in ('live','test','global'))
);
create table tutor_private.center_cost(
 id uuid primary key default gen_random_uuid(), month date not null, category text not null,
 amount integer not null check(amount between 0 and 100000000), unique(month,category)
);
create table tutor_private.center_read(
 notice uuid references tutor_private.ops_announcements on delete cascade,
 who uuid references auth.users on delete cascade, seen_at timestamptz not null default now(),primary key(notice,who)
);
alter table tutor_private.center_log enable row level security;
alter table tutor_private.center_cost enable row level security;
alter table tutor_private.center_read enable row level security;
revoke all on tutor_private.center_log,tutor_private.center_read,tutor_private.center_cost from public,anon,authenticated;
alter table tutor_private.ops_support add column stage text not null default 'open' check(stage in ('open','working','waiting','done')),
 add column topic text not null default '其他', add column context text, add column memo text;
update tutor_private.ops_support set stage='done' where answered_at is not null;
alter table tutor_private.ops_announcements add column title text not null default '平台公告',
 add column audience text not null default 'all', add column starts_at timestamptz not null default now(),
 add column draft boolean not null default false,add column withdrawn boolean not null default false;
update tutor_private.ops_announcements set starts_at=created_at;
create index center_support_actor on tutor_private.ops_support(actor,created_at desc);
create index center_log_activity on tutor_private.center_log(at desc);
create function tutor_private.center_scope(u uuid) returns text language sql stable security definer set search_path='' as $$
 select case when exists(select from tutor_private.ops_testers where user_id=u) then 'test' else 'live' end
$$;
create function tutor_private.center_space(w uuid) returns text language sql stable security definer set search_path='' as $$
 select case when a.kind='test' then 'test' else tutor_private.center_scope(s.owner_id) end
 from public.workspaces s left join tutor_private.ops_access a on a.workspace_id=s.id where s.id=w
$$;
revoke all on function tutor_private.center_scope(uuid),tutor_private.center_space(uuid) from public,anon,authenticated;
create function public.center_inbox(p_body text default null,p_topic text default '其他',p_context text default null,p_seen uuid default null)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); notices jsonb; rolelist text[];
begin
 if u is null then raise exception 'login required'; end if;
 if p_body is not null then
  perform pg_advisory_xact_lock(hashtextextended(u::text,61));
  if (select count(*) from tutor_private.ops_support where actor=u and created_at>now()-interval '1 hour')>=5 then
   raise exception '每小時最多五則';end if;
  insert into tutor_private.ops_support(actor,body,topic,context) values(u,btrim(p_body),left(p_topic,20),left(p_context,100));
 end if;
 select enabled_roles into rolelist from public.profiles where id=u;
 select coalesce(jsonb_agg(n),'[]') into notices from (
  select a.id,a.title,a.body,a.starts_at,a.expires_at,exists(select from tutor_private.center_read r where r.notice=a.id and r.who=u) seen
  from tutor_private.ops_announcements a where not a.draft and not a.withdrawn and now()>=a.starts_at and now()<a.expires_at
   and (a.audience='all' or (a.audience='test' and tutor_private.center_scope(u)='test')
    or (a.audience in ('teacher','student','parent') and a.audience=any(rolelist))
    or (a.audience='manager' and exists(select from public.v5_team_governance g where g.manager_user_id=u)))
  order by a.starts_at desc limit 30)n;
 if p_seen is not null and notices @> jsonb_build_array(jsonb_build_object('id',p_seen)) then
  insert into tutor_private.center_read(notice,who) values(p_seen,u) on conflict do nothing;
 end if;
 return jsonb_build_object('news',notices,'expiry',(select min(a.expires_at) from tutor_private.ops_access a join public.workspaces w on w.id=a.workspace_id where w.owner_id=u),
 'messages',coalesce((select jsonb_agg(x) from (select topic,body,reply,stage,created_at,answered_at from tutor_private.ops_support where actor=u order by created_at desc limit 30)x),'[]'));
end;$$;
create or replace function public.ops_inbox(p_message text default null) returns jsonb language sql security definer set search_path='' as $$
 select public.center_inbox(p_message)
$$;
revoke all on function public.center_inbox(text,text,text,uuid) from public,anon;
grant execute on function public.center_inbox(text,text,text,uuid) to authenticated;

create function public.center_action(p_actor uuid,p_action text,p_data jsonb) returns boolean language plpgsql security definer set search_path='' as $$
declare ref text:=coalesce(p_data->>'id','platform'); area text:='global'; details jsonb:='{}';
 t tutor_private.ops_support%rowtype; k text:=p_data->>'category'; m date; amt integer; n tutor_private.ops_announcements%rowtype;
begin
 if p_actor is null or length(p_data::text)>10000 then raise exception 'invalid operation';end if;
 if p_action='cost' then
  m:=(p_data->>'month'||'-01')::date;amt:=(p_data->>'amount')::int;
  if k not in ('主機','資料庫','網域','手續費','其他') or m is null or m not between '2020-01-01' and '2100-01-01' then raise exception 'invalid cost';end if;
  ref:=m::text||' '||k;
  perform pg_advisory_xact_lock(hashtextextended(ref,77));
  if (select amount from tutor_private.center_cost where month=m and category=k) is distinct from (p_data->>'before')::int then raise exception 'stale';end if;
  insert into tutor_private.center_cost(month,category,amount) values(m,k,amt) on conflict(month,category) do update set amount=excluded.amount;
  details:=jsonb_build_object('before',p_data->'before','amount',amt);
 elsif p_action='ticket' then
  select * into strict t from tutor_private.ops_support where id=ref::uuid for update;
  if t.stage is distinct from p_data->>'before' then raise exception 'stale';end if;
  area:=tutor_private.center_scope(t.actor);
  update tutor_private.ops_support set stage=p_data->>'stage',memo=left(p_data->>'memo',500),
    reply=coalesce(nullif(btrim(p_data->>'reply'),''),reply),operator_id=p_actor,
    answered_at=case when nullif(btrim(p_data->>'reply'),'') is not null then now() else answered_at end where id=t.id;
  details:=jsonb_build_object('from',t.stage,'to',p_data->>'stage');
 elsif p_action='notice' then
  if coalesce(length(btrim(p_data->>'title')),0) not between 1 and 80 or p_data->>'audience' not in ('test','all','teacher','student','parent','manager')
    or (p_data->>'expires')::timestamptz<=(p_data->>'starts')::timestamptz then raise exception 'invalid notice';end if;
  insert into tutor_private.ops_announcements(author,title,body,audience,starts_at,expires_at,draft)
   values(p_actor,btrim(p_data->>'title'),btrim(p_data->>'body'),p_data->>'audience',(p_data->>'starts')::timestamptz,
   (p_data->>'expires')::timestamptz,(p_data->>'draft')::boolean) returning * into n;
  ref:=n.id::text;details:=jsonb_build_object('audience',n.audience,'draft',n.draft);
  if n.audience='test' then area:='test';end if;
 elsif p_action in ('publish','withdraw') then
  select * into strict n from tutor_private.ops_announcements where id=ref::uuid and not withdrawn for update;
  if p_action='publish' and (not n.draft or n.expires_at<=now()) then raise exception 'unavailable';end if;
  update tutor_private.ops_announcements set draft=false,withdrawn=p_action='withdraw' where id=n.id;
  if n.audience='test' then area:='test';end if;
 elsif p_action='note' then
  select tutor_private.center_scope(id) into strict area from auth.users where id=ref::uuid;
  if coalesce(length(btrim(p_data->>'body')),0) not between 2 and 500 then raise exception 'invalid note';end if;
  details:=jsonb_build_object('note',p_data->>'body');
 elsif p_action='proposal' then
  if p_data->>'plan' not in ('pro','team') or (p_data->>'monthly')::int not between 1 and 999999 or (p_data->>'yearly')::int not between 1 and 9999999
    or (p_data->>'seats')::int not between 1 and 100000 then raise exception 'invalid price';end if;
  details:=jsonb_build_object('plan',p_data->>'plan','monthly',(p_data->>'monthly')::int,'yearly',(p_data->>'yearly')::int,
    'seats',(p_data->>'seats')::int,'effective',(p_data->>'effective')::date);
 else raise exception 'unknown action';end if;
 insert into tutor_private.center_log(actor,event,target,detail,scope) values(p_actor,p_action,ref,details,area);
 return true;
end;$$;
revoke all on function public.center_action(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.center_action(uuid,text,jsonb) to service_role;
create function public.center_data(p_scope text) returns jsonb language plpgsql stable security definer set search_path='' set timezone='Asia/Taipei' as $$
declare result jsonb;
begin
 if p_scope is null or p_scope not in ('live','test','all') then raise exception 'invalid scope';end if;
 with users as materialized (
  select u.id,u.email,u.created_at,u.last_sign_in_at,u.email_confirmed_at,p.enabled_roles,p.roles_configured,p.last_role,t.label,
   u.banned_until>now() as paused
  from auth.users u left join public.profiles p on u.id=p.id left join tutor_private.ops_testers t on u.id=t.user_id
  where u.deleted_at is null and (p_scope='all' or tutor_private.center_scope(u.id)=p_scope)
 ), spaces as materialized (
  select w.id,w.owner_id,w.name,w.created_at,e.plan_code,e.updated_at,a.expires_at,a.kind,a.previous_plan,t.id team,g.manager_user_id manager,
  tutor_private.center_space(w.id) area
  from public.workspaces w join public.v5_workspace_entitlements e on w.id=e.workspace_id
  left join tutor_private.ops_access a on a.workspace_id=w.id left join public.v5_teams t on t.anchor_workspace_id=w.id left join public.v5_team_governance g on g.workspace_id=w.id
  where p_scope='all' or tutor_private.center_space(w.id)=p_scope
 ), courses as (
  select l.lesson_date d,l.type state,l.owner_id teacher,false virtual from public.lesson_records l join spaces s on s.id=l.workspace_id
  left join public.students st on l.student_id=st.id
  where l.lesson_date between current_date-89 and current_date+7 and (p_scope<>'live' or not coalesce(st.is_qa,false))
  union all
  select l.lesson_start::date,case l.status when 'completed' then 'lesson' when 'scheduled' then 'planned' else 'cancelled' end,l.teacher_user_id,false
    from public.v5_team_lessons l join spaces s on s.team=l.team_id where l.lesson_start::date between current_date-89 and current_date+7
  union all
  select case when ex.action='reschedule' then ex.moved_to else days.d end,
    case when ex.action in ('student_leave','teacher_leave') then 'leave' else 'planned' end,r.teacher_id,true
  from public.recurring_schedules r join spaces s on s.id=r.workspace_id join public.students st on st.id=r.student_id
  cross join lateral (select current_date+i d from generate_series(-89,7) i
   union select original_date from public.schedule_exceptions where schedule_id=r.id and moved_to between current_date-89 and current_date+7) days
  left join public.schedule_exceptions ex on ex.schedule_id=r.id and ex.original_date=days.d
  where days.d>=r.starts_on and (r.cancelled_from is null or days.d<r.cancelled_from) and (r.ends_on is null or days.d<=r.ends_on)
   and extract(isodow from days.d)::int=any(r.weekdays)
   and ((date_trunc('week',days.d::timestamp)::date-date_trunc('week',r.starts_on::timestamp)::date)/7)%r.every_weeks=0
   and not st.is_archived and (p_scope<>'live' or not st.is_qa)
   and not exists(select from public.lesson_records l where l.schedule_id=r.id and l.scheduled_date=days.d)
 ), daily as (
  select d,count(*) filter(where state='planned') planned,count(*) filter(where state='lesson') done,
  count(*) filter(where state='leave') absent,count(*) filter(where state='cancelled') cancelled,
  count(*) filter(where state='planned' and virtual) recurring,count(distinct teacher) filter(where state in ('lesson','planned')) teachers
  from courses where d between current_date-89 and current_date+7 group by 1
 ), accounts as (
  select u.id,left(u.id::text,8) code,u.label tester,left(u.email,1)||'•••@'||split_part(u.email,'@',2) email,
    u.email_confirmed_at is not null verified,u.created_at joined,u.last_sign_in_at last_seen,u.enabled_roles roles,
    u.roles_configured configured,u.last_role,u.paused,
    array(select id from spaces w where w.owner_id=u.id) owned,
    array(select distinct s.id from spaces s join public.v5_team_roster m on m.workspace_id=s.id where m.user_id=u.id) roster,
    array(select distinct s.id from spaces s join public.students st on st.workspace_id=s.id join public.student_links l on l.student_id=st.id where l.user_id=u.id and (p_scope<>'live' or not st.is_qa)
      union select s.id from spaces s join tutor_private.v5_team_student_auth_links l on l.team_id=s.team where l.auth_user_id=u.id and l.revoked_at is null) learning,
    array(select distinct s.id from spaces s join public.student_guardians g on g.workspace_id=s.id where g.guardian_id=u.id) family,
    (select count(*) from tutor_private.v5_team_student_auth_invitations i join spaces s on s.team=i.team_id where lower(i.recipient_email)=lower(u.email) and revoked_at is null and accepted_at is null and i.expires_at>now()) pending,
    (select count(*) from tutor_private.v5_team_student_auth_invitations i join spaces s on s.team=i.team_id where lower(i.recipient_email)=lower(u.email) and revoked_at is null and accepted_at is null and i.expires_at<=now()) expired,
    (select count(*) from public.students st join spaces s on s.id=st.workspace_id where st.teacher_id=u.id and not st.is_archived and (p_scope<>'live' or not st.is_qa)) students,
    exists(select from public.lesson_records lr join spaces s on s.id=lr.workspace_id where lr.owner_id=u.id and lr.type='lesson') or
     exists(select from public.v5_team_lessons tl join spaces s on s.team=tl.team_id where tl.teacher_user_id=u.id and tl.status='completed') taught
  from users u
 ), log_rows as (
   select at,event,left(actor::text,8) actor,target,detail from tutor_private.center_log
    where p_scope='all' or scope=p_scope or (scope='global' and p_scope='live')
   union all select a.created_at,'grant',left(a.operator_label,8),a.workspace_id::text,
    jsonb_build_object('from',a.before_plan,'to',a.after_plan,'before',a.before_extra_students,'amount',a.after_extra_students,'reason',a.reason)
    from tutor_private.v5_entitlement_grant_audit a join spaces s on s.id=a.workspace_id
   union all select a.created_at,'qa',left(a.operator_user_id::text,8),a.workspace_id::text,jsonb_build_object('amount',a.released_count,'reason',a.reason)
    from tutor_private.v5_qa_seat_release_audit a join spaces s on s.id=a.workspace_id
 )
 select jsonb_build_object('scope',p_scope,'date',current_date,'checked_at',now(),
 'accounts',coalesce((select jsonb_agg(a order by joined desc) from accounts a),'[]'),
 'calendar',coalesce((select jsonb_agg(d order by d.d) from daily d),'[]'),
 'workspaces',coalesce((select jsonb_agg(v||jsonb_build_object('owner',s.owner_id,'kind',s.kind,'expires',s.expires_at,'revision',s.updated_at,'area',s.area,
 'team',s.team,'manager',s.manager,'prior',s.previous_plan,'created',s.created_at,'projects',(select count(*) from public.v5_team_projects p where p.workspace_id=s.id and p.status='active')))
 from jsonb_array_elements(public.v5_admin_snapshot()) v join spaces s on s.id=(v->>'workspace_id')::uuid),'[]'),
 'orders',coalesce((select jsonb_agg(o) from (select left(b.merchant_trade_no,8) code,b.workspace_id,b.plan_code,b.amount_twd,b.status,b.created_at,b.last_payment_at
 from tutor_private.v57_ecpay_subscriptions b join spaces s on s.id=b.workspace_id where p_scope='all' or tutor_private.center_scope(b.owner_id)=p_scope order by b.created_at desc)o),'[]'),
 'tickets',coalesce((select jsonb_agg(t) from (select t.* from tutor_private.ops_support t join users u on t.actor=u.id order by t.created_at desc)t),'[]'),
 'news',coalesce((select jsonb_agg(n) from (select a.*,(select count(*) from tutor_private.center_read r where notice=a.id) readers from tutor_private.ops_announcements a
 where p_scope='all' or (a.audience='test')=(p_scope='test') order by created_at desc)n),'[]'),
 'costs',coalesce((select jsonb_agg(c) from tutor_private.center_cost c where p_scope<>'test'),'[]'),
 'audit',coalesce((select jsonb_agg(l) from (select * from log_rows order by at desc limit 500)l),'[]'),
 'backups',coalesce((select jsonb_agg(b) from (select created_at,table_count,octet_length(ciphertext) bytes,left(sha256,12) fingerprint from tutor_private.ops_backup order by created_at desc)b),'[]')
 ) into result;
 return result;
end;$$;
revoke all on function public.center_data(text) from public,anon,authenticated;
grant execute on function public.center_data(text) to service_role;
create function public.center_health() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from tutor_private.ops_backup where created_at>now()-interval '36 hours' and octet_length(ciphertext)>0)
 and not has_function_privilege('authenticated','public.v57_start_plan_checkout(text)','execute')
$$;
revoke all on function public.center_health() from public,anon,authenticated;
grant execute on function public.center_health() to service_role;
