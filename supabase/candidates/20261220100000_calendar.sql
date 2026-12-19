begin;
-- Calendar clients may only move the teacher's own unpaid, single, upcoming lesson.
create function public.move_calendar_lesson(lid uuid,revision timestamptz,d date,a time,b time)
returns void language plpgsql security definer set search_path='' as $$
declare l public.lesson_records%rowtype; actor uuid:=auth.uid();
begin
 select * into strict l from public.lesson_records where id=lid and owner_id=actor
 and type='planned' and schedule_id is null and status='未付款' and updated_at=revision for update;
 if a is null or b is null or d is null or a>=b or extract(second from a)<>0 or extract(second from b)<>0
 or (d+a) at time zone 'Asia/Taipei' not between now() and now()+interval '180 days'
 or l.start_time is null or l.end_time is null
 or (l.lesson_date+l.start_time::time) at time zone 'Asia/Taipei'<=now()
 or b-a<>l.end_time::time-l.start_time::time
 or exists(select from public.payment_batch_items where lesson_id=lid)
 or not exists(select from public.students where id=l.student_id and teacher_id=actor and not is_archived)
 or not exists(select from public.profiles where id=actor and 'teacher'=any(enabled_roles) and roles_configured)
 then raise exception 'locked';end if;
 perform pg_advisory_xact_lock(hashtext(actor::text),d-date '2000-01-01');
 if exists(select from public.v5_team_lessons t where t.teacher_user_id=actor and t.status<>'cancelled'
   and t.lesson_start<(d+b) at time zone 'Asia/Taipei' and t.lesson_end>(d+a) at time zone 'Asia/Taipei')
 or exists(select from tutor_private.open_slots s where s.teacher=actor and s.day=d and not s.closed
   and s.lesson is distinct from lid and s.starts<b and s.ends>a)
 then raise exception 'conflict';end if;
 update public.lesson_records set lesson_date=d,start_time=to_char(a,'HH24:MI'),end_time=to_char(b,'HH24:MI')
 where id=lid;
end;$$;
revoke all on function public.move_calendar_lesson(uuid,timestamptz,date,time,time) from public,anon;
grant execute on function public.move_calendar_lesson(uuid,timestamptz,date,time,time) to authenticated;
commit;
