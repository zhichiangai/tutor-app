begin;
do $$
declare t uuid:=gen_random_uuid();u uuid:=gen_random_uuid();w uuid;st uuid;inv uuid; job jsonb;k uuid;
 addr text:=u::text||'@local.invalid';
begin
 insert into auth.users(id,email,email_confirmed_at) values(t,t::text||'@local.invalid',now()),(u,addr,now());
 insert into public.profiles(id,display_name,last_role,enabled_roles,roles_configured)
 values(t,'QA','teacher',array['teacher'],true);
 insert into public.workspaces(owner_id) values(t) returning id into w;
 insert into public.students(teacher_id,name,workspace_id,hourly_rate) values(t,'QA',w,400) returning id into st;
 insert into public.guardian_invites(teacher_id,student_id,email) values(t,st,addr) returning id into inv;
 insert into tutor_private.renew_qa values(u,addr,now()+interval '1 hour');
 if public.event_qa_exchange('claim') is not null then raise exception 'opt in';end if;
 update tutor_private.renew_qa set events_since=now() where uid=u;
 job:=public.event_qa_exchange('claim'); k:=(job->>'attempt')::uuid;
 if job->>'kind' is distinct from 'parent' or public.event_qa_exchange('check',k)->>'recipient' is distinct from addr then raise exception 'parent';end if;
 if public.event_qa_exchange('check',k) is distinct from jsonb_build_object('recipient',addr,'invite',inv,'role','parent') then raise exception 'parent link';end if;
 insert into public.student_guardians(teacher_id,student_id,guardian_id,invite_id) values(t,st,u,inv);
 if public.event_qa_exchange('check',k) is not null then raise exception 'accepted';end if;
 insert into public.student_invites(teacher_id,student_id,email) values(t,st,addr) returning id into inv;
 job:=public.event_qa_exchange('claim');k:=(job->>'attempt')::uuid;
 if public.event_qa_exchange('check',k) is distinct from jsonb_build_object('recipient',addr,'invite',inv,'role','student') then raise exception 'student link';end if;
 delete from public.student_invites where id=inv;
 if public.event_qa_exchange('check',k) is not null then raise exception 'withdrawn';end if;
 insert into public.lesson_records(owner_id,student_id,workspace_id,student,lesson_date,subject,start_time,end_time,hours,hourly_rate,total_amount,type)
 values(t,st,w,'QA',(now() at time zone 'Asia/Taipei')::date+3,'QA','13:00','14:00',1,400,400,'planned');
 job:=public.event_qa_exchange('claim');k:=(job->>'attempt')::uuid;
 if job->>'kind' is distinct from 'change' or public.event_qa_exchange('claim') is not null then raise exception 'dedupe';end if;
 if public.event_qa_exchange('check',k) is distinct from jsonb_build_object('recipient',addr) then raise exception 'private fields';end if;
 perform public.event_qa_exchange('not_started',k);
 update tutor_private.event_delivery set tried=now()-interval '11 minutes' where attempt=k;
 job:=public.event_qa_exchange('claim');
 if job is null or public.event_qa_exchange('check',k) is not null then raise exception 'retry';end if;
 delete from public.guardian_invites where student_id=st;
 if public.event_qa_exchange('check',(job->>'attempt')::uuid) is not null then raise exception 'revoked';end if;
 if has_function_privilege('authenticated','public.event_qa_exchange(text,uuid)','execute') then raise exception 'permission';end if;
end;$$;
rollback;
