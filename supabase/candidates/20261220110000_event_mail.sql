begin;
-- A second explicit opt-in is required for site events.
alter table tutor_private.renew_qa add column events_since timestamptz;
create view tutor_private.event_candidates as
with recipients as (
 select q.uid,u.email,q.events_since from tutor_private.renew_qa q join auth.users u on u.id=q.uid
 where q.address=u.email and q.expires>now() and q.events_since<=now()
 and u.email_confirmed_at is not null and u.deleted_at is null
), audience as (
 select student_id,teacher_id,user_id uid from public.student_links
 union select student_id,teacher_id,guardian_id from public.student_guardians
 union select id,teacher_id,teacher_id from public.students
), lessons as (
 select r.uid,r.email,l.id,l.lesson_date,l.updated_at,l.type,r.events_since,
 case when l.start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
 (l.lesson_date+l.start_time::time) at time zone 'Asia/Taipei' end starts
 from recipients r join audience a using(uid)
 join public.students s on s.id=a.student_id and s.teacher_id=a.teacher_id and not s.is_archived
 join public.lesson_records l on l.student_id=s.id and l.owner_id=s.teacher_id
), invites as (
 select i.id,i.student_id,i.teacher_id,i.email,i.created_at,'student' kind from public.student_invites i
 where not exists(select from public.student_links x where x.student_id=i.student_id)
 union all
 select i.id,i.student_id,i.teacher_id,i.email,i.created_at,'parent' from public.guardian_invites i
 where not exists(select from public.student_guardians x where x.invite_id=i.id)
)
select r.uid,r.email,i.kind,i.id::text ref from invites i join recipients r using(email)
join public.students s on s.id=i.student_id and s.teacher_id=i.teacher_id and not s.is_archived
where i.created_at>=greatest(r.events_since,now()-interval '48 hours')
union all
select r.uid,r.email,'request',q.id::text from tutor_private.valid_page_requests q
join recipients r on r.uid=q.teacher
join public.profiles p on p.id=q.teacher and 'teacher'=any(p.enabled_roles)
where q.created>=r.events_since
union all
select r.uid,r.email,'turn',s.id::text||':'||extract(epoch from q.priority_until)::text
from tutor_private.active_queue q join recipients r on r.uid=q.user_id
join tutor_private.open_slots s on s.id=q.slot
where not s.closed and s.lesson is null and q.place=1 and q.priority_until>now()
and (s.day+s.starts) at time zone 'Asia/Taipei'>now()
union all
select uid,email,'change',id::text||':'||extract(epoch from updated_at)::text from lessons
where updated_at>=greatest(events_since,now()-interval '1 day') and type in ('planned','leave','moved')
and lesson_date>=(now() at time zone 'Asia/Taipei')::date
union all
select uid,email,case when starts<=now()+interval '1 hour' then 'hour' else 'day' end,
 id::text||':'||extract(epoch from starts)::text from lessons
where type='planned' and starts>now() and starts<=now()+interval '24 hours'
and (starts<=now()+interval '1 hour' or starts>now()+interval '23 hours')
union
select uid,email,'month',to_char(lesson_date,'YYYY-MM') from lessons
where type='lesson' and date_trunc('month',lesson_date::timestamp)=date_trunc('month',now() at time zone 'Asia/Taipei')-interval '1 month'
and extract(day from now() at time zone 'Asia/Taipei')=1;

create table tutor_private.event_delivery(
 uid uuid references auth.users on delete cascade, kind text, ref text,
 attempt uuid unique not null, tried timestamptz not null, tries int not null,
 state text not null check(state in ('sending','retry','review','sent')),
 primary key(uid,kind,ref)
);
alter table tutor_private.event_delivery enable row level security;
revoke all on tutor_private.event_candidates,tutor_private.event_delivery from public,anon,authenticated;
create function public.event_qa_exchange(action text,ticket uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare candidate record; token uuid;
begin
 if action='claim' and ticket is null then
  update tutor_private.event_delivery set state='review' where state='sending' and tried<now()-interval '15 minutes';
  delete from tutor_private.event_delivery where state='sent' and tried<now()-interval '90 days';
  select c.* into candidate from tutor_private.event_candidates c
  left join tutor_private.event_delivery d using(uid,kind,ref)
  where d.uid is null or (d.state='retry' and d.tried<=now()-interval '10 minutes'*d.tries)
  order by (c.kind='turn') desc,(c.kind='hour') desc,c.uid,c.kind,c.ref limit 1;
  if not found then return null;end if;
  insert into tutor_private.event_delivery as d values(candidate.uid,candidate.kind,candidate.ref,gen_random_uuid(),now(),1,'sending')
  on conflict(uid,kind,ref) do update set attempt=excluded.attempt,tried=now(),tries=d.tries+1,state='sending'
  where d.state='retry' and d.tried<=now()-interval '10 minutes'*d.tries returning attempt into token;
  if not found then return null;end if;
  return jsonb_build_object('attempt',token,'recipient',candidate.email,'kind',candidate.kind);
 elsif action='check' and ticket is not null then
  return (select jsonb_build_object('recipient',c.email) ||
   case when c.kind in ('student','parent') then jsonb_build_object('invite',c.ref,'role',c.kind)
    else '{}'::jsonb end from tutor_private.event_candidates c
   join tutor_private.event_delivery d using(uid,kind,ref)
   where d.attempt=ticket and d.state='sending' and d.tried>now()-interval '5 minutes');
 elsif action in ('sent','unknown','not_started') and ticket is not null then
  update tutor_private.event_delivery set state=case when action='sent' then 'sent'
   when action='not_started' and tries<3 then 'retry' else 'review' end
  where attempt=ticket and state='sending';
  return to_jsonb(found);
 end if;
 raise exception 'invalid mail request';
end;$$;
revoke all on function public.event_qa_exchange(text,uuid) from public,anon,authenticated;
grant execute on function public.event_qa_exchange(text,uuid) to service_role;
commit;
