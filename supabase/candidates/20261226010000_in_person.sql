begin;
create or replace function public.classroom_times(teaching boolean)
returns table(lesson uuid,subject text,day date,starts text,ends text,student_name text,meet text,checked_at timestamptz,available boolean)
language sql stable security definer set search_path='' as $$
 select l.id,l.subject::text,l.lesson_date,l.start_time,l.end_time,s.name::text,null::text,c.checked_at,
 now() between ((l.lesson_date+l.start_time::time) at time zone 'Asia/Taipei')-interval '15 minutes'
 and ((l.lesson_date+l.end_time::time) at time zone 'Asia/Taipei')
 from public.lesson_records l
 join public.students s on s.id=l.student_id and s.teacher_id=l.owner_id
 left join tutor_private.classrooms c on c.lesson=l.id
 where not s.is_archived and l.type='planned'
 and l.lesson_date between (now() at time zone 'Asia/Taipei')::date and (now() at time zone 'Asia/Taipei')::date+180
 and l.start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
 and l.end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
 and ((teaching and l.owner_id=auth.uid()) or (not teaching and exists(
 select from public.student_links sl where sl.student_id=l.student_id and sl.user_id=auth.uid() and sl.teacher_id=l.owner_id)))
 order by l.lesson_date,l.start_time,l.id
$$;
create or replace function public.configure_room(lid uuid,issue boolean,address text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare k uuid; in_session boolean;
begin
 perform 1 from public.lesson_records where id=lid and owner_id=auth.uid() for update;
 if not found then raise exception 'unavailable';end if;
 select available into strict in_session from public.classroom_times(true) where lesson=lid;
 if issue is not true or address is not null then raise exception 'attendance only';end if;

  if not in_session then raise exception 'outside class';end if;
  k:=gen_random_uuid();
  insert into tutor_private.classrooms(lesson,ticket,expires) values(lid,k,now()+interval '10 minutes')
  on conflict(lesson) do update set ticket=excluded.ticket,expires=excluded.expires where tutor_private.classrooms.checked_at is null;
  if not found then raise exception 'already checked';end if;

 return k;
end;$$;
create or replace function public.series_times(teaching boolean)
returns table(rule uuid,origin date,subject text,day date,starts text,ends text,student_name text,meet text,checked_at timestamptz,available boolean)
language sql stable security definer set search_path='' as $$
 with bounds as (select (now() at time zone 'Asia/Taipei')::date as today)
 select r.id,k.d,r.subject::text,a.dt,r.start_time::text,r.end_time::text,s.name::text,null::text,c.checked_at,
 now() between ((a.dt+r.start_time::time) at time zone 'Asia/Taipei')-interval '15 minutes'
 and ((a.dt+r.end_time::time) at time zone 'Asia/Taipei')
 from public.recurring_schedules r join public.students s on s.id=r.student_id and s.teacher_id=r.teacher_id
 cross join bounds
 cross join lateral (select today+i d from generate_series(0,180) i
 union select original_date from public.schedule_exceptions where schedule_id=r.id and moved_to between today and today+180) k
 left join public.schedule_exceptions e on e.schedule_id=r.id and e.original_date=k.d
 cross join lateral (select coalesce(e.moved_to,k.d) dt) a
 left join tutor_private.series_rooms c on c.rule=r.id and c.origin=k.d
 where not s.is_archived and a.dt between today and today+180 and (e.action is null or e.action='reschedule')
 and k.d>=r.starts_on and k.d<=coalesce(r.ends_on,k.d) and (r.cancelled_from is null or k.d<r.cancelled_from)
 and extract(isodow from k.d)::smallint=any(r.weekdays)
 and ((date_trunc('week',k.d::timestamp)::date-date_trunc('week',r.starts_on::timestamp)::date)/7)%r.every_weeks=0
 and not exists(select from public.lesson_records l where l.schedule_id=r.id and l.scheduled_date=k.d)
 and ((teaching and r.teacher_id=auth.uid()) or (not teaching and exists(
 select from public.student_links sl where sl.student_id=r.student_id and sl.user_id=auth.uid() and sl.teacher_id=r.teacher_id)))
 order by a.dt,r.start_time
$$;
create or replace function public.configure_series_room(rid uuid, original date, expected date, issue boolean,address text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare k uuid; current_slot record;
begin
 perform from public.recurring_schedules where id=rid and teacher_id=auth.uid() for update;
 if not found then raise exception 'unavailable';end if;
 select * into strict current_slot from public.series_times(true) where rule=rid and origin=original and day=expected;
 if issue is not true or address is not null then raise exception 'attendance only';end if;

  if not current_slot.available then raise exception 'outside class';end if;
  k:=gen_random_uuid();
  insert into tutor_private.series_rooms(rule,origin,ticket,expires) values(rid,original,k,now()+interval '10 minutes')
  on conflict(rule,origin) do update set ticket=excluded.ticket,expires=excluded.expires where tutor_private.series_rooms.checked_at is null;
  if not found then raise exception 'already checked';end if;

 return k;
end;$$;
create or replace function public.find_teacher_pages(keyword text default '',handle text default null)
returns table(slug text,title text,subjects text,bio text,fees text,contact text)
language sql stable security definer set search_path='' as $$
 select t.slug,t.title,t.subjects,t.bio,t.fees,t.contact from tutor_private.teacher_pages t
 join public.profiles p on p.id=t.owner_id
 where t.published and p.roles_configured and 'teacher'=any(p.enabled_roles)
 and handle is not null and t.slug=handle limit 1;
$$;
revoke execute on function public.request_teacher(text,text) from public,anon,authenticated;
create table tutor_private.trial_notes(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users on delete cascade,
 alias text not null check(length(alias) between 1 and 32),
 phase text not null check(phase in ('詢問','已約試教','試教完成','已轉正式','未合作')),
 day date
);
create table tutor_private.visit_terms(
 lesson uuid primary key references public.lesson_records on delete cascade,
 teacher uuid not null, student uuid not null,
 revision uuid not null default gen_random_uuid(),
 mode text not null check(mode in ('到府','老師教室','約定場所','遠距自理')),
 area text not null check(length(area)<=16),
 extra integer not null check(extra between 0 and 10000),
 decision text not null default '待確認' check(decision in ('待確認','同意','需調整')),
 accepted jsonb,
 stamp jsonb not null,
 check(mode<>'遠距自理' or (extra=0 and area=''))
);
alter table tutor_private.trial_notes enable row level security;
alter table tutor_private.visit_terms enable row level security;
revoke all on tutor_private.visit_terms,tutor_private.trial_notes from public,anon,authenticated;

create function public.private_trials(item uuid default null,label text default null,stage text default null,trial_day date default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid();
begin
 if not exists(select from public.profiles where id=who and 'teacher'=any(enabled_roles)) then raise exception 'teacher only';end if;
 if stage is not null then
  perform pg_advisory_xact_lock(hashtext(who::text));
  if item is null then
   if (select count(*) from tutor_private.trial_notes where owner_id=who)>=100 then raise exception 'limit';end if;
   insert into tutor_private.trial_notes(owner_id,alias,phase,day) values(who,btrim(label),stage,trial_day);
  elsif stage='移除' then
   delete from tutor_private.trial_notes where owner_id=who and id=item;
  else
   update tutor_private.trial_notes set phase=stage,day=trial_day where owner_id=who and id=item;
  end if;
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',alias,'stage',phase,'day',day) order by day,id),'[]') from tutor_private.trial_notes where owner_id=who);
end;$$;

create function public.visit_agreement(persona text,lid uuid default null,rev uuid default null,proposal jsonb default null,answer text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); rec public.lesson_records%rowtype; oldrev uuid;
begin
 if who is null or persona not in ('teacher','student','parent') or persona is null then raise exception 'invalid';end if;
 if lid is not null then
  select * into strict rec from public.lesson_records where id=lid and type='planned' and lesson_date>=(now() at time zone 'Asia/Taipei')::date for update;
  if not exists(select from public.students where id=rec.student_id and teacher_id=rec.owner_id and not is_archived) then raise exception 'unavailable';end if;
  select revision into oldrev from tutor_private.visit_terms where lesson=lid and stamp=jsonb_build_array(rec.lesson_date,rec.start_time,rec.end_time,rec.subject) and student=rec.student_id and teacher=rec.owner_id;
  if rev is distinct from oldrev then raise exception 'stale';end if;
  if persona='teacher' and who=rec.owner_id and proposal is not null then
   insert into tutor_private.visit_terms(lesson,teacher,student,mode,area,extra,stamp)
   values(lid,who,rec.student_id,proposal->>'mode',btrim(proposal->>'area'),(proposal->>'extra')::int,jsonb_build_array(rec.lesson_date,rec.start_time,rec.end_time,rec.subject))
   on conflict(lesson) do update set accepted=case when oldrev is not null then visit_terms.accepted end,teacher=excluded.teacher,student=excluded.student,revision=gen_random_uuid(),mode=excluded.mode,area=excluded.area,extra=excluded.extra,decision='待確認',stamp=excluded.stamp;
  elsif who<>rec.owner_id and answer in ('同意','需調整') and (
   (persona='parent' and exists(select from public.student_guardians where student_id=rec.student_id and teacher_id=rec.owner_id and guardian_id=who))
   or (persona='student' and exists(select from public.student_links where student_id=rec.student_id and teacher_id=rec.owner_id and user_id=who)
   and not exists(select from public.student_guardians where student_id=rec.student_id and teacher_id=rec.owner_id))) then
   update tutor_private.visit_terms set decision=answer,
    accepted=case when answer='同意' then jsonb_build_object('mode',mode,'area',area,'extra',extra) else accepted end,
    revision=gen_random_uuid() where lesson=lid and revision=rev and decision='待確認';
   if not found then raise exception 'stale';end if;
  else raise exception 'denied';end if;
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'day',l.lesson_date,'time',l.start_time,'name',s.name,'subject',l.subject,'rev',v.revision,'mode',v.mode,'area',v.area,'extra',v.extra,'accepted',v.accepted,'decision',v.decision,'guardian',exists(select from public.student_guardians where student_id=s.id and teacher_id=s.teacher_id)) order by l.lesson_date,l.start_time),'[]')
 from public.lesson_records l join public.students s on s.id=l.student_id and s.teacher_id=l.owner_id
 left join tutor_private.visit_terms v on v.lesson=l.id and v.teacher=l.owner_id and v.student=s.id and v.stamp=jsonb_build_array(l.lesson_date,l.start_time,l.end_time,l.subject)
 where l.type='planned' and not s.is_archived and l.lesson_date between (now() at time zone 'Asia/Taipei')::date and (now() at time zone 'Asia/Taipei')::date+180
 and ((persona='teacher' and l.owner_id=who) or (v.lesson is not null and (
 (persona='parent' and exists(select from public.student_guardians where student_id=s.id and teacher_id=s.teacher_id and guardian_id=who))
 or (persona='student' and exists(select from public.student_links where student_id=s.id and teacher_id=s.teacher_id and user_id=who))))));
end;$$;
revoke all on function public.private_trials(uuid,text,text,date),public.visit_agreement(text,uuid,uuid,jsonb,text) from public,anon;
grant execute on function public.private_trials(uuid,text,text,date),public.visit_agreement(text,uuid,uuid,jsonb,text) to authenticated;
create function tutor_private.invalidate_visit() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (old.student_id,old.owner_id,old.lesson_date,old.start_time,old.end_time,old.subject,old.type)
 is distinct from (new.student_id,new.owner_id,new.lesson_date,new.start_time,new.end_time,new.subject,new.type) then
  update tutor_private.visit_terms set stamp='null'::jsonb, revision=gen_random_uuid() where lesson=new.id;
 end if;
 return new;
end;$$;
revoke all on function tutor_private.invalidate_visit() from public,anon,authenticated;
create trigger invalidate_visit after update on public.lesson_records for each row execute function tutor_private.invalidate_visit();
create function public.in_person_counts() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
 'trials',(select count(*) from tutor_private.trial_notes),
 'converted',(select count(*) from tutor_private.trial_notes where phase='已轉正式'),
 'waiting',(select count(*) from tutor_private.visit_terms v join public.lesson_records l on v.lesson=l.id and v.student=l.student_id and v.teacher=l.owner_id
 where l.type='planned' and l.lesson_date>=(now() at time zone 'Asia/Taipei')::date and v.decision='待確認'
 and v.stamp=jsonb_build_array(l.lesson_date,l.start_time,l.end_time,l.subject)),
 'locked',not has_function_privilege('authenticated','public.request_teacher(text,text)','execute') and not exists(select from public.find_teacher_pages('',null)));
$$;
revoke all on function public.in_person_counts() from public,anon,authenticated;
grant execute on function public.in_person_counts() to service_role;
commit;
