begin;
do $$
declare u uuid:=gen_random_uuid();w uuid;s uuid;rev timestamptz; j jsonb; tid uuid; sid uuid; pid uuid;
begin
 if has_function_privilege('authenticated','public.v57_start_plan_checkout(text)','execute')
 or has_function_privilege('authenticated','public.ops_dashboard()','execute')
 or has_function_privilege('anon','public.ops_inbox(text)','execute')
 or has_function_privilege('authenticated','public.ops_manage(uuid,text,jsonb)','execute') then raise exception 'access';end if;
 insert into auth.users(id,email) values(u,u::text||'@local.invalid');
 insert into public.workspaces(owner_id) values(u) returning id into w;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u)::text,true);
 insert into public.students(teacher_id,workspace_id,name) values(u,w,'fixture') returning id into s;
 select updated_at into rev from public.v5_workspace_entitlements where workspace_id=w;
 j:=jsonb_build_object('workspace_id',w,'revision',rev,'days',7,'kind','trial','plan','team','extra_students',0,'reason','isolated operations trial');
 perform public.ops_manage(u,'access',j);
 if not exists(select from public.v5_teams where anchor_workspace_id=w) then raise exception 'team';end if;
 if not exists(select from public.students where id=s and workspace_id=w) then raise exception 'student';end if;
 perform public.ops_inbox('測試回報');
 perform public.ops_manage(u,'reply',jsonb_build_object('id',(select id from tutor_private.ops_support where actor=u),'body','客服回覆'));
 if (public.ops_inbox()->'messages'->0->>'reply') is distinct from '客服回覆' then raise exception 'reply'; end if;
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 if jsonb_array_length(public.ops_inbox()->'messages')>0 then raise exception 'data isolation';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 update tutor_private.ops_access set expires_at=now()-interval '1 hour' where workspace_id=w;
 perform tutor_private.ops_expire();
 if (select plan_code from public.v5_workspace_entitlements where workspace_id=w)<>'free' then raise exception 'expiry';end if;
 insert into public.recurring_schedules(teacher_id,student_id,workspace_id,subject,weekdays,starts_on,start_time,end_time,hourly_rate)
 values(u,s,w,'fixture','{1}','2027-01-04','10:00','11:00',500);
 begin
  insert into public.lesson_records(owner_id,student_id,workspace_id,type,lesson_date,start_time,end_time)
   values(u,s,w,'planned','2027-01-11','10:30','11:30');
  raise exception 'missed recurring conflict';
 exception when exclusion_violation then null;when raise_exception then if sqlerrm not like '課程時間衝突%' then raise;end if;end;
 insert into public.lesson_records(owner_id,student_id,workspace_id,type,lesson_date,start_time,end_time)
  values(u,s,w,'planned','2027-01-11','11:00','12:00');
 begin
  insert into public.lesson_records(owner_id,student_id,workspace_id,type,lesson_date,start_time,end_time)
   values(u,s,w,'planned','2027-01-11','11:30','12:30');
  raise exception 'missed personal conflict';
 exception when exclusion_violation then null;when raise_exception then if sqlerrm not like '課程時間衝突%' then raise;end if;end;
 select id into tid from public.v5_teams where anchor_workspace_id=w;
 perform tutor_private.v5_admin_grant_entitlement(w,'team',0,'tester','test team conflict');
 insert into public.v5_team_projects(workspace_id,name,created_by) values(w,'fixture',u) returning id into pid;
 insert into public.v5_team_project_members(workspace_id,project_id,user_id) values(w,pid,u);
 insert into public.v5_team_students(team_id,display_name,created_by) values(tid,'fixture',u) returning id into sid;
 insert into public.v5_team_enrollments(team_id,student_id,project_id) values(tid,sid,pid);
 begin
  insert into public.v5_team_lessons(team_id,project_id,student_id,teacher_user_id,subject,lesson_start,lesson_end)
   values(tid,pid,sid,u,'fixture','2027-01-11 10:15+08','2027-01-11 10:45+08');
  raise exception 'missed team conflict';
 exception when exclusion_violation then null;end;
 insert into public.v5_team_lessons(team_id,project_id,student_id,teacher_user_id,subject,lesson_start,lesson_end)
   values(tid,pid,sid,u,'fixture','2027-01-12 10:15+08','2027-01-12 10:45+08');
 begin
  insert into public.lesson_records(owner_id,student_id,workspace_id,type,lesson_date,start_time,end_time)
   values(u,s,w,'planned','2027-01-12','10:30','11:30');
  raise exception 'missed reverse conflict';
 exception when exclusion_violation then null;end;
 insert into tutor_private.ops_testers(user_id,label) values(u,'A');
 if (public.ops_dashboard()->'accounts'->0->>'tester') is distinct from 'A' then raise exception 'QA label';end if;
 if (public.ops_dashboard()->>'users')::int<>0 then raise exception 'QA count';end if;
 if jsonb_array_length(public.center_data('test')->'accounts')<>1 or jsonb_array_length(public.center_data('live')->'accounts')<>0 then raise exception 'scope';end if;
 if has_function_privilege('authenticated','public.center_action(uuid,text,jsonb)','EXECUTE') or has_function_privilege('anon','public.center_data(text)','EXECUTE') then raise exception 'permission';end if;
end;$$;
rollback;
select 'PASS ops grants, expiry, notices, RLS, overlap';
