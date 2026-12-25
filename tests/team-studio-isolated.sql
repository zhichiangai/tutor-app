-- For disposable Postgres only. Load tests/team-studio-seed.sql first in the same connection.
begin;
do $$
declare boss uuid:=gen_random_uuid(); teacher uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
 t uuid; l public.v5_team_lessons%rowtype; other uuid; workspace uuid; doc jsonb;
begin
 if has_function_privilege('anon','public.studio_overview()','execute')
  or has_function_privilege('anon','public.studio_handoff(uuid,uuid,integer,uuid,text,boolean)','execute')
  or has_column_privilege('authenticated','public.v5_team_lessons','teacher_user_id','UPDATE')
  or has_column_privilege('authenticated','public.v5_team_roster','skills','UPDATE')
 then raise exception 'untrusted role';end if;
 insert into auth.users(id,email) select x,x::text||'@local.invalid' from unnest(array[boss,teacher,outsider]) x;
 t:=pg_temp.seed_team_studio(boss,teacher);
 select * into strict l from public.v5_team_lessons where team_id=t and status='scheduled';
 if not (public.studio_overview()->0->>'manager')::boolean then raise exception 'manager missing';end if;
 begin
  insert into public.v5_team_lessons(team_id,project_id,student_id,teacher_user_id,subject,lesson_start,lesson_end)
  values(t,l.project_id,l.student_id,teacher,'different teacher',l.lesson_start,l.lesson_end);
  raise exception 'overlap accepted';
 exception when exclusion_violation then null;end;
 insert into public.v5_team_students(team_id,display_name,created_by) values(t,'練習生',boss) returning id into other;
 insert into public.v5_team_enrollments(team_id,project_id,student_id) values(t,l.project_id,other);
 insert into public.v5_team_lessons(team_id,project_id,student_id,teacher_user_id,subject,lesson_start,lesson_end)
 values(t,l.project_id,other,teacher,'占用',l.lesson_start,l.lesson_end);
 begin
  perform public.studio_handoff(t,l.id,0,teacher,'代課資料',false);
  raise exception 'teacher overlap accepted';
 exception when exclusion_violation then null;end;
 update public.v5_team_lessons set status='cancelled' where student_id=other;
 begin
  perform public.studio_handoff(t,l.id,0,outsider,'未指派',false);
  raise exception 'outsider accepted';
 exception when insufficient_privilege then null;end;
 perform public.studio_handoff(t,l.id,0,teacher,'進度到第二章',false);
 perform set_config('request.jwt.claim.sub',teacher::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',teacher)::text,true);
 doc:=public.studio_overview()->0;
 if doc->>'manager'<>'false' or doc->>'unread'<>'1' or doc->'lessons'->0->>'handoff'<>'進度到第二章'
  or doc::text ~ 'amount_cents|hourly_rate' or doc is null then raise exception 'invalid dashboard';end if;
 perform public.studio_profile(t,'林老師','文法','週五下午');
 begin
  perform public.studio_handoff(t,l.id,1,boss,'越權',false);
  raise exception 'teacher reassignment accepted';
 exception when insufficient_privilege then null;end;
 begin
  perform public.studio_handoff(t,l.id,0,teacher,'',true);
  raise exception 'stale acknowledgement';
 exception when serialization_failure then null;end;
 perform public.studio_handoff(t,l.id,1,teacher,'',true);
 if public.studio_overview()->0->>'unread'<>'0' then raise exception 'acknowledgement missing';end if;
 select anchor_workspace_id into workspace from public.v5_teams where id=t;
 delete from public.v5_team_project_members where project_id=l.project_id and user_id=teacher;
 if jsonb_array_length(public.studio_overview()->0->'lessons')<>0 then raise exception 'unassigned visibility';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider)::text,true);
 if public.studio_overview()<>'[]'::jsonb then raise exception 'outsider read';end if;
 begin
  perform public.studio_profile(t,'其他','其他','其他');
  raise exception 'outsider edit';
 exception when insufficient_privilege then null;end;
end;$$;
rollback;
