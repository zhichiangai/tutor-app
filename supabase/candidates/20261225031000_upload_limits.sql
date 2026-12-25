create function public.lesson_upload_limits(sid uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
 'pdf',case e.plan_code when 'team' then 50 when 'pro' then 30 else 10 end,
 'image',case when e.plan_code in ('team','pro') then 10 else 5 end,
 'available',greatest(0,least(
 case e.plan_code when 'team' then 10000000000 when 'pro' then 1000000000 else 100000000 end
 +coalesce((select sum(g.amount) from tutor_private.file_quota_grants g where g.workspace=s.workspace_id and g.expires_at>now()),0)
 -coalesce((select sum(f.bytes) from tutor_private.lesson_files f where f.workspace=s.workspace_id and f.state<>'rejected'),0),
 500000000-coalesce((select sum(f.bytes) from tutor_private.lesson_files f where f.state<>'rejected'),0))))
 from public.students s join public.v5_workspace_entitlements e on e.workspace_id=s.workspace_id
 where s.id=sid and not s.is_archived and (s.teacher_id=auth.uid() or exists(select from public.student_links l where l.student_id=s.id and l.teacher_id=s.teacher_id and l.user_id=auth.uid()))
$$;
revoke all on function public.lesson_upload_limits(uuid) from public,anon;
grant execute on function public.lesson_upload_limits(uuid) to authenticated;
