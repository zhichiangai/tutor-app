begin;
create table tutor_private.classrooms(
 lesson uuid primary key references public.lesson_records on delete cascade,
 meet text check(meet ~ '^https://meet[.]google[.]com/[a-z]{3}-[a-z]{4}-[a-z]{3}$'),
 ticket uuid unique, expires timestamptz,
 checked_at timestamptz, checked_by uuid references auth.users on delete set null
);
alter table tutor_private.classrooms enable row level security;
revoke all on tutor_private.classrooms from public,anon,authenticated;

create function public.classroom_times(teaching boolean)
returns table(lesson uuid,subject text,day date,starts text,ends text,student_name text,meet text,checked_at timestamptz,available boolean)
language sql stable security definer set search_path='' as $$
 select l.id,l.subject::text,l.lesson_date,l.start_time,l.end_time,s.name::text,c.meet,c.checked_at,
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

create function public.configure_room(lid uuid,issue boolean,address text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare k uuid; in_session boolean;
begin
 perform 1 from public.lesson_records where id=lid and owner_id=auth.uid() for update;
 if not found then raise exception 'unavailable';end if;
 select available into strict in_session from public.classroom_times(true) where lesson=lid;
 if issue then
  if not in_session then raise exception 'outside class';end if;
  k:=gen_random_uuid();
  insert into tutor_private.classrooms(lesson,ticket,expires) values(lid,k,now()+interval '10 minutes')
  on conflict(lesson) do update set ticket=excluded.ticket,expires=excluded.expires where tutor_private.classrooms.checked_at is null;
  if not found then raise exception 'already checked';end if;
 else
  insert into tutor_private.classrooms(lesson,meet) values(lid,nullif(btrim(address),''))
  on conflict(lesson) do update set meet=excluded.meet;
 end if;
 return k;
end;$$;

create function public.attend_room(code uuid,confirm_attendance boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare lid uuid; row_data record;
begin
 select lesson into strict lid from tutor_private.classrooms where ticket=code and expires>now();
 perform 1 from public.lesson_records where id=lid for share;
 perform 1 from public.student_links sl join public.lesson_records l on l.student_id=sl.student_id
 where l.id=lid and sl.user_id=auth.uid() for share of sl;
 if not found then raise exception 'unavailable';end if;
 select * into strict row_data from public.classroom_times(false) where lesson=lid and available;
 if confirm_attendance then
  update tutor_private.classrooms set checked_at=now(),checked_by=auth.uid(),ticket=null,expires=null
  where lesson=lid and ticket=code and expires>now() and checked_at is null;
  if not found then raise exception 'unavailable';end if;
 end if;
 return jsonb_build_object('subject',row_data.subject,'day',row_data.day,'starts',row_data.starts,'confirmed',confirm_attendance);
end;$$;
create function tutor_private.reset_room() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (old.student_id,old.owner_id,old.lesson_date,old.start_time,old.end_time,old.type)
 is distinct from (new.student_id,new.owner_id,new.lesson_date,new.start_time,new.end_time,new.type) then
  update tutor_private.classrooms set ticket=null,expires=null,
   meet=case when (old.student_id,old.owner_id) is distinct from (new.student_id,new.owner_id) then null else meet end,
   checked_at=case when new.type='lesson' and old.student_id=new.student_id and old.owner_id=new.owner_id then checked_at end,
   checked_by=case when new.type='lesson' and old.student_id=new.student_id and old.owner_id=new.owner_id then checked_by end
   where lesson=old.id;
 end if;
 return new;
end;$$;
create trigger reset_classroom after update on public.lesson_records for each row execute function tutor_private.reset_room();
revoke all on function tutor_private.reset_room() from public,anon,authenticated;
revoke all on function public.classroom_times(boolean),public.configure_room(uuid,boolean,text),public.attend_room(uuid,boolean) from public,anon;
grant execute on function public.classroom_times(boolean),public.configure_room(uuid,boolean,text),public.attend_room(uuid,boolean) to authenticated;
commit;
