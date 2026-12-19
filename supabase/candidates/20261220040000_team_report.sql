begin;
-- Aggregate before pagination. A lesson is counted once even with multiple links.
create function public.my_team_learning_report(p_month date)
returns table(project_name text,subject text,completed bigint,minutes bigint)
language sql stable security definer set search_path='' as $$
 select p.name::text,l.subject::text,count(*),
        sum(round(extract(epoch from (l.lesson_end-l.lesson_start))/60))::bigint
 from public.v5_team_lessons l
 join public.v5_team_projects p on p.team_id=l.team_id and p.id=l.project_id
 join public.v5_teams t on t.id=l.team_id
 join public.v5_workspace_entitlements e on e.workspace_id=t.anchor_workspace_id
 join public.v5_team_students s on s.team_id=l.team_id and s.id=l.student_id
 where e.plan_code='team' and not s.is_archived and l.status='completed'
 and extract(day from p_month)=1
 and l.lesson_start >= (p_month::timestamp at time zone 'Asia/Taipei')
 and l.lesson_start < ((p_month::timestamp+interval '1 month') at time zone 'Asia/Taipei')
 and exists(select from tutor_private.v5_team_student_auth_links a
   where a.auth_user_id=(select auth.uid()) and a.revoked_at is null
   and a.student_id=l.student_id and a.team_id=l.team_id)
 and exists(select from public.v5_team_enrollments en
   where en.student_id=l.student_id and en.project_id=l.project_id and en.team_id=l.team_id)
 group by p.name,l.subject order by 1,2
$$;
revoke all on function public.my_team_learning_report(date) from public,anon;
grant execute on function public.my_team_learning_report(date) to authenticated;
commit;
