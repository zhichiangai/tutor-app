-- Disposable local QA socket only. All fixtures are transaction-local and rolled back.
begin;
do $$
declare
  parent_uid uuid:=gen_random_uuid(); guest_uid uuid:=gen_random_uuid();
  ta uuid:=gen_random_uuid(); tb uuid:=gen_random_uuid();
  teacher_uid uuid; ws uuid; sid uuid; inv uuid; lid uuid; original uuid;
  requests jsonb; visits jsonb; portal jsonb; learner_uid uuid:=gen_random_uuid(); hidden_name text;
begin
  if inet_server_addr() is not null or current_setting('data_directory') not like '%/tutor-qa-1218/temp/qa.%/db'
  then raise exception 'isolated only';end if;
  if has_function_privilege('anon','public.course_inbox(boolean)','execute')
  or has_function_privilege('anon','public.visit_agreement(text,uuid,uuid,jsonb,text)','execute')
  or has_function_privilege('anon','public.student_portal_data()','execute')
  or not has_function_privilege('authenticated','public.course_inbox(boolean)','execute')
  or not has_function_privilege('authenticated','public.visit_agreement(text,uuid,uuid,jsonb,text)','execute')
  or not has_function_privilege('authenticated','public.student_portal_data()','execute')
  then raise exception 'inbox access';end if;
  insert into auth.users(id,email,email_confirmed_at)
    select f,f::text||'@local.invalid',now() from unnest(array[ta,tb,parent_uid,guest_uid,learner_uid]) f;
  foreach teacher_uid in array array[ta,tb] loop
    perform set_config('request.jwt.claim.sub',teacher_uid::text,true);
    insert into public.workspaces(owner_id,name) values(teacher_uid,case when teacher_uid=ta then '未授權老師' else '好學數學' end) returning id into ws;
    insert into public.students(teacher_id,name,workspace_id,hourly_rate)
      values(teacher_uid,'同名學生',ws,0) returning id into sid;
    if teacher_uid=ta then original:=sid;end if;
    insert into public.guardian_invites(teacher_id,student_id,email,workspace_id)
      values(teacher_uid,sid,parent_uid::text||'@local.invalid',ws) returning id into inv;
    insert into public.student_guardians(teacher_id,student_id,guardian_id,invite_id,workspace_id)
      values(teacher_uid,sid,parent_uid,inv,ws);
    insert into public.lesson_records(owner_id,student_id,workspace_id,student,lesson_date,subject,start_time,end_time,type)
      values(teacher_uid,sid,ws,'同名學生',current_date+3,'數學','10:00','11:00','planned') returning id into lid;
    perform public.visit_agreement('teacher',lid,null,'{"mode":"到府","area":"信義區","extra":0}'::jsonb);
    insert into tutor_private.course_proposals(student,teacher,actor,audience,action,target,payload)
      values(sid,teacher_uid,parent_uid,'guardian','cancel_lesson',lid,'{}');
    requests:=public.course_inbox(true)->'requests';
    visits:=public.visit_agreement('teacher');
    if jsonb_array_length(requests)<>1 or requests->0->>'student_id' is distinct from sid::text
    or jsonb_array_length(visits)<>1 or visits->0->>'student_id' is distinct from sid::text
    then raise exception 'teacher scope';end if;
  end loop;
  -- The same student name exists in two workspaces. Only the second is linked.
  insert into public.student_invitations(teacher_id,student_id,email)
    values(tb,sid,learner_uid::text||'@local.invalid') returning id into inv;
  insert into public.student_links(invitation_id,teacher_id,student_id,user_id)
    values(inv,tb,sid,learner_uid);
  perform set_config('request.jwt.claim.sub',learner_uid::text,true);
  portal:=public.student_portal_data();
  if jsonb_array_length(portal->'students')<>1
  or portal->'students'->0->>'workspace_name' is distinct from '好學數學'
  or portal->'students'->0->>'id' is distinct from sid::text
  or portal->'lessons'->0->>'id' is distinct from lid::text
  or portal::text ~ '未授權老師|@|email|hourly_rate|total_amount|visit_fee'
  then raise exception 'student classroom name';end if;
  foreach hidden_name in array array['我的家教空間','name@local.invalid','https://local.invalid','0900-000-000'] loop
    update public.workspaces set name=hidden_name where id=ws;
    if public.student_portal_data()->'students'->0->>'workspace_name' is not null
    then raise exception 'contact or default workspace name';end if;
  end loop;
  update public.workspaces set name='好學數學' where id=ws;
  delete from public.student_links where user_id=learner_uid and student_id=sid;
  if public.student_portal_data()->'students'<>'[]'::jsonb
  then raise exception 'revoked classroom link';end if;
  perform set_config('request.jwt.claim.sub',parent_uid::text,true);
  requests:=public.course_inbox(false)->'requests';
  visits:=public.visit_agreement('parent');
  if jsonb_array_length(requests)<>2 or jsonb_array_length(visits)<>2
  or (select count(distinct x->>'student_id') from jsonb_array_elements(requests) x)<>2
  or (select count(distinct x->>'student_id') from jsonb_array_elements(visits) x)<>2
  then raise exception 'same name children';end if;
  delete from public.student_guardians where guardian_id=parent_uid and student_id=original;
  requests:=public.course_inbox(false)->'requests';
  visits:=public.visit_agreement('parent');
  if jsonb_array_length(requests)<>1 or requests->0->>'student_id' is distinct from sid::text
  or jsonb_array_length(visits)<>1 or visits->0->>'student_id' is distinct from sid::text
  then raise exception 'guardian revoked';end if;
  perform set_config('request.jwt.claim.sub',guest_uid::text,true);
  if public.visit_agreement('parent')<>'[]'::jsonb or public.course_inbox(false)->'requests'<>'[]'::jsonb
  then raise exception 'other user';end if;
end;
$$;
rollback;
select 'family inbox rollback passed';
