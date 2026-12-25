begin;
-- No new tables. A converted trial keeps its original student identifier even after archival.
alter table tutor_private.trial_notes add column converted_student uuid;
alter table tutor_private.visit_terms add column changed_at timestamptz;
alter table public.lesson_records add column visit_fee integer not null default 0 check(visit_fee between 0 and 10000);

create function public.convert_trial(item uuid, student_name text, course text, rate numeric)
returns uuid language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); note tutor_private.trial_notes%rowtype; sid uuid;
begin
 if not exists(select from public.profiles where id=who and roles_configured and 'teacher'=any(enabled_roles)) then raise exception 'teacher only';end if;
 select * into strict note from tutor_private.trial_notes where id=item and owner_id=who for update;
 if note.converted_student is not null then return note.converted_student; end if;
 if note.phase not in ('試教完成','已約試教','詢問') or nullif(btrim(student_name),'') is null
 or nullif(btrim(course),'') is null or length(course)>60 or length(student_name)>32
 or rate is null or rate not between 0 and 100000 or rate<>round(rate,2) then raise exception 'invalid trial';end if;
 -- Same workspace assignment, seat ledger and quota triggers as normal enrollment.
 perform pg_advisory_xact_lock(hashtext(who::text));
 if exists(select from public.students where teacher_id=who and not is_archived
  and lower(btrim(name))=lower(btrim(student_name))) then raise exception 'duplicate name';end if;
 insert into public.students(teacher_id,name,subject,hourly_rate)
 values(who,btrim(student_name),btrim(course),rate) returning id into sid;
 update tutor_private.trial_notes set converted_student=sid,phase='已轉正式' where id=item;
 return sid;
end;$$;
revoke all on function public.convert_trial(uuid,text,text,numeric) from public,anon;
grant execute on function public.convert_trial(uuid,text,text,numeric) to authenticated;

create or replace function tutor_private.pass_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare x tutor_private.pass_use%rowtype;
begin
 select * into x from tutor_private.pass_use where lesson=old.id and released is null for update;
 if not found then
  if tg_op='DELETE' then return old;end if;
  return new;
 end if;
 if tg_op='DELETE' then
  if x.used is not null then raise exception '已扣堂紀錄不可刪除';end if;
  update tutor_private.pass_use set released=clock_timestamp() where id=x.id;
  return old;
 end if;
 if (new.id,new.student_id,new.owner_id,new.workspace_id) is distinct from (old.id,old.student_id,old.owner_id,old.workspace_id)
 or (new.status<>'未付款' and not (old.type='lesson' and new.type='lesson' and old.visit_fee>0 and old.visit_fee=new.visit_fee)) then raise exception '請先解除套票';end if;
 if new.type='lesson' then
  if x.used is null then update tutor_private.pass_use set used=clock_timestamp() where id=x.id;end if;
 elsif new.type in ('leave','moved') then
  update tutor_private.pass_use set released=clock_timestamp() where id=x.id;
  new.hourly_rate:=x.original_rate;new.total_amount:=0;
  return new;
 elsif new.type='planned' and x.used is not null then
  update tutor_private.pass_use set used=null where id=x.id;
 elsif new.type<>'planned' then raise exception 'invalid state';
 end if;
 new.hourly_rate:=0;new.total_amount:=case when new.type='lesson' then new.visit_fee else 0 end;
 return new;
end;$$;

-- Only the owner may opt in, and only for the exact confirmed amount.
create function tutor_private.guard_visit_fee() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  if new.visit_fee<>0 then raise exception 'unconfirmed fee';end if;
  return new;
 end if;
 if old.visit_fee=0 and new.visit_fee=0 then return new;end if;
 if (new.student_id,new.owner_id,new.lesson_date,new.start_time,new.end_time,new.subject)
   is distinct from (old.student_id,old.owner_id,old.lesson_date,old.start_time,old.end_time,old.subject)
   or new.type not in ('planned','lesson') then
  if old.type='lesson' and new.type='lesson' then raise exception 'settled visit';end if;
  new.visit_fee:=0;
 elsif new.visit_fee is distinct from old.visit_fee then
  if auth.uid() is distinct from old.owner_id or old.type<>'planned' or new.type<>'planned'
    or (new.visit_fee<>0 and not exists(select from tutor_private.visit_terms v where v.lesson=old.id
      and v.teacher=old.owner_id and v.student=old.student_id and v.decision='同意' and v.extra=new.visit_fee
      and v.stamp=jsonb_build_array(old.lesson_date,old.start_time,old.end_time,old.subject))) then
    raise exception 'unconfirmed fee';
  end if;
 end if;
 if new.type='lesson' and (old.type='planned' or
   (new.hours,new.hourly_rate,new.total_amount) is distinct from (old.hours,old.hourly_rate,old.total_amount)) then
  new.total_amount:=round(new.hours*new.hourly_rate,2)+new.visit_fee;
 end if;
 return new;
end;$$;
revoke all on function tutor_private.guard_visit_fee() from public,anon,authenticated;
create trigger apply_visit_fee before insert or update on public.lesson_records
for each row execute function tutor_private.guard_visit_fee();

create or replace function public.private_trials(item uuid default null,label text default null,stage text default null,trial_day date default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid();
begin
 if not exists(select from public.profiles where id=who and 'teacher'=any(enabled_roles)) then raise exception 'teacher only';end if;
 if stage is not null then
  perform pg_advisory_xact_lock(hashtext(who::text));
  if stage='已轉正式' then raise exception 'use convert_trial';end if;
  if item is null then
   if (select count(*) from tutor_private.trial_notes where owner_id=who)>=100 then raise exception 'limit';end if;
   insert into tutor_private.trial_notes(owner_id,alias,phase,day) values(who,btrim(label),stage,trial_day);
  elsif stage='移除' then
   delete from tutor_private.trial_notes where owner_id=who and id=item;
  else
   update tutor_private.trial_notes set phase=stage,day=trial_day where converted_student is null and owner_id=who and id=item;
  end if;
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'converted',converted_student,'label',alias,'stage',phase,'day',day) order by day,id),'[]') from tutor_private.trial_notes where owner_id=who);
end;$$;

create or replace function public.visit_agreement(persona text,lid uuid default null,rev uuid default null,proposal jsonb default null,answer text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); rec public.lesson_records%rowtype; oldrev uuid;
begin
 if who is null or persona not in ('teacher','student','parent') or persona is null then raise exception 'invalid';end if;
 if lid is not null then
  select * into strict rec from public.lesson_records where id=lid and type='planned' and lesson_date>=(now() at time zone 'Asia/Taipei')::date for update;
  if not exists(select from public.students where id=rec.student_id and teacher_id=rec.owner_id and not is_archived) then raise exception 'unavailable';end if;
  select revision into oldrev from tutor_private.visit_terms where lesson=lid and stamp=jsonb_build_array(rec.lesson_date,rec.start_time,rec.end_time,rec.subject) and student=rec.student_id and teacher=rec.owner_id;
  if rev is distinct from oldrev then raise exception 'stale';end if;
  if persona='teacher' and who=rec.owner_id and answer in ('納入','撤銷') then
   if oldrev is null then raise exception 'missing agreement';end if;
   update public.lesson_records l set visit_fee=case when answer='納入' then v.extra else 0 end
    from tutor_private.visit_terms v where l.id=lid and v.lesson=l.id and v.revision=rev
    and ((answer='納入' and v.decision='同意' and v.extra>0 and l.visit_fee=0)
     or (answer='撤銷' and l.visit_fee>0));
   if not found then raise exception 'stale';end if;
   update tutor_private.visit_terms set revision=gen_random_uuid() where lesson=lid;
  elsif persona='teacher' and who=rec.owner_id and proposal is not null then
   if rec.visit_fee>0 then raise exception 'remove fee first';end if;
   insert into tutor_private.visit_terms(lesson,teacher,student,mode,area,extra,stamp,changed_at)
   values(lid,who,rec.student_id,proposal->>'mode',btrim(proposal->>'area'),(proposal->>'extra')::int,jsonb_build_array(rec.lesson_date,rec.start_time,rec.end_time,rec.subject),now())
   on conflict(lesson) do update set changed_at=now(),accepted=case when oldrev is not null then visit_terms.accepted end,teacher=excluded.teacher,student=excluded.student,revision=gen_random_uuid(),mode=excluded.mode,area=excluded.area,extra=excluded.extra,decision='待確認',stamp=excluded.stamp;
  elsif who<>rec.owner_id and answer in ('同意','需調整') and (
   (persona='parent' and exists(select from public.student_guardians where student_id=rec.student_id and teacher_id=rec.owner_id and guardian_id=who))
   or (persona='student' and exists(select from public.student_links where student_id=rec.student_id and teacher_id=rec.owner_id and user_id=who)
   and not exists(select from public.student_guardians where student_id=rec.student_id and teacher_id=rec.owner_id))) then
   update tutor_private.visit_terms set decision=answer,changed_at=now(),
    accepted=case when answer='同意' then jsonb_build_object('mode',mode,'area',area,'extra',extra) else accepted end,
    revision=gen_random_uuid() where lesson=lid and revision=rev and decision='待確認';
   if not found then raise exception 'stale';end if;
  else raise exception 'denied';end if;
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'day',l.lesson_date,'time',l.start_time,'name',s.name,'subject',l.subject,'rev',v.revision,'mode',v.mode,'area',v.area,'extra',v.extra,'fee',l.visit_fee,'changed',v.changed_at,'accepted',v.accepted,'decision',v.decision,'guardian',exists(select from public.student_guardians where student_id=s.id and teacher_id=s.teacher_id)) order by l.lesson_date,l.start_time),'[]')
 from public.lesson_records l join public.students s on s.id=l.student_id and s.teacher_id=l.owner_id
 left join tutor_private.visit_terms v on v.lesson=l.id and v.teacher=l.owner_id and v.student=s.id and v.stamp=jsonb_build_array(l.lesson_date,l.start_time,l.end_time,l.subject)
 where l.type='planned' and not s.is_archived and l.lesson_date between (now() at time zone 'Asia/Taipei')::date and (now() at time zone 'Asia/Taipei')::date+180
 and ((persona='teacher' and l.owner_id=who) or (v.lesson is not null and (
 (persona='parent' and exists(select from public.student_guardians where student_id=s.id and teacher_id=s.teacher_id and guardian_id=who))
 or (persona='student' and exists(select from public.student_links where student_id=s.id and teacher_id=s.teacher_id and user_id=who))))));
end;$$;
create or replace function public.in_person_counts() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
 'trials',(select count(*) from tutor_private.trial_notes),
 'converted',(select count(*) from tutor_private.trial_notes where phase='已轉正式'),
 'enrolled',(select count(*) from tutor_private.trial_notes where converted_student is not null),
 'fees',(select count(*) from public.lesson_records where type='planned' and visit_fee>0),
 'waiting',(select count(*) from tutor_private.visit_terms v join public.lesson_records l on v.lesson=l.id and v.student=l.student_id and v.teacher=l.owner_id
 where l.type='planned' and l.lesson_date>=(now() at time zone 'Asia/Taipei')::date and v.decision='待確認'
 and v.stamp=jsonb_build_array(l.lesson_date,l.start_time,l.end_time,l.subject)),
 'locked',not has_function_privilege('authenticated','public.request_teacher(text,text)','execute') and not exists(select from public.find_teacher_pages('',null)));
$$;

-- Use the existing opted-in Google test channel. Never put place, amount or names in mail.
alter view tutor_private.event_candidates rename to event_candidates_before_visit;
create view tutor_private.event_candidates as
select * from tutor_private.event_candidates_before_visit
union all
select distinct q.uid,u.email,'change'::text,'visit:'||v.lesson::text||':'||extract(epoch from v.changed_at)::text
from tutor_private.visit_terms v
join public.lesson_records l on l.id=v.lesson and l.student_id=v.student and l.owner_id=v.teacher
join public.students s on s.id=v.student and s.teacher_id=v.teacher and not s.is_archived
join tutor_private.renew_qa q on (
 (v.decision<>'待確認' and q.uid=v.teacher) or
 (v.decision='待確認' and q.uid<>v.teacher and (
  exists(select from public.student_guardians g where g.student_id=v.student and g.teacher_id=v.teacher and g.guardian_id=q.uid)
  or exists(select from public.student_links a where a.student_id=v.student and a.teacher_id=v.teacher and a.user_id=q.uid))))
join auth.users u on u.id=q.uid and q.address=u.email and u.email_confirmed_at is not null and u.deleted_at is null
where q.expires>now() and q.events_since<=v.changed_at and v.changed_at>=now()-interval '24 hours'
 and l.type='planned' and l.lesson_date>=(now() at time zone 'Asia/Taipei')::date
 and v.stamp=jsonb_build_array(l.lesson_date,l.start_time,l.end_time,l.subject);
revoke all on tutor_private.event_candidates from public,anon,authenticated;
commit;
