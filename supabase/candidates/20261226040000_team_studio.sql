begin;
-- Team cards remain visible only to their owner and the current manager via roster RLS.
alter table public.v5_team_roster
 add column studio_name text not null default '' check(length(studio_name)<=50),
 add column skills text not null default '' check(length(skills)<=100),
 add column availability text not null default '' check(length(availability)<=160);
-- Handoff notes share the existing lesson's project-scoped teacher access.
alter table public.v5_team_lessons
 add column handoff text not null default '' check(length(handoff)<=600),
 add column handoff_seen boolean not null default true,
 add column handoff_revision integer not null default 0,
 add column replaced_teacher uuid;
create index team_student_window on public.v5_team_lessons(student_id,lesson_start,lesson_end)
 where status<>'cancelled';

create function public.studio_profile(p_team uuid,p_name text,p_skills text,p_time text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if nullif(btrim(p_name),'') is null then raise exception 'name required';end if;
 update public.v5_team_roster r set studio_name=btrim(p_name),skills=btrim(p_skills),availability=btrim(p_time)
 from public.v5_teams t join public.v5_workspace_entitlements e on e.workspace_id=t.anchor_workspace_id
 where t.id=p_team and e.plan_code='team' and r.workspace_id=t.anchor_workspace_id and r.user_id=auth.uid();
 if not found then raise exception 'membership required' using errcode='42501';end if;
end;$$;
revoke all on function public.studio_profile(uuid,text,text,text) from public,anon;
grant execute on function public.studio_profile(uuid,text,text,text) to authenticated;

-- Resolve roles on the server, including teams with no projects yet.
create function public.studio_overview() returns jsonb
language sql stable security definer set search_path='' as $$
 with linked as (
 select t.id,t.anchor_workspace_id as ws,g.manager_user_id=r.user_id manager,r.user_id as actor
 from public.v5_teams t join public.v5_workspace_entitlements e on e.workspace_id=t.anchor_workspace_id
 join public.v5_team_governance g on g.workspace_id=e.workspace_id
 join public.v5_team_roster r on r.workspace_id=e.workspace_id
 where e.plan_code='team' and r.user_id=auth.uid()
 ), queue as (
 select l.*,p.name project,s.display_name student
 from linked a join public.v5_team_lessons l on l.team_id=a.id
 join public.v5_team_students s on s.id=l.student_id and s.team_id=l.team_id
 join public.v5_team_projects p on p.id=l.project_id and p.team_id=l.team_id
 where l.status='scheduled' and p.status='active' and not s.is_archived
 and (a.manager or (l.teacher_user_id=a.actor and exists(
  select from public.v5_team_project_members m where m.workspace_id=a.ws
   and m.project_id=l.project_id and m.user_id=a.actor)))
 )
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',a.id,'workspace',a.ws,'manager',a.manager,
 'today',(select count(*) from queue q where q.team_id=a.id and
  (q.lesson_start at time zone 'Asia/Taipei')::date=(now() at time zone 'Asia/Taipei')::date),
 'overdue',(select count(*) from queue q where q.team_id=a.id and q.lesson_end<=now()),
 'unread',(select count(*) from queue q where q.team_id=a.id and not q.handoff_seen),
 'lessons',coalesce((select jsonb_agg(to_jsonb(k)) from
  (select q.id,q.project_id,q.teacher_user_id,q.project,q.student,q.subject,q.lesson_start,q.lesson_end,
          q.handoff,q.handoff_seen,q.handoff_revision,q.replaced_teacher
   from queue q where q.team_id=a.id order by q.handoff_seen,q.lesson_end<=now(),q.lesson_start,q.id limit 12) k),'[]'::jsonb))
 order by a.manager desc,a.id),'[]'::jsonb) from linked a
$$;
revoke all on function public.studio_overview() from public,anon;
grant execute on function public.studio_overview() to authenticated;

-- ops_guard already serializes teacher bookings across personal, recurring and
-- team lessons. Lock the student too so two teachers cannot book them at once.
create function tutor_private.studio_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare a timestamp:=new.lesson_start at time zone 'Asia/Taipei'; b timestamp:=new.lesson_end at time zone 'Asia/Taipei';
begin
 if tg_op='INSERT' and (new.handoff<>'' or not new.handoff_seen or new.handoff_revision<>0 or new.replaced_teacher is not null)
 then raise exception 'invalid handoff' using errcode='42501';end if;
 if new.status='cancelled' then return new;end if;
 if tg_op='UPDATE' and old.status<>'cancelled' and (old.teacher_user_id,old.lesson_start,old.lesson_end)
   is not distinct from (new.teacher_user_id,new.lesson_start,new.lesson_end) then return new;end if;
 perform 1 from public.v5_team_projects p
 join public.v5_team_governance g on g.workspace_id=p.workspace_id
 join public.v5_workspace_entitlements e on e.workspace_id=p.workspace_id
 join public.v5_team_project_members m on m.project_id=p.id and m.workspace_id=p.workspace_id
 join public.v5_team_roster r on r.workspace_id=m.workspace_id and r.user_id=m.user_id
 join public.v5_team_enrollments n on n.team_id=p.team_id and n.project_id=p.id
 join public.v5_team_students s on s.team_id=p.team_id and s.id=n.student_id
 where p.team_id=new.team_id and p.id=new.project_id and p.status='active' and e.plan_code='team'
 and m.user_id=new.teacher_user_id and n.student_id=new.student_id and not s.is_archived
 and (g.manager_user_id=auth.uid() or m.user_id=auth.uid())
 for share of m,r,p,g,e,s;
 if not found then raise exception 'assignment required' using errcode='42501';end if;
 if b<=a or b-a>interval '24 hours' then raise exception 'invalid lesson duration' using errcode='22023';end if;
 perform pg_advisory_xact_lock(12502,hashtext(new.student_id::text));
 if exists(select from public.v5_team_lessons t where t.status<>'cancelled' and t.id<>new.id
    and t.student_id=new.student_id
    and t.lesson_start<new.lesson_end and t.lesson_end>new.lesson_start)
 then raise exception 'team time conflict' using errcode='23P01';end if;
 return new;
end;$$;
revoke all on function tutor_private.studio_guard() from public,anon,authenticated;
create trigger studio_schedule_guard before insert or update of teacher_user_id,lesson_start,lesson_end,status
 on public.v5_team_lessons for each row execute function tutor_private.studio_guard();

-- Only a current manager can change teacher. A member may leave a note for
-- their own class. Only the incoming teacher acknowledges the current revision.
create function public.studio_handoff(p_team uuid,p_lesson uuid,p_revision integer,p_teacher uuid,p_note text,p_ack boolean)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); manager boolean; l public.v5_team_lessons%rowtype;
begin
 select g.manager_user_id=actor into manager from public.v5_teams t
 join public.v5_workspace_entitlements e on e.workspace_id=t.anchor_workspace_id
 join public.v5_team_governance g on g.workspace_id=t.anchor_workspace_id
 join public.v5_team_roster r on r.workspace_id=t.anchor_workspace_id
 where t.id=p_team and e.plan_code='team' and r.user_id=actor for share of g,e,r;
 if not found then raise exception 'membership required' using errcode='42501';end if;
 select x.* into l from public.v5_team_lessons x
 join public.v5_team_projects p on p.team_id=x.team_id and p.id=x.project_id
 where x.id=p_lesson and x.team_id=p_team and x.status='scheduled' and p.status='active'
 and (manager or (x.teacher_user_id=actor and exists(select from public.v5_team_project_members m
  where m.user_id=actor and m.project_id=p.id and m.workspace_id=p.workspace_id)))
 for update of x;
 if not found then raise exception 'unavailable' using errcode='42501';end if;
 if l.handoff_revision is distinct from p_revision then raise exception 'handoff changed' using errcode='40001';end if;
 if p_ack then
  if actor<>l.teacher_user_id or l.handoff_seen then raise exception 'not recipient' using errcode='42501';end if;
  update public.v5_team_lessons set handoff_seen=true,handoff_revision=handoff_revision+1 where id=l.id;
  return;
 end if;
 if p_teacher is null or (not manager and p_teacher<>actor) or nullif(btrim(p_note),'') is null
 then raise exception 'invalid assignment' using errcode='42501';end if;
 update public.v5_team_lessons set handoff=btrim(p_note),handoff_seen=(actor=p_teacher),
  replaced_teacher=case when p_teacher<>l.teacher_user_id then l.teacher_user_id else l.replaced_teacher end,
  teacher_user_id=p_teacher,handoff_revision=handoff_revision+1 where id=l.id;
end;$$;
revoke all on function public.studio_handoff(uuid,uuid,integer,uuid,text,boolean) from public,anon;
grant execute on function public.studio_handoff(uuid,uuid,integer,uuid,text,boolean) to authenticated;
commit;
