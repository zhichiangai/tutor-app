-- Only run in the isolated QA database. Call pg_temp.seed_team_studio(manager,teacher) in this session.
create or replace function pg_temp.seed_team_studio(boss uuid,substitute uuid) returns uuid
language plpgsql as $$
declare ws uuid; t uuid; p uuid; s uuid; done uuid;
 start_at timestamptz:=((now() at time zone 'Asia/Taipei')::date+1+time '14:00') at time zone 'Asia/Taipei';
 past timestamptz:=date_trunc('hour',now()-interval '2 hours');
begin
 if inet_server_addr() is not null and inet_server_addr() not in ('127.0.0.1','::1') then raise exception 'isolated only';end if;
 perform set_config('request.jwt.claim.sub',boss::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',boss)::text,true);
 select id into ws from public.workspaces where owner_id=boss;
 if ws is null then insert into public.workspaces(owner_id) values(boss) returning id into ws;end if;
 perform tutor_private.v5_admin_grant_entitlement(ws,'team',0,'QA studio','Isolated synthetic Team');
 select id into strict t from public.v5_teams where anchor_workspace_id=ws;
 insert into public.workspace_members(workspace_id,user_id,role) values(ws,substitute,'teacher') on conflict do nothing;
 insert into public.v5_team_roster(workspace_id,user_id,studio_name,skills,availability)
 values(ws,substitute,'林老師','英文、自然','週一至週五 13:00–18:00') on conflict do nothing;
 perform public.studio_profile(t,'陳老師','數學','週末上午');
 insert into public.v5_team_projects(workspace_id,name,created_by) values(ws,'週末數學班',boss) returning id into p;
 insert into public.v5_team_project_members(workspace_id,project_id,user_id) values(ws,p,boss),(ws,p,substitute);
 insert into public.v5_team_students(team_id,display_name,created_by) values(t,'小禾',boss) returning id into s;
 insert into public.v5_team_enrollments(team_id,project_id,student_id) values(t,p,s);
 insert into public.v5_team_lessons(team_id,project_id,student_id,teacher_user_id,subject,lesson_start,lesson_end)
 values(t,p,s,boss,'國中數學',start_at,start_at+interval '1 hour');
 insert into public.v5_team_lessons(team_id,project_id,student_id,teacher_user_id,subject,lesson_start,lesson_end,status)
 values(t,p,s,substitute,'數學練習',past,past+interval '1 hour','completed') returning id into done;
 perform public.v5_confirm_team_lesson_fee(done,100000);
 return t;
end;$$;
