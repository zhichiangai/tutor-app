begin;
-- One private thread per introduction. Public directories remain disabled.
create table tutor_private.trial_room(
 id uuid primary key default gen_random_uuid(),
 learner uuid references auth.users on delete set null, maker uuid not null references auth.users on delete cascade,
 teacher uuid references auth.users on delete cascade, family uuid references auth.users on delete cascade,
 persona text check(persona in ('student','parent')), workspace uuid, staff uuid,
 code text unique, expires timestamptz not null default now()+interval '72 hours',
 topic text not null, area text not null, minutes int not null, buffer int not null,
 fee integer not null, travel integer not null, stage text not null default 'ask',
 options timestamptz[] not null default '{}', proposer uuid, pick timestamptz, held_until timestamptz,
 booked timestamptz, place text, progress text, regular jsonb, converted uuid,
 created timestamptz not null default now(), touched timestamptz not null default now(),
 version int not null default 1, first_reply timestamptz,
 check(teacher is distinct from family and (maker=teacher or maker=family or maker=learner)),
 check(length(topic) between 1 and 32 and length(area) between 1 and 32 and minutes between 30 and 180 and buffer between 0 and 120),
 check(fee between 0 and 100000 and travel between 0 and 10000)
);
create index trial_calendar on tutor_private.trial_room(teacher,booked);
create index trial_family on tutor_private.trial_room(family,touched);
create index trial_team on tutor_private.trial_room(workspace,staff);
create table tutor_private.trial_post(
 id uuid primary key default gen_random_uuid(), room uuid not null references tutor_private.trial_room on delete cascade,
 author uuid not null, body text not null check(length(body) between 1 and 500),
 kind text not null, sent timestamptz not null default clock_timestamp()
);
create index trial_chronology on tutor_private.trial_post(room,sent);
create table tutor_private.trial_party(
 room uuid references tutor_private.trial_room on delete cascade, actor uuid, seen timestamptz, contact jsonb,
 primary key(room,actor)
);
create table tutor_private.trial_safety(
 actor uuid references auth.users on delete cascade, target uuid references auth.users on delete cascade,
 blocked boolean default false, complaint text, changed timestamptz default now(),primary key(actor,target)
);
create table tutor_private.trial_pref(
 actor uuid primary key references auth.users on delete cascade,
 handle text unique, reminders boolean default true, mail boolean default false
);
do $$declare t text;begin
 foreach t in array array['trial_room','trial_post','trial_party','trial_safety','trial_pref'] loop
 execute format('alter table tutor_private.%I enable row level security',t);
 execute format('revoke all on tutor_private.%I from public,anon,authenticated,service_role',t);
 end loop;
end$$;

create function tutor_private.trial_member(w uuid,u uuid,boss boolean) returns boolean
language sql stable set search_path='' as $$
 select exists(select from public.v5_team_governance g join public.v5_workspace_entitlements e using(workspace_id)
 join public.v5_team_roster r using(workspace_id) where g.workspace_id=w and e.plan_code='team' and r.user_id=u
 and (not boss or g.manager_user_id=u))
$$;
create function tutor_private.trial_blocked(a uuid,b uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from tutor_private.trial_safety s where s.blocked and ((actor=a and target=b) or (actor=b and target=a)))
$$;
create function tutor_private.trial_phase(r tutor_private.trial_room) returns text language sql stable set search_path='' as $$
 select case when r.stage in ('cancel','decline','closed','absent','joined','done','enroll') then r.stage
 when r.stage='pick' and r.held_until<=now() or r.stage in ('offer','ask') and r.expires<=now() then
 case when r.booked is not null then 'booked' else 'expired' end else r.stage end
$$;
create function tutor_private.trial_guard(person uuid,s timestamptz,e timestamptz,skip uuid,gap int)
returns void language plpgsql set search_path='' as $$
begin
 if person is null then return;end if;
 perform pg_advisory_xact_lock(hashtext('trial-calendar'),hashtext(person::text));
 if exists(select from tutor_private.trial_room x cross join lateral
  (values(x.booked),(case when x.held_until>now() then x.pick end)) z(t)
  where x.id is distinct from skip and x.stage in ('pick','booked','offer')
  and (person=coalesce(x.staff,x.teacher) or (person=x.learner or person=x.family and x.persona='student'))
  and z.t<e+make_interval(mins=>greatest(x.buffer,gap))
  and z.t+make_interval(mins=>x.minutes+greatest(x.buffer,gap))>s) then raise exception 'trial conflict';end if;
end$$;
create function tutor_private.trial_available(r tutor_private.trial_room,beginning timestamptz)
returns void language plpgsql set search_path='' as $$
declare person uuid; a timestamp; b timestamp; d date; finish timestamptz:=beginning+make_interval(mins=>r.minutes);
begin
 if beginning is null or beginning<=now() or beginning>now()+interval '180 days'
 or (beginning at time zone 'Asia/Taipei')::date<>(finish at time zone 'Asia/Taipei')::date then raise exception 'bad time';end if;
 a:=(beginning-make_interval(mins=>r.buffer)) at time zone 'Asia/Taipei';
 b:=(finish+make_interval(mins=>r.buffer)) at time zone 'Asia/Taipei';
 foreach person in array array[coalesce(r.staff,r.teacher),r.learner,case when r.persona='student' then r.family end] loop
  if person is null then continue;end if;
  perform tutor_private.trial_guard(person,beginning,finish,r.id,r.buffer);
  d:=a::date;
  while d<=b::date loop
   if tutor_private.slot_busy(person,d,greatest(a,d::timestamp)::time,least(b,d+time '23:59:59')::time) then raise exception 'trial conflict';end if;
   d:=d+1;
  end loop;
 end loop;
end$$;
create function tutor_private.trial_calendar_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='lesson_records' then
  if new.type='planned' and new.start_time~'^[0-2][0-9]:[0-5][0-9]$' and new.end_time~'^[0-2][0-9]:[0-5][0-9]$' then
   perform tutor_private.trial_guard(new.owner_id,(new.lesson_date+new.start_time::time) at time zone 'Asia/Taipei',
    (new.lesson_date+new.end_time::time) at time zone 'Asia/Taipei',null,0);
  end if;
 elsif new.status='scheduled' then perform tutor_private.trial_guard(new.teacher_user_id,new.lesson_start,new.lesson_end,null,0);
 end if;
 return new;
end$$;
create trigger trial_personal before insert or update of lesson_date,start_time,end_time,owner_id,type on public.lesson_records for each row execute function tutor_private.trial_calendar_guard();
create trigger trial_team before insert or update of lesson_start,lesson_end,teacher_user_id,status on public.v5_team_lessons for each row execute function tutor_private.trial_calendar_guard();
revoke all on function tutor_private.trial_member(uuid,uuid,boolean),tutor_private.trial_blocked(uuid,uuid),
 tutor_private.trial_phase(tutor_private.trial_room),tutor_private.trial_guard(uuid,timestamptz,timestamptz,uuid,int),
 tutor_private.trial_available(tutor_private.trial_room,timestamptz),tutor_private.trial_calendar_guard() from public,anon,authenticated,service_role;

-- The opaque, expiring fragment discloses no contact details, pricing or participants.
create function public.trial_preview(code_input text) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('topic',r.topic,'area',r.area,'minutes',r.minutes,'slots',r.options,'until',r.expires,
  'role',case when r.teacher is null then 'teacher' when r.family is not null then 'guardian' else 'family' end)
 from tutor_private.trial_room r where r.code=encode(extensions.digest(lower(code_input),'sha256'),'hex')
 and code_input~'^[0-9a-fA-F]{32}$' and r.expires>now() and r.stage in ('ask','offer')
 and (r.workspace is null or tutor_private.trial_member(r.workspace,r.teacher,true))
$$;
revoke all on function public.trial_preview(text) from public;
grant execute on function public.trial_preview(text) to anon,authenticated;

create function public.trial_contact_enabled(brand text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from tutor_private.teacher_pages a join tutor_private.trial_pref f on f.actor=a.owner_id
  where 't:'||a.slug=brand and a.published and f.handle is not null)
 or exists(select from public.v5_team_governance g join tutor_private.trial_pref f on f.actor=g.manager_user_id
  where 's:'||(g.studio->>'slug')=brand and g.studio->>'published'='true' and f.handle is not null and tutor_private.trial_member(g.workspace_id,g.manager_user_id,true))
$$;
revoke all on function public.trial_contact_enabled(text) from public;
grant execute on function public.trial_contact_enabled(text) to anon,authenticated;

create function tutor_private.trial_info(r tutor_private.trial_room,u uuid) returns jsonb
language sql stable set search_path='' as $$
 with flags as (select u=r.teacher boss,u=r.family fam,
  (u=r.teacher or (u=r.family and r.persona='parent')) money,
  tutor_private.trial_phase(r) phase, tutor_private.trial_blocked(r.family,r.teacher) stopped,
  (select contact from tutor_private.trial_party where room=r.id and actor=u) mine,
  (select contact from tutor_private.trial_party where room=r.id and actor=case when u=r.family then r.teacher else r.family end) theirs)
 select jsonb_strip_nulls(jsonb_build_object(
  'id',r.id,'topic',r.topic,'area',r.area,'minutes',r.minutes,'buffer',r.buffer,'phase',phase,
  'family',fam,'boss',boss,'team',r.workspace is not null,'assigned',r.staff is not null,'version',r.version,
  'role',r.persona,'connected',r.teacher is not null and r.family is not null,'expires',r.expires,'created',r.created,
  'slots',case when phase in ('offer','pick') then r.options end,'offered',r.proposer=u,
  'booked',r.booked,'location',case when r.booked is not null and not stopped and phase in ('booked','offer','pick') then r.place end,
  'selection',case when phase='pick' then r.pick end,'hold',case when phase='pick' then r.held_until end,
  'amount',case when money then r.fee end,'travel',case when money then r.travel end,
  'canSelfBook',case when fam and r.persona='student' then r.fee+r.travel=0 end,
  'progress',r.progress,'regular',case when money then r.regular end,'blocked',stopped,
  'myBlock',exists(select from tutor_private.trial_safety where actor=u and target=case when fam then r.teacher else r.family end and blocked),
  'exchange',case when (boss or fam) and r.persona='parent' and r.workspace is null and not stopped then
   jsonb_build_object('sent',mine is not null,'incoming',theirs is not null,'details',case when mine is not null and phase<>'expired' then theirs end,'method',theirs->>'method') end,
  'staffId',case when boss then r.staff end,
  'reminder',case when r.booked>now() and r.booked<=now()+interval '1 day' and phase in ('booked','offer','pick') and not stopped
   and coalesce((select reminders from tutor_private.trial_pref where actor=u),true)
   then case when r.booked<=now()+interval '2 hours' then '兩小時內試教' else '一天內試教' end end,
  'staffName',case when r.staff is not null then (select coalesce(nullif(m.studio_name,''),'團隊老師') from public.v5_team_roster m where m.workspace_id=r.workspace and m.user_id=r.staff) end,
  'name',case when fam then case when r.workspace is not null then '團隊教室' else coalesce((select '@'||handle from tutor_private.trial_pref where actor=r.teacher),'個人老師') end
     else case r.persona when 'student' then '學生' when 'parent' then '家長' else '待對方加入' end end,
  'unread',(select count(*) from tutor_private.trial_post p where p.room=r.id and p.author<>u and p.sent>coalesce((select seen from tutor_private.trial_party where room=r.id and actor=u),'-infinity'::timestamptz)),
  'hasReply',r.first_reply is not null,'changed',r.touched))
 from flags
$$;
revoke all on function tutor_private.trial_info(tutor_private.trial_room,uuid) from public,anon,authenticated,service_role;

create function public.trial_desk(action text,persona text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); w uuid:=(payload->>'workspace')::uuid; rid uuid:=(payload->>'id')::uuid;
 r tutor_private.trial_room%rowtype; phase text; keytext text; secret text; colleague uuid;
 teacher_mode boolean:=persona='teacher'; manager boolean; family_mode boolean; other_id uuid;
 txt text:=btrim(coalesce(payload->>'text','')); event text; code_input text:=lower(trim(payload->>'code'));
 start_at timestamptz; slot timestamptz; times timestamptz[]; next_step text; limit_n int;
 greeting text; agreed jsonb; sid uuid; n uuid; team_id_value uuid; post_list jsonb; subjects text;
begin
 if u is null or persona is null or persona not in ('teacher','student','parent') or not exists(
 select from public.profiles p where p.id=u and p.roles_configured and persona=any(p.enabled_roles))
 or jsonb_typeof(payload) is distinct from 'object' or pg_column_size(payload)>12000 or action is null then raise exception 'not allowed';end if;
 if w is not null and (not teacher_mode or not tutor_private.trial_member(w,u,false)) then raise exception 'not allowed';end if;
 manager:=teacher_mode and (w is null or tutor_private.trial_member(w,u,true));
 if action='teams' and teacher_mode then
 return coalesce((select jsonb_agg(jsonb_build_object('id',g.workspace_id,'name',coalesce(g.studio->>'title','團隊教室'),'manager',g.manager_user_id=u))
 from public.v5_team_governance g where tutor_private.trial_member(g.workspace_id,u,false)),'[]');
 end if;
 if action='list' then
 return jsonb_build_object('manager',manager,'following',case when persona='student' then (select jsonb_agg(jsonb_build_object('topic',c.topic,'when',c.booked,'minutes',c.minutes,'status',tutor_private.trial_phase(c),'id',c.id)) from tutor_private.trial_room c where c.learner=u) end,
 'handle',case when teacher_mode and w is null then (select handle from tutor_private.trial_pref where actor=u) end,
 'reminders',coalesce((select reminders from tutor_private.trial_pref where actor=u),true),
 'mail',coalesce((select mail from tutor_private.trial_pref where actor=u),false),
 'eligible',exists(select from tutor_private.renew_qa q where q.uid=u and q.events_since<=now() and q.expires>now()),
 'staff',case when manager and w is not null then (select jsonb_agg(jsonb_build_object('id',m.user_id,'name',coalesce(nullif(m.studio_name,''),nullif(p.display_name,''),'團隊老師')))
 from public.v5_team_roster m join public.profiles p on p.id=m.user_id where m.workspace_id=w and m.user_id<>u) end,
 'rooms',coalesce((select jsonb_agg((tutor_private.trial_info(s,u)-'regular'-'location') #- '{exchange,details}' order by s.touched desc) from (
 select x.* from tutor_private.trial_room x where
 (teacher_mode and x.workspace is not distinct from w and ((manager and x.teacher=u) or (w is not null and x.staff=u and tutor_private.trial_member(w,x.teacher,true))))
 or (not teacher_mode and x.family=u and x.persona=trial_desk.persona and (x.workspace is null or tutor_private.trial_member(x.workspace,x.teacher,true)))
 order by x.touched desc limit 100) s),'[]'));
 end if;
 perform pg_advisory_xact_lock(hashtext('trial-writer'),hashtext(u::text));
 if action='pref' then
  insert into tutor_private.trial_pref(actor,reminders,mail) values(u,coalesce((payload->>'reminders')::boolean,true),coalesce((payload->>'mail')::boolean,false))
  on conflict(actor) do update set reminders=excluded.reminders,mail=excluded.mail;
  return '{}';
 elsif action='handle' and manager and w is null then
  keytext:=nullif(lower(trim(payload->>'handle')),'');
  if keytext is not null and keytext!~'^[a-z][a-z0-9_-]{5,29}$' then raise exception 'bad id';end if;
  insert into tutor_private.trial_pref(actor,handle) values(u,keytext) on conflict(actor) do update set handle=excluded.handle;
  return '{}';
 end if;
 if action in ('create','claim','inquire') then
  if (select count(*) from tutor_private.trial_room x where (x.maker=u or x.teacher=u or x.family=u) and x.created>now()-interval '1 hour')>=15 then raise exception 'slow down';end if;
 end if;
 if action in ('create','inquire') then
  if teacher_mode and not manager then raise exception 'not allowed';end if;
  if action='inquire' then
   if teacher_mode then raise exception 'not allowed';end if;
   select f.actor into colleague from tutor_private.trial_pref f join public.profiles p on p.id=f.actor
    where f.handle=code_input and 'teacher'=any(p.enabled_roles) and p.roles_configured;
   if code_input like 't:%' then
    select a.owner_id into colleague from tutor_private.teacher_pages a join tutor_private.trial_pref f on f.actor=a.owner_id where a.slug=substr(code_input,3) and a.published and f.handle is not null;
   elsif code_input like 's:%' then
    select a.manager_user_id,a.workspace_id into colleague,w from public.v5_team_governance a join tutor_private.trial_pref f on f.actor=a.manager_user_id where a.studio->>'slug'=substr(code_input,3) and a.studio->>'published'='true' and f.handle is not null and tutor_private.trial_member(a.workspace_id,a.manager_user_id,true);
   end if;
   if colleague is null or colleague=u or tutor_private.trial_blocked(colleague,u) then raise exception 'not available';end if;
  else secret:=replace(gen_random_uuid()::text,'-','');end if;
  if teacher_mode then
   limit_n:=case when w is not null then 200 when exists(select from public.workspaces a join public.v5_workspace_entitlements e on e.workspace_id=a.id where a.owner_id=u and e.plan_code in ('plus','team')) then 50 else 5 end;
   if (select count(*) from tutor_private.trial_room x where x.maker=u and x.workspace is not distinct from w and x.created>=date_trunc('month',now() at time zone 'Asia/Taipei') at time zone 'Asia/Taipei')>=limit_n then raise exception 'monthly limit';end if;
  end if;
  subjects:=btrim(payload->>'topic');
  if concat(subjects,payload->>'area')~'[@＠/:]|[0-9]{5}|[[:cntrl:]]|路|巷|弄|號' then raise exception 'area only';end if;
  insert into tutor_private.trial_room(maker,teacher,family,persona,workspace,code,topic,area,minutes,buffer,fee,travel)
  values(u,case when teacher_mode then u else colleague end,case when not teacher_mode then u end,case when not teacher_mode then persona end,w,
  encode(extensions.digest(secret,'sha256'),'hex'),subjects,btrim(payload->>'area'),(payload->>'minutes')::int,
  case when teacher_mode then (payload->>'buffer')::int else 30 end,case when teacher_mode then (payload->>'fee')::int else 0 end,
  case when teacher_mode then (payload->>'travel')::int else 0 end) returning * into r;
  event:='已建立私人詢問';
  if teacher_mode and jsonb_array_length(payload->'slots')>0 then action:='offer';end if;
 elsif action='claim' then
  select x.* into r from tutor_private.trial_room x where x.code=encode(extensions.digest(code_input,'sha256'),'hex') for update;
  if not found or r.maker=u or r.expires<=now() or r.stage not in ('ask','offer') or tutor_private.trial_blocked(r.maker,u)
   or (r.workspace is not null and not tutor_private.trial_member(r.workspace,r.teacher,true)) then raise exception 'not available'; end if;
  if r.staff=u or r.teacher=u then raise exception 'wrong role';end if;
  if r.teacher is null and manager then r.teacher:=u;r.workspace:=w;
  elsif r.family is not null and r.persona='student' and persona='parent' and u<>r.family and u<>r.teacher and u is distinct from r.staff and payload->>'guardian'='yes' and not tutor_private.trial_blocked(r.teacher,u) then
   r.learner:=r.family;r.family:=u;r.persona:='parent';
  elsif r.family is null and not teacher_mode then r.family:=u;r.persona:=persona;
  else raise exception 'wrong role';end if;
  r.code:=null;event:='已加入私人對話';
 else
  select x.* into r from tutor_private.trial_room x where x.id=rid for update;
  if not found or (r.workspace is not null and not tutor_private.trial_member(r.workspace,r.teacher,true)) then raise exception 'not available';end if;
  if not coalesce((teacher_mode and r.workspace is not distinct from w and
   ((manager and r.teacher=u) or (w is not null and r.staff=u))) or (not teacher_mode and r.family=u and r.persona=persona),false)
   then raise exception 'not allowed';end if;
  if action='read' then
   insert into tutor_private.trial_party(room,actor,seen) values(rid,u,clock_timestamp()) on conflict(room,actor) do update set seen=excluded.seen;
   select jsonb_agg(jsonb_build_object('mine',author=u,'text',body,'kind',kind,'at',sent) order by sent) into post_list
    from (select * from tutor_private.trial_post where room=rid order by sent desc limit 100) q;
   return tutor_private.trial_info(r,u)||jsonb_build_object('posts',coalesce(post_list,'[]'));
  end if;
  if (payload->>'version')::int is distinct from r.version then raise exception 'stale';end if;
 end if;
 phase:=tutor_private.trial_phase(r);
 family_mode:=not teacher_mode;
 other_id:=case when family_mode then r.teacher else r.family end;
 if action in ('block','report','unblock') and other_id is not null and (family_mode or manager) then
  insert into tutor_private.trial_safety(actor,target,blocked,complaint) values(u,other_id,action='block',case when action='report' then left(coalesce(nullif(txt,''),'要求檢視'),160) end)
  on conflict(actor,target) do update set blocked=case when action='report' then tutor_private.trial_safety.blocked else action='block' end,
   complaint=coalesce(excluded.complaint,tutor_private.trial_safety.complaint),changed=now();
  if action='block' then
   update tutor_private.trial_room x set version=x.version+1,code=null where (x.family=u and x.teacher=other_id) or (x.teacher=u and x.family=other_id);
   update tutor_private.trial_party set contact=null where room in(select x.id from tutor_private.trial_room x where (x.family=u and x.teacher=other_id) or (x.teacher=u and x.family=other_id));
  end if;
  return '{}';
 end if;
 if tutor_private.trial_blocked(r.teacher,r.family) and action not in ('cancel','revoke') then raise exception 'blocked';end if;
 if action in ('create','claim','inquire') then null;
 elsif action='cancel' and phase in ('ask','offer','booked','pick','expired','enroll','agreed') and (family_mode or manager) then
  r.stage:='cancel';r.pick:=null;r.booked:=null;r.place:=null;r.code:=null;r.options:='{}';r.held_until:=null;
  event:='已取消，原時段已釋放';
 elsif action='revoke' and (family_mode or manager) then
  update tutor_private.trial_party set contact=null where room=r.id;event:='已撤回聯絡交換';
 elsif phase in ('cancel','expired','decline','closed','absent','joined') then raise exception 'closed';
 elsif action='message' and other_id is not null then
  if length(txt) not between 1 and 500 or txt~*'https?://|www[.]|[@＠]|[0-9]{7}|line[ ]*(id|[:：])|[[:cntrl:]]' then raise exception 'unsafe message';end if;
  if (select count(*) from tutor_private.trial_post where author=u and sent>now()-interval '1 minute')>=8
   or (select count(*) from tutor_private.trial_post where author=u and sent>now()-interval '1 day')>=150 then raise exception 'slow down';end if;
  event:=txt;
  if u<>r.maker and r.first_reply is null then r.first_reply:=now();end if;
 elsif action='exchange' and r.persona='parent' and r.workspace is null and r.teacher is not null and payload->>'consent'='yes' then
  if not ((payload->>'method'='LINE' and txt~'^[a-zA-Z0-9_.-]{3,32}$') or (payload->>'method'='Email' and txt~'^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' and length(txt)<=120)
   or (payload->>'method'='手機' and txt~'^09[0-9]{8}$')) or payload->>'method' is null then raise exception 'invalid contact';end if;
  if exists(select from tutor_private.trial_party where room=r.id and actor=u and contact is not null) then raise exception 'revoke first';end if;
  if exists(select from tutor_private.trial_party where room=r.id and contact is not null and contact->>'method'<>payload->>'method') then raise exception 'same method';end if;
  insert into tutor_private.trial_party(room,actor,contact) values(r.id,u,jsonb_build_object('method',payload->>'method','value',txt))
  on conflict(room,actor) do update set contact=excluded.contact;
  event:='已同意交換 '||(payload->>'method')||'，雙方同意後才會顯示';
 elsif action='assign' and manager and w is not null and phase in ('ask','offer') and r.booked is null then
  r.staff:=(payload->>'staff')::uuid;
  if r.staff is not distinct from (select x.staff from tutor_private.trial_room x where x.id=r.id) then raise exception 'assignment unchanged';end if;
  if r.staff is not null and (not tutor_private.trial_member(w,r.staff,false) or (r.staff in (r.family,u) or r.staff is not distinct from r.learner)) then raise exception 'not allowed';end if;
  r.stage:='ask';r.options:='{}';r.proposer:=null;event:='已更新授課安排，請重新確認時段';

 elsif action='guardian' and family_mode and persona='student' and r.booked is null and r.teacher is not null and phase in ('ask','offer') then
  secret:=replace(gen_random_uuid()::text,'-','');r.code:=encode(extensions.digest(secret,'sha256'),'hex');
  event:='請監護人接手，確認後由家長處理預約';
 elsif action='offer' and (manager or (family_mode and persona='parent' and r.booked is not null)) and phase in ('ask','offer','booked','pick') then
  if r.booked is not null and r.booked<=now() then raise exception 'too late';end if;
  if r.booked is null then
   r.fee:=(payload->>'fee')::int;r.travel:=(payload->>'travel')::int;
   r.buffer:=(payload->>'buffer')::int;r.minutes:=(payload->>'minutes')::int;
  end if;
  if r.staff is not null and not tutor_private.trial_member(r.workspace,r.staff,false) then raise exception 'assignment changed';end if;
  if jsonb_array_length(payload->'slots') not between 1 and 3 or payload->'slots' is null then raise exception 'bad time';end if;
  times:='{}';
  for slot in select value::timestamptz from jsonb_array_elements_text(payload->'slots') order by 1 loop
   if slot<now()+interval '6 hours' or slot<times[cardinality(times)]+make_interval(mins=>r.minutes) then raise exception 'bad time';end if;
   perform tutor_private.trial_available(r,slot);times:=array_append(times,slot);
  end loop;
  r.stage:='offer';r.options:=times;r.proposer:=u;r.pick:=null;r.held_until:=null;
  r.expires:=least(now()+interval '72 hours',times[cardinality(times)]-interval '1 hour',r.booked);
  event:=case when r.booked is null then '請選擇試教時段' else '已提出改期，確認前原時間仍有效' end;
 elsif action='pick' and phase='offer' and u<>r.proposer and (manager or family_mode) and r.teacher is not null and r.family is not null then
  if r.persona='student' and (payload->>'adult' is distinct from 'yes' or r.fee+r.travel>0) then raise exception 'guardian required';end if;
  start_at:=(payload->>'slot')::timestamptz;
  if start_at is null or not (start_at=any(r.options)) or start_at<=now()+interval '1 hour' then raise exception 'bad time';end if;
  perform tutor_private.trial_available(r,start_at);
  r.code:=null;r.stage:='pick';r.pick:=start_at;r.held_until:=least(now()+interval '12 hours',start_at-interval '1 hour',r.booked);
  event:='已選好時間，等提案人確認';
 elsif action='confirm' and phase='pick' and u=r.proposer and (manager or (family_mode and persona='parent')) then
  if r.staff is not null and not tutor_private.trial_member(r.workspace,r.staff,false) then raise exception 'assignment changed';end if;
  perform tutor_private.trial_available(r,r.pick);
  r.stage:='booked';r.booked:=r.pick;r.pick:=null;r.held_until:=null;r.options:='{}';r.code:=null;
  r.place:=null;event:='已確認試教，請核對課表及見面地點';
 elsif action='keep' and r.booked is not null and phase in ('offer','pick') and (family_mode or manager) then
  r.stage:='booked';r.options:='{}';r.pick:=null;r.held_until:=null;event:='已結束改期，保留原時間';
 elsif action='place' and phase='booked' and manager and length(txt) between 2 and 100 and r.booked>now() then
  r.place:=txt;event:='已更新見面地點，請核對';
 elsif action='finish' and (manager or (teacher_mode and r.staff=u)) and phase='booked' and r.booked+make_interval(mins=>r.minutes)<=now() then
  if txt not in ('適合繼續','考慮中','暫不合作','未到場') then raise exception 'invalid';end if;
  r.progress:=txt;r.stage:=case txt when '未到場' then 'absent' when '暫不合作' then 'closed' else 'done' end;r.place:=null;
  event:='試教紀錄已更新';
 elsif action='receipt' and manager and phase in ('done','enroll') and r.fee+r.travel>0 and r.progress is distinct from '試教已收款' then
  r.progress:='試教已收款';event:='老師已記錄試教收款，平台未扣款';
 elsif action='enroll' and manager and phase='done' and r.persona='parent' then
  if length(txt) not between 1 and 32 or coalesce((payload->>'rate')::integer,-1) not between 0 and 100000 or length(coalesce(payload->>'schedule','')) not between 2 and 80 then raise exception 'invalid terms';end if;
  r.regular:=jsonb_build_object('student',txt,'rate',(payload->>'rate')::integer,'schedule',payload->>'schedule');
  r.stage:='enroll';event:='請確認正式上課條件';
 elsif action='discuss' and phase='enroll' and (manager or family_mode) then
  r.stage:='done';r.regular:=null;event:='已退回討論，沒有建立學生';
 elsif action='accept' and phase='enroll' and family_mode and persona='parent' then
  r.stage:='agreed';event:='家長已接受，請老師確認學生名額';
 elsif action='convert' and phase='agreed' and manager and r.converted is null then
  if w is null then
   select s.id into sid from public.students s join public.student_guardians g on g.student_id=s.id and g.teacher_id=s.teacher_id
    where s.teacher_id=u and g.guardian_id=r.family and not s.is_archived and s.name=r.regular->>'student';
   if sid is null then
    insert into tutor_private.trial_notes(owner_id,alias,phase,day) values(u,r.regular->>'student','試教完成',(r.booked at time zone 'Asia/Taipei')::date) returning id into n;
    sid:=public.convert_trial(n,r.regular->>'student',r.topic,(r.regular->>'rate')::numeric);
    insert into public.guardian_invites(teacher_id,student_id,email) select u,sid,email from auth.users where id=r.family and email_confirmed_at is not null;
    if not found then raise exception 'verification needed';end if;
   end if;
  else
   select id into strict team_id_value from public.v5_teams where anchor_workspace_id=w;
   if exists(select from public.v5_team_students where team_id=team_id_value and display_name=r.regular->>'student' and not is_archived) then raise exception 'duplicate name';end if;
   insert into public.v5_team_students(team_id,display_name,created_by) values(team_id_value,r.regular->>'student',u) returning id into sid;
  end if;
  r.converted:=sid;r.stage:='joined';event:='已建檔，正式課表與身分連結請另行核對';
 else raise exception 'not allowed';end if;
 if r.stage in ('cancel','absent','joined','closed') then update tutor_private.trial_party set contact=null where room=r.id;end if;
 update tutor_private.trial_room set learner=r.learner,teacher=r.teacher,family=r.family,persona=r.persona,workspace=r.workspace,
 staff=r.staff,code=r.code,expires=r.expires,minutes=r.minutes,buffer=r.buffer,fee=r.fee,travel=r.travel,stage=r.stage,
 options=r.options,proposer=r.proposer,pick=r.pick,held_until=r.held_until,booked=r.booked,place=r.place,progress=r.progress,
 regular=r.regular,converted=r.converted,first_reply=r.first_reply,version=r.version+1,touched=clock_timestamp()
 where id=r.id returning * into r;
 insert into tutor_private.trial_post(room,author,body,kind) values(r.id,u,event,action);
 return jsonb_strip_nulls(jsonb_build_object('id',r.id,'code',secret,'version',r.version));
end$$;
revoke all on function public.trial_desk(text,text,jsonb) from public,anon;
grant execute on function public.trial_desk(text,text,jsonb) to authenticated;

-- Only previously verified, opted-in QA recipients are eligible for the Google channel.
alter view tutor_private.event_candidates rename to event_candidates_pretrial;
create view tutor_private.event_candidates as
select * from tutor_private.event_candidates_pretrial
union all
select q.uid,a.email,ev.kind,ev.ref from tutor_private.trial_room r
cross join lateral (select distinct uid from unnest(array[r.teacher,r.family,r.staff]) ids(uid)) member
join tutor_private.trial_pref pref on pref.actor=member.uid and pref.mail
join tutor_private.renew_qa q on q.uid=pref.actor and q.events_since<=now() and q.expires>now()
join auth.users a on a.id=q.uid and a.email=q.address and a.email_confirmed_at is not null and a.deleted_at is null
left join tutor_private.trial_party pr on pr.room=r.id and pr.actor=q.uid
cross join lateral (
 select 'change'::text kind,'trial:'||p.id::text ref from tutor_private.trial_post p
 where p.room=r.id and p.author<>q.uid and p.sent>=greatest(q.events_since,now()-interval '24 hours')
 and p.kind not in ('message','create') and p.sent=(select max(z.sent) from tutor_private.trial_post z where z.room=r.id and z.kind not in ('message','create'))
 union all
 select 'change','trial-msg:'||r.id::text||':'||floor(extract(epoch from r.touched)/900)::text
 where r.touched<=now()-interval '15 minutes' and r.touched>=greatest(q.events_since,now()-interval '24 hours')
 and r.touched>coalesce(pr.seen,'-infinity') and exists(select from tutor_private.trial_post p where p.room=r.id and p.kind='message' and p.sent>=r.touched and p.author<>q.uid)
 union all
 select 'change','trial-wait:'||r.id::text where r.created between now()-interval '25 hours' and now()-interval '24 hours' and r.first_reply is null
 and q.uid<>r.maker and r.stage='ask' and r.created>=q.events_since
 union all
 select 'day','trial-day:'||r.id::text||':'||r.booked::text where pref.reminders and r.booked between now()+interval '23 hours' and now()+interval '24 hours'
 union all
 select 'change','trial-soon:'||r.id::text||':'||r.booked::text where pref.reminders and r.booked between now()+interval '1 hour' and now()+interval '2 hours'
) ev
where r.family is not null and r.teacher is not null and not tutor_private.trial_blocked(r.teacher,r.family)
and (r.workspace is null or (tutor_private.trial_member(r.workspace,r.teacher,true) and (q.uid<>r.staff or tutor_private.trial_member(r.workspace,q.uid,false))));
revoke all on tutor_private.event_candidates from public,anon,authenticated;

alter function public.in_person_counts() rename to in_person_counts_pretrial;
create function public.in_person_counts() returns jsonb language sql stable security definer set search_path='' as $$
 select public.in_person_counts_pretrial()||jsonb_build_object('privateTrials',(
 select jsonb_build_object('total',count(*),'waiting',count(*) filter(where tutor_private.trial_phase(r) in ('ask','offer','pick')),
 'confirmed',count(*) filter(where booked is not null and stage in ('booked','offer','pick')),'cancelled',count(*) filter(where stage='cancel'),
 'converted',count(*) filter(where converted is not null),'late',count(*) filter(where first_reply is null and created<now()-interval '1 day' and tutor_private.trial_phase(r)='ask'),
 'minutes',round(avg(extract(epoch from first_reply-created)/60)),'reports',(select count(*) from tutor_private.trial_safety where complaint is not null),
 'blocked',(select count(*) from tutor_private.trial_safety where blocked),
 'mailReview',(select count(*) from tutor_private.event_delivery where ref like 'trial%' and state='review'))
 from tutor_private.trial_room r))
$$;
revoke all on function public.in_person_counts(),public.in_person_counts_pretrial() from public,anon,authenticated;
grant execute on function public.in_person_counts() to service_role;
notify pgrst,'reload schema';
commit;
