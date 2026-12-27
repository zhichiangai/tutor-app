-- Run only in disposable WSL harness after 20261227090000_homework.sql.
begin;
do $$
declare
 ta uuid:=gen_random_uuid();tb uuid:=gen_random_uuid();p uuid:=gen_random_uuid();
 ua uuid:=gen_random_uuid();ub uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
 who uuid; s uuid; wa uuid;wb uuid;sa uuid;sb uuid;sc uuid; inv uuid;
 ha uuid; hb uuid; hc uuid; due timestamptz:=now()+interval '1 day'; info jsonb;
begin
 if inet_server_addr() is not null or current_setting('data_directory') not like '%/tutor-qa-1218/temp/qa.%/db'
 then raise exception 'isolated only';end if;
 if has_table_privilege('authenticated','tutor_private.homework_tasks','select,insert,update,delete')
 or has_function_privilege('anon','public.homework_list(text,uuid,uuid,boolean)','execute')
 or has_function_privilege('anon','public.assign_homework(uuid,text,text,timestamptz)','execute')
 or has_function_privilege('anon','public.homework_action(uuid,text,text)','execute')
 or not has_function_privilege('authenticated','public.homework_list(text,uuid,uuid,boolean)','execute')
 or not (select relrowsecurity from pg_class where oid='tutor_private.homework_tasks'::regclass)
 then raise exception 'homework permissions';end if;
 foreach who in array array[ta,tb,p,ua,ub,outsider] loop
  insert into auth.users(id,email,email_confirmed_at) values(who,who::text||'@local.invalid',now());
 end loop;
 insert into public.workspaces(owner_id) values(ta) returning id into wa;
 insert into public.workspaces(owner_id) values(tb) returning id into wb;
 insert into public.students(teacher_id,name,workspace_id,hourly_rate) values(ta,'A',wa,450) returning id into sa;
 insert into public.students(teacher_id,name,workspace_id,hourly_rate) values(ta,'B',wa,480) returning id into sb;
 insert into public.students(teacher_id,name,workspace_id,hourly_rate) values(tb,'A',wb,490) returning id into sc;
 foreach s in array array[sa,sb,sc] loop
  who:=case when s=sb then ub else ua end;
  insert into public.student_invitations(teacher_id,student_id,email)
   values(case when s=sc then tb else ta end,s,who::text||'@local.invalid') returning id into inv;
  insert into public.student_links(invitation_id,teacher_id,student_id,user_id)
   values(inv,case when s=sc then tb else ta end,s,who);
  insert into public.guardian_invites(teacher_id,student_id,email,workspace_id)
   values(case when s=sc then tb else ta end,s,p::text||'@local.invalid',case when s=sc then wb else wa end) returning id into inv;
  insert into public.student_guardians(teacher_id,student_id,guardian_id,invite_id,workspace_id)
   values(case when s=sc then tb else ta end,s,p,inv,case when s=sc then wb else wa end);
 end loop;
 perform set_config('request.jwt.claim.sub',ta::text,true);
 ha:=public.assign_homework(sa,'Quiz A','private instructions',due);
 if public.assign_homework(sa,'Quiz A','private instructions',due) is distinct from ha then raise exception 'duplicate';end if;
 begin perform public.assign_homework(sa,'Quiz A','different',due);raise exception 'overwrite';
 exception when others then if sqlerrm<>'homework duplicate' then raise;end if;end;
 begin perform public.assign_homework(sa,'Expired','',now());raise exception 'past deadline';
 exception when others then if sqlerrm<>'homework deadline' then raise;end if;end;
 hb:=public.assign_homework(sb,'Quiz B','',due);
 begin perform public.assign_homework(sc,'Other teacher','',due);raise exception 'other teacher assigned';
 exception when others then if sqlerrm<>'homework denied' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',tb::text,true);
 hc:=public.assign_homework(sc,'Quiz C','',due);
 perform set_config('request.jwt.claim.sub',ua::text,true);
 info:=public.homework_list('student');
 if jsonb_array_length(info)<>2 or info::text ~ 'Quiz B|hourly_rate|total_amount|fee|teacher_id|submitted_by' then raise exception 'student projection';end if;
 begin perform public.homework_action(hb,'submit','wrong child');raise exception 'wrong child';
 exception when others then if sqlerrm<>'homework denied' then raise;end if;end;
 perform public.homework_action(ha,'submit','private response');
 begin perform public.homework_action(ha,'submit','replace');raise exception 'overwrite';
 exception when others then if sqlerrm<>'homework changed' then raise;end if;end;
 begin perform public.homework_action(ha,'review');raise exception 'learner reviewed';
 exception when others then if sqlerrm<>'homework denied' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',p::text,true);
 info:=public.homework_list('parent');
 if jsonb_array_length(info)<>3 or info::text ~ 'answer|instructions|private|hourly_rate|total_amount|submitted_by' or
  jsonb_array_length(public.homework_list('parent',null,ta))<>2 or
  public.homework_list('parent',sa,tb)<>'[]'::jsonb or
  public.homework_list('parent',sa,ta)#>>'{0,submitted_at}' is null or
  public.homework_list('parent',sb,ta)#>>'{0,title}' is distinct from 'Quiz B' then raise exception 'guardian scope';end if;
 begin perform public.homework_action(hb,'submit','by parent');raise exception 'guardian write';
 exception when others then if sqlerrm<>'homework denied' then raise;end if;end;
 delete from public.student_guardians where guardian_id=p and student_id=sa;
 if public.homework_list('parent',sa)<>'[]'::jsonb then raise exception 'guardian unlink'; end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if public.homework_list('parent')<>'[]'::jsonb or public.homework_list('student')<>'[]'::jsonb
 or public.homework_list('teacher')<>'[]'::jsonb then raise exception 'outsider';end if;
 perform set_config('request.jwt.claim.sub',tb::text,true);
 begin perform public.homework_action(ha,'review');raise exception 'other teacher review';
 exception when others then if sqlerrm<>'homework denied' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',ta::text,true);
 if public.homework_list('teacher',sa)#>>'{0,answer}' is distinct from 'private response' or
  public.homework_list('teacher',sa,null,true)::text ~ 'private' then raise exception 'teacher scope';end if;
 perform public.homework_action(ha,'review');
 perform public.homework_action(hb,'cancel');
 if public.homework_list('teacher',null,null,true)<>'[]'::jsonb
 or public.homework_list('teacher',sa)#>>'{0,reviewed_at}' is null then raise exception 'review state';end if;
 perform set_config('request.jwt.claim.sub',ua::text,true);
 delete from public.student_links where user_id=ua and student_id=sc;
 if public.homework_list('student',sc)<>'[]'::jsonb then raise exception 'student unlink';end if;
 begin perform public.homework_action(hc,'submit');raise exception 'revoked student write';
 exception when others then if sqlerrm<>'homework denied' then raise;end if;end;
 update public.students set is_archived=true where id=sa;
 if public.homework_list('student',sa)<>'[]'::jsonb then raise exception 'archive';end if;
 if exists(select from tutor_private.homework_tasks h where h is distinct from
  jsonb_populate_record(null::tutor_private.homework_tasks,to_jsonb(h))) then raise exception 'backup round trip';end if;
end$$;
rollback;
