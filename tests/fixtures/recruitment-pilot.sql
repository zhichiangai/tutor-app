-- TEST ONLY. Never include in Supabase migrations, backups or release SQL.
-- The disposable Unix socket must match tests/private-trial-isolated.sql.
-- Enrol each synthetic account explicitly in tutor_private.pilot_members.
begin;
do $$
begin
 if inet_server_addr() is not null or current_setting('data_directory') not like '%/temp/qa.%/db' then
  raise exception 'isolated QA only';
 end if;
end$$;

create table tutor_private.pilot_members(
 actor uuid primary key references auth.users(id) on delete cascade,
 persona text not null check(persona in ('teacher','parent','student'))
);
create table tutor_private.pilot_listings(
 actor uuid primary key references tutor_private.pilot_members on delete cascade,
 code text not null unique default upper(left(gen_random_uuid()::text,8)),
 content jsonb not null, live boolean not null default false,
 revision integer not null default 1, touched timestamptz not null default clock_timestamp()
);
create table tutor_private.pilot_threads(
 teacher uuid references tutor_private.pilot_members on delete cascade,
 family uuid references tutor_private.pilot_members on delete cascade,
 room uuid not null unique references tutor_private.trial_room on delete cascade,
 primary key(teacher,family), check(teacher<>family)
);
alter table tutor_private.pilot_members enable row level security;
alter table tutor_private.pilot_listings enable row level security;
alter table tutor_private.pilot_threads enable row level security;
revoke all on tutor_private.pilot_members,tutor_private.pilot_listings,tutor_private.pilot_threads
 from public,anon,authenticated,service_role;

create function tutor_private.pilot_allowed(person uuid, mode text) returns boolean
language sql stable set search_path='' as $$
 select exists(
  select from tutor_private.pilot_members m join public.profiles p on p.id=m.actor join auth.users a on a.id=m.actor
  where m.actor=person and m.persona=mode and p.roles_configured and mode=any(p.enabled_roles)
    and a.email like '%@local.invalid' and a.email_confirmed_at is not null
 )
$$;
revoke all on function tutor_private.pilot_allowed(uuid,text) from public,anon,authenticated,service_role;

create function public.recruit_pilot(action text,persona text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid();
 teaching boolean:=persona='teacher';
 minor boolean:=persona='student';
 target text:=case when teaching then 'parent' else 'teacher' end;
 listing tutor_private.pilot_listings%rowtype;
 nicknames text[]:=array['林老師','陳老師','吳老師','黃老師','許老師','蘇老師'];
 subjects text[]:=array['國中數學','國中英文','國中自然','國小數學','國小英文','高中數學','高中英文'];
 areas text[]:=array['臺北市大安區','臺北市信義區','臺北市中正區','新北市板橋區','新竹市東區','臺中市西區','臺南市東區','高雄市左營區'];
 hours text[]:=array['週三晚上','週五晚上','週六上午','週六下午','週日下午','平日晚上','可再討論'];
 topics text[]:=case when teaching then array['用錯題找出卡住的觀念，陪孩子練到能自己解題。','先做程度評估，再訂每週進度。','擅長引導練習，課後提供複習重點。']
  else array['希望每週一次，先從基礎觀念開始。','想加強段考複習，建立讀書習慣。','想先安排一次實體試教。'] end;
 fees int[]:=array[400,500,600,700,750,800,850,900,1000,1200,1500];
 content_in jsonb;
 mine jsonb;
 cards jsonb;
 t uuid;
 f uuid;
 rid uuid;
 details jsonb;
begin
 if current_setting('data_directory') not like '%/temp/qa.%/db'
   or (inet_client_addr() is not null and inet_client_addr() not in (inet '127.0.0.1',inet '::1'))
   or not tutor_private.pilot_allowed(u,persona) or payload ? 'workspace'
   or jsonb_typeof(payload) is distinct from 'object' or pg_column_size(payload)>4000
 then raise exception 'not allowed';end if;
 if action='list' then
  select jsonb_agg(card order by touched desc) into cards from (
   select (case when minor then l.content-'price' else l.content end)
       || jsonb_build_object('code',l.code,'revision',l.revision) as card, l.touched
   from tutor_private.pilot_listings l
   where l.live and l.actor<>u and tutor_private.pilot_allowed(l.actor,target)
    and not tutor_private.trial_blocked(u,l.actor)
   order by l.touched desc limit 80
  ) q;
  if not minor then
   select l.content||jsonb_build_object('revision',l.revision,'live',l.live,'code',l.code)
    into mine from tutor_private.pilot_listings l where l.actor=u;
  end if;
  return jsonb_strip_nulls(jsonb_build_object('cards',coalesce(cards,'[]'::jsonb),'mine',mine,
   'subject',subjects,'area',areas,'time',hours,'about',case when not minor then topics end,
   'name',case when teaching then nicknames end,'price',case when not minor then fees end));
 end if;
 if minor then raise exception 'guardian required';end if;
 if action in ('publish','pause') then
  perform pg_advisory_xact_lock(hashtext('pilot-listing'),hashtext(u::text));
  select l.* into listing from tutor_private.pilot_listings l where l.actor=u for update;
  if (payload->>'revision')::int is distinct from coalesce(listing.revision,0) then raise exception 'stale';end if;
  if action='pause' then
   if listing.actor is null then raise exception 'not available';end if;
   update tutor_private.pilot_listings set live=false,revision=revision+1,touched=clock_timestamp() where actor=u;
   return '{"live":false}';
  end if;
  -- Closed vocabularies only. Never publish profile fields or raw descriptions.
  if not coalesce((payload->>'area')=any(areas) and (payload->>'subject')=any(subjects)
   and (payload->>'time')=any(hours) and (payload->>'about')=any(topics)
   and (payload->>'price')::int=any(fees) and (not teaching or (payload->>'name')=any(nicknames))
   and payload->>'consent'='yes',false) then raise exception 'invalid listing';end if;
  content_in:=jsonb_build_object('name',case when teaching then payload->>'name' else '家長徵師' end,
   'subject',payload->>'subject','area',payload->>'area','time',payload->>'time',
   'about',payload->>'about','price',(payload->>'price')::int);
  insert into tutor_private.pilot_listings as prev(actor,content,live) values(u,content_in,true)
   on conflict(actor) do update set content=excluded.content,live=true,revision=prev.revision+1,touched=clock_timestamp();
  return '{"live":true}';
 end if;
 if action is distinct from 'contact' then raise exception 'not allowed';end if;
 select l.* into listing from tutor_private.pilot_listings l where l.code=payload->>'code' and l.live for share;
 if not found or listing.actor=u or not tutor_private.pilot_allowed(listing.actor,target)
   or tutor_private.trial_blocked(u,listing.actor) then raise exception 'not available';end if;
 if (payload->>'revision')::int is distinct from listing.revision then raise exception 'stale';end if;
 t:=case when teaching then u else listing.actor end;
 f:=case when teaching then listing.actor else u end;
 perform pg_advisory_xact_lock(hashtext('pilot-thread'),hashtext(t::text||f::text));
 select r.id into rid from tutor_private.pilot_threads h join tutor_private.trial_room r on r.id=h.room
  where h.teacher=t and h.family=f and r.teacher=t and r.family=f and r.persona='parent' and r.workspace is null
   and tutor_private.trial_phase(r) not in ('expired','cancel','decline','closed','absent','joined') for update of r;
 if found then return jsonb_build_object('id',rid,'existing',true);end if;
 -- Reuse the real invitation and message limits. Never expose the generated invitation code.
 details:=public.trial_desk('create',persona,jsonb_build_object('topic',listing.content->>'subject',
  'area',listing.content->>'area','minutes',60,'buffer',30,'fee',0,'travel',0));
 rid:=(details->>'id')::uuid;
 update tutor_private.trial_room set teacher=t,family=f,persona='parent',code=null where id=rid;
 insert into tutor_private.pilot_threads(teacher,family,room) values(t,f,rid)
  on conflict(teacher,family) do update set room=excluded.room;
 perform public.trial_desk('message',persona,jsonb_build_object('id',rid,'version',details->'version',
  'text',case when teaching then '您好，我想回覆您刊登的' else '老師您好，我想詢問您刊登的' end
      ||(listing.content->>'subject')||'，'||(listing.content->>'time')||'方便討論試教嗎？'));
 return jsonb_build_object('id',rid,'existing',false);
end$$;
revoke all on function public.recruit_pilot(text,text,jsonb) from public,anon,service_role;
grant execute on function public.recruit_pilot(text,text,jsonb) to authenticated;
commit;
