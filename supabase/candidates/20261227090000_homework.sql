-- Personal tutoring only. Team membership and a UI role never grant access.
-- Roll back UI first. To disable the RPCs without dropping work already submitted:
-- revoke execute on function public.homework_list(text,uuid,uuid,boolean),
--   public.assign_homework(uuid,text,text,timestamptz), public.homework_action(uuid,text,text)
--   from authenticated;
-- Reapply this file to restore access. Include tutor_private.homework_tasks in restore checks.
begin;
create table if not exists tutor_private.homework_tasks(
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null,
 teacher_id uuid not null,
 title text not null check(char_length(btrim(title)) between 1 and 90),
 instructions text not null default '' check(char_length(instructions)<=800),
 due_at timestamptz not null,
 created_at timestamptz not null default now(),
 submitted_at timestamptz,
 submitted_by uuid references auth.users(id) on delete set null,
 answer text check(char_length(answer)<=1000),
 reviewed_at timestamptz,
 cancelled_at timestamptz,
 foreign key(student_id,teacher_id) references public.students(id,teacher_id) on delete cascade,
 check(due_at>created_at),
 check(cancelled_at is null or submitted_at is null),
 check(submitted_at is not null or (reviewed_at is null and submitted_by is null and answer is null))
);
create unique index if not exists homework_distinct_task on tutor_private.homework_tasks(student_id,due_at,title)
 where cancelled_at is null;
create index if not exists homework_owner_due on tutor_private.homework_tasks(teacher_id,due_at)
 where cancelled_at is null;
alter table tutor_private.homework_tasks enable row level security;
revoke all on tutor_private.homework_tasks from public,anon,authenticated,service_role;

create or replace function public.homework_list(persona text, child uuid default null,
 instructor uuid default null, compact boolean default false)
returns jsonb language sql stable security definer set search_path='' as $$
 with allowed as (
  select h.id,h.student_id,s.name as student_name,s.subject,case when btrim(w.name)<>'我的家教空間'
     and w.name!~* '[@＠]|https?://|www[.]|[[:cntrl:]]'
     and length(regexp_replace(w.name,'[^0-9０-９]','','g'))<8 then btrim(w.name) end as teacher_name,
   h.title,h.due_at,h.submitted_at,h.reviewed_at,
   case when persona in ('student','teacher') and not compact then h.instructions end as instructions,
   case when not compact and (persona='teacher' or (persona='student' and h.submitted_by=auth.uid()))
     then h.answer end as answer
  from tutor_private.homework_tasks h
  join public.students s on s.id=h.student_id and s.teacher_id=h.teacher_id
  join public.workspaces w on w.id=s.workspace_id and w.owner_id=s.teacher_id
  where not s.is_archived and h.cancelled_at is null
   and (child is null or h.student_id=child)
   and (instructor is null or h.teacher_id=instructor)
   and (not compact or h.reviewed_at is null)
   and ((persona='teacher' and h.teacher_id=auth.uid())
   or (persona='student' and exists(select from public.student_links l
    where l.user_id=auth.uid() and l.teacher_id=h.teacher_id and l.student_id=h.student_id))
   or (persona='parent' and exists(select from public.student_guardians g
    where g.guardian_id=auth.uid() and g.teacher_id=h.teacher_id and g.student_id=h.student_id)))
 )
 select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(a)) order by
  (a.reviewed_at is not null),(a.submitted_at is not null),case when a.submitted_at is null then a.due_at end,
  a.submitted_at desc,a.id),'[]'::jsonb)
 from allowed a
$$;

create or replace function public.assign_homework(sid uuid, label text, details text, deadline timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); task uuid;
begin
 if who is null or not exists(
  select from public.students s join public.workspaces w on w.id=s.workspace_id and w.owner_id=s.teacher_id
  where s.id=sid and s.teacher_id=who and not s.is_archived for update of s
 ) then raise exception 'homework denied'; end if;
 if deadline is null or deadline<=now() or deadline>now()+interval '2 years' then raise exception 'homework deadline';end if;
 if coalesce(btrim(label),'')='' or char_length(btrim(label))>90 or char_length(btrim(details))>800 then raise exception 'homework length';end if;
 insert into tutor_private.homework_tasks(student_id,teacher_id,title,instructions,due_at)
 values(sid,who,btrim(label),coalesce(btrim(details),''),deadline)
 on conflict (student_id,due_at,title) where cancelled_at is null do nothing returning id into task;
 if task is null then
  select id into task from tutor_private.homework_tasks
   where student_id=sid and teacher_id=who and title=btrim(label) and due_at=deadline
    and instructions=coalesce(btrim(details),'') and cancelled_at is null;
  if task is null then raise exception 'homework duplicate';end if;
 end if;
 return task;
end$$;

create or replace function public.homework_action(task uuid, operation text, response text default null)
returns void language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); item tutor_private.homework_tasks%rowtype;
begin
 -- Homework responses stay private to the submitter and their teacher.
 select h.* into item from tutor_private.homework_tasks h
 join public.students s on s.id=h.student_id and s.teacher_id=h.teacher_id
 join public.workspaces w on w.id=s.workspace_id and w.owner_id=s.teacher_id
 where h.id=task and h.cancelled_at is null and not s.is_archived
  and ((operation in ('review','cancel') and h.teacher_id=who) or
   (operation='submit' and exists(select from public.student_links l
     where l.user_id=who and l.teacher_id=h.teacher_id and l.student_id=h.student_id)))
 for update of h for share of s;
 if who is null or not found then raise exception 'homework denied';end if;
 if operation='submit' and item.submitted_at is null then
  if char_length(btrim(response))>1000 then raise exception 'homework length'; end if;
  perform from public.student_links l
   where l.user_id=who and l.teacher_id=item.teacher_id and l.student_id=item.student_id for share;
  if not found then raise exception 'homework denied'; end if;
  update tutor_private.homework_tasks set submitted_at=now(),submitted_by=who,answer=nullif(btrim(response),'') where id=task;
 elsif operation='review' and item.submitted_at is not null and item.reviewed_at is null then
  update tutor_private.homework_tasks set reviewed_at=now() where id=task;
 elsif operation='cancel' and item.submitted_at is null then
  update tutor_private.homework_tasks set cancelled_at=now() where id=task;
 else raise exception 'homework changed'; end if;
end$$;
revoke all on function public.homework_list(text,uuid,uuid,boolean),
 public.assign_homework(uuid,text,text,timestamptz),public.homework_action(uuid,text,text) from public,anon;
grant execute on function public.homework_list(text,uuid,uuid,boolean),
 public.assign_homework(uuid,text,text,timestamptz),public.homework_action(uuid,text,text) to authenticated;
commit;
