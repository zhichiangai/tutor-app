begin;
do $$
declare t uuid:=gen_random_uuid(); w uuid; a uuid; b uuid; sid uuid; inv uuid; u uuid; st uuid;
 d date:=(now() at time zone 'Asia/Taipei')::date+3;refused boolean:=false;
 us uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];kids uuid[]:='{}';
begin
 insert into auth.users(id,email) values(t,t::text||'@local.invalid');
 insert into public.profiles(id,display_name,last_role,enabled_roles,roles_configured)
 values(t,'QA','teacher',array['teacher'],true);
 insert into public.workspaces(owner_id) values(t) returning id into w;
 perform tutor_private.v5_admin_grant_entitlement(w,'pro',0,'fixture','three students for queue test');
 foreach u in array us loop
  insert into auth.users(id,email) values(u,u::text||'@local.invalid');
  insert into public.students(teacher_id,name,workspace_id,hourly_rate) values(t,'QA',w,400) returning id into st;
  kids:=array_append(kids,st);
  insert into public.student_invitations(teacher_id,student_id,email) values(t,st,u::text||'@local.invalid') returning id into inv;
  insert into public.student_links(invitation_id,teacher_id,student_id,user_id) values(inv,t,st,u);
 end loop;
 perform set_config('request.jwt.claim.sub',t::text,true);

 d:=d-3;
 insert into public.recurring_schedules(teacher_id,student_id,subject,starts_on,ends_on,weekdays,every_weeks,start_time,end_time,hourly_rate)
 values(t,kids[1],'數學',d,d+14,array[extract(isodow from d)::smallint],2,'00:00','23:59',400) returning id into sid;
 if (select count(*) from public.series_times(true))<>2 then raise exception 'biweekly';end if;
 b:=public.configure_series_room(sid,d,d,true);
 perform set_config('request.jwt.claim.sub',us[2]::text,true);
 begin perform public.attend_class(b,true);raise exception 'unauthorized attendance';exception when others then if sqlerrm<>'unavailable' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',us[1]::text,true);
 if public.attend_class(b,true)->>'confirmed'<>'true' then raise exception 'attendance';end if;
 begin perform public.attend_class(b,true);raise exception 'replay';exception when no_data_found then null;end;
 perform set_config('request.jwt.claim.sub',t::text,true);
 insert into public.lesson_records(owner_id,student_id,workspace_id,student,lesson_date,subject,start_time,end_time,type,hours,hourly_rate,total_amount)
 values(t,kids[1],w,'QA',d-1,'QA','14:00','16:00','lesson',2,800,1600) returning id into a;
 inv:=gen_random_uuid();
 b:=public.record_teacher_receipt(t,kids[1],d-1,d-1,d,600,'現金',inv);
 if b<>public.record_teacher_receipt(t,kids[1],d-1,d-1,d,600,'現金',inv) then raise exception 'duplicate';end if;
 begin perform public.record_teacher_receipt(t,kids[1],d-1,d-1,d,1001,'現金',gen_random_uuid());
 raise exception 'overpaid';exception when others then if sqlerrm not like 'Payment exceeds%' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',us[1]::text,true);
 begin perform public.record_teacher_receipt(t,kids[1],d-1,d-1,d,1000,'現金',gen_random_uuid());
 raise exception 'wrong person';exception when others then if sqlerrm<>'Not authorized' then raise;end if;end;
 b:=(public.shared_course_action('cancel_occurrence',kids[1],sid,jsonb_build_object('original_date',d+14,'expected_updated_at',(select updated_at from public.recurring_schedules where id=sid)))->>'id')::uuid;
 if exists(select from public.schedule_exceptions where schedule_id=sid) then raise exception 'approval bypass';end if;
 delete from public.student_links where user_id=us[1];
 perform set_config('request.jwt.claim.sub',t::text,true);
 begin perform public.course_decision(b,true);raise exception 'revoked actor';exception when others then if sqlerrm<>'連結已變更' then raise;end if;end;
 perform public.course_decision(b,false);
end $$;
rollback;
