begin;
create table tutor_private.open_slots(
 id uuid primary key default gen_random_uuid(),
 teacher uuid not null references auth.users on delete cascade,
 day date not null, starts time not null, ends time not null,
 subject text not null check(length(btrim(subject)) between 1 and 60),
 lesson uuid references public.lesson_records on delete set null,
 closed boolean not null default false,
 check(ends>starts and ends-starts between interval '15 minutes' and interval '4 hours'
  and extract(second from starts)=0 and extract(second from ends)=0)
);
create index on tutor_private.open_slots(teacher,day);
create table tutor_private.slot_queue(
 slot uuid references tutor_private.open_slots on delete cascade,
 link uuid references public.student_links on delete cascade,
 joined timestamptz not null default clock_timestamp(), primary key(slot,link)
);
alter table tutor_private.open_slots enable row level security;
alter table tutor_private.slot_queue enable row level security;
revoke all on tutor_private.open_slots,tutor_private.slot_queue from public,anon,authenticated;

create function tutor_private.slot_busy(person uuid,d date,a time,b time)
returns boolean language sql stable set search_path='' as $$
 with mine as (select student_id from public.student_links where user_id=person)
 select exists(select from public.lesson_records l where l.lesson_date=d
  and (l.owner_id=person or l.student_id in (select * from mine))
  and l.type in ('lesson','planned') and l.start_time<to_char(b,'HH24:MI') and l.end_time>to_char(a,'HH24:MI'))
 or exists(select from public.recurring_schedules r
  where (r.teacher_id=person or r.student_id in (select * from mine))
  and r.start_time<to_char(b,'HH24:MI') and r.end_time>to_char(a,'HH24:MI')
  and ((d>=r.starts_on and d<=coalesce(r.ends_on,d) and (r.cancelled_from is null or d<r.cancelled_from)
  and extract(isodow from d)=any(r.weekdays)
  and ((date_trunc('week',d::timestamp)::date-date_trunc('week',r.starts_on::timestamp)::date)/7)%r.every_weeks=0
  and not exists(select from public.schedule_exceptions x where x.schedule_id=r.id and x.original_date=d)
  and not exists(select from public.lesson_records l where l.schedule_id=r.id and l.scheduled_date=d))
  or exists(select from public.schedule_exceptions x where x.schedule_id=r.id and x.moved_to=d and x.action='reschedule'
   and not exists(select from public.lesson_records l where l.schedule_id=r.id and l.scheduled_date=x.original_date))))
 or exists(select from public.v5_team_lessons l where l.status<>'cancelled'
  and (l.teacher_user_id=person or exists(select from tutor_private.v5_team_student_auth_links t
   where t.student_id=l.student_id and t.team_id=l.team_id and t.auth_user_id=person and t.revoked_at is null))
  and l.lesson_start<((d+b) at time zone 'Asia/Taipei') and l.lesson_end>((d+a) at time zone 'Asia/Taipei'));
$$;
revoke all on function tutor_private.slot_busy(uuid,date,time,time) from public,anon,authenticated;

create function public.offer_time(d date,a time,b time,topic text)
returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();sid uuid;
begin
 if not exists(select from public.profiles where id=u and 'teacher'=any(enabled_roles) and roles_configured)
 or not exists(select from public.workspaces where owner_id=u)
 then raise exception 'teacher required';end if;
 perform pg_advisory_xact_lock(hashtext(u::text),d-date '2000-01-01');
 if (d+a) at time zone 'Asia/Taipei' not between now()+interval '15 min' and now()+interval '180 days'
 or tutor_private.slot_busy(u,d,a,b)
 or exists(select from tutor_private.open_slots where teacher=u and day=d and not closed and starts<b and ends>a)
 then raise exception 'unavailable';end if;
 insert into tutor_private.open_slots(teacher,day,starts,ends,subject) values(u,d,a,b,btrim(topic)) returning id into sid;
 return sid;
end;$$;

create function public.choose_time(sid uuid,action text,student uuid default null)
returns text language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();s tutor_private.open_slots%rowtype; st public.students%rowtype;
 link_id uuid; first_link uuid; lid uuid; duration numeric;
begin
 select * into strict s from tutor_private.open_slots where id=sid and not closed for update;
 if u=s.teacher and action='close' then
  update tutor_private.open_slots set closed=true where id=sid;
  delete from tutor_private.slot_queue where slot=sid;
  return 'closed';
 end if;
 select id into strict link_id from public.student_links where user_id=u and student_id=student and teacher_id=s.teacher for share;
 if action='withdraw' then
  delete from tutor_private.slot_queue where slot=sid and link=link_id;
  return 'withdrawn';
 end if;
 select * into strict st from public.students where id=student and teacher_id=s.teacher and not is_archived for share;
 if (s.day+s.starts) at time zone 'Asia/Taipei'<=now() then raise exception 'expired';end if;
 if action='wait' and s.lesson is not null and not exists(select from public.lesson_records where id=s.lesson and student_id=st.id) then
  insert into tutor_private.slot_queue(slot,link) values(sid,link_id) on conflict do nothing;
  return 'waiting';
 end if;
 if action is distinct from 'book' or s.lesson is not null then raise exception 'unavailable';end if;
 select q.link into first_link from tutor_private.slot_queue q join public.student_links l on l.id=q.link
 join public.students x on x.id=l.student_id and not x.is_archived
 where q.slot=sid order by q.joined,q.link limit 1;
 if first_link is not null and first_link<>link_id then raise exception 'reserved';end if;
 perform pg_advisory_xact_lock(hashtext(least(u,s.teacher)::text),s.day-date '2000-01-01');
 perform pg_advisory_xact_lock(hashtext(greatest(u,s.teacher)::text),s.day-date '2000-01-01');
 if tutor_private.slot_busy(s.teacher,s.day,s.starts,s.ends) or tutor_private.slot_busy(u,s.day,s.starts,s.ends)
 then raise exception 'conflict';end if;
 duration:=extract(epoch from (s.ends-s.starts))/3600;
 insert into public.lesson_records(owner_id,student_id,workspace_id,student,lesson_date,subject,start_time,end_time,hours,hourly_rate,total_amount,type)
 values(s.teacher,student,st.workspace_id,st.name,s.day,s.subject,to_char(s.starts,'HH24:MI'),to_char(s.ends,'HH24:MI'),
 round(duration,2),st.hourly_rate,round(duration*st.hourly_rate,2),'planned') returning id into lid;
 update tutor_private.open_slots set lesson=lid where id=sid;
 delete from tutor_private.slot_queue where slot=sid and link=link_id;
 return 'booked';
end;$$;
revoke all on function public.offer_time(date,time,time,text),public.choose_time(uuid,text,uuid) from public,anon;
grant execute on function public.offer_time(date,time,time,text),public.choose_time(uuid,text,uuid) to authenticated;
create function tutor_private.release_time() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update tutor_private.open_slots set lesson=null,closed=closed or (new.type='leave' and new.leave_source='teacher')
 where lesson=new.id and (new.type in ('leave','moved') or day<>new.lesson_date
  or new.start_time is distinct from to_char(starts,'HH24:MI') or new.end_time is distinct from to_char(ends,'HH24:MI'));
 return new;
end;$$;
revoke all on function tutor_private.release_time() from public,anon,authenticated;
create trigger release_booked_time after update of type,lesson_date,start_time,end_time on public.lesson_records
 for each row execute function tutor_private.release_time();

create function public.my_open_times(as_teacher boolean)
returns table(slot_id uuid,student_id uuid,display_name text,day date,starts time,ends time,subject text,availability text)
language sql stable security definer set search_path='' as $$
 select s.id,l.student_id,coalesce(p.display_name,'老師')::text,s.day,s.starts,s.ends,s.subject,
 case when as_teacher then case when s.lesson is null then 'open' else 'taken' end
  when r.student_id=l.student_id then 'mine'
  when s.lesson is null and (f.link is null or f.link=l.id) then 'open'
  when exists(select from tutor_private.slot_queue q where q.slot=s.id and q.link=l.id) then 'waiting'
  when s.lesson is null then 'reserved' else 'taken' end
 from tutor_private.open_slots s join public.profiles p on p.id=s.teacher
 left join public.student_links l on not as_teacher and l.teacher_id=s.teacher and l.user_id=auth.uid()
 left join public.lesson_records r on r.id=s.lesson
 left join lateral (select q.link from tutor_private.slot_queue q join public.student_links z on z.id=q.link
  join public.students x on x.id=z.student_id and not x.is_archived
  where q.slot=s.id order by q.joined,q.link limit 1) f on true
 where not s.closed and (s.day+s.starts) at time zone 'Asia/Taipei'>now()
 and ((as_teacher and s.teacher=auth.uid()) or (not as_teacher and exists(
  select from public.students st where st.id=l.student_id and not st.is_archived)))
 order by s.day,s.starts,s.id
$$;
revoke all on function public.my_open_times(boolean) from public,anon;
grant execute on function public.my_open_times(boolean) to authenticated;
commit;
