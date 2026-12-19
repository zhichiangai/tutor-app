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
 sid:=public.offer_time(d,'14:00','15:30','QA');
 begin perform public.offer_time(d,'15:00','16:00','overlap');exception when others then refused:=sqlerrm='unavailable';end;
 if not refused then raise exception 'overlap';end if;
 perform set_config('request.jwt.claim.sub',us[1]::text,true);
 if (select count(*) from public.my_open_times(false))<>1 then raise exception 'slots';end if;
 begin perform public.choose_time(sid,'book',kids[2]);raise exception 'wrong link';exception when no_data_found then null;end;
 perform public.choose_time(sid,'book',kids[1]);
 if not exists(select from public.lesson_records where student_id=kids[1] and hours=1.5 and total_amount=600 and type='planned') then raise exception 'lesson';end if;
 perform set_config('request.jwt.claim.sub',t::text,true);
 select lesson into a from tutor_private.open_slots where id=sid;
 b:=public.new_lesson_pass(gen_random_uuid(),kids[1],'QA pass',1);
 perform public.new_lesson_pass(b,kids[1],'QA pass',1);
 perform public.apply_lesson_pass(b,a,false);
 if (select reserved from public.lesson_passes('teacher') where id=b) is distinct from 1::bigint then raise exception 'reserve';end if;
 perform public.apply_lesson_pass(b,a,true);
 if (select total_amount from public.lesson_records where id=a)<>600 then raise exception 'restore';end if;
 perform public.apply_lesson_pass(b,a,false);
 perform set_config('request.jwt.claim.sub',us[2]::text,true);
 begin
  perform public.move_calendar_lesson(a,(select updated_at from public.lesson_records where id=a),d+1,'14:00','15:30');
  raise exception 'foreign move';
 exception when no_data_found then null;end;
 if exists(select from public.lesson_passes('student')) then raise exception 'unauthorized';end if;
 begin perform public.apply_lesson_pass(b,a,true);raise exception 'wrong teacher';exception when no_data_found then null;end;
 perform set_config('request.jwt.claim.sub',us[1]::text,true);
 if (select reserved from public.lesson_passes('student') where id=b) is distinct from 1::bigint then raise exception 'student view';end if;
 update public.lesson_records set type='lesson',total_amount=600 where id=a;
 update public.lesson_records set remarks='test' where id=a;
 if (select used from public.lesson_passes('student') where id=b) is distinct from 1::bigint
 or (select total_amount from public.lesson_records where id=a)<>0 then raise exception 'double charge';end if;
 for i in 2..3 loop
  perform set_config('request.jwt.claim.sub',us[i]::text,true);
  update auth.users set email_confirmed_at=now() where id=us[i];
  insert into tutor_private.renew_qa values(us[i],us[i]::text||'@local.invalid',now()+interval '1 day',now());
  perform public.choose_time(sid,'wait',kids[i]);
  if (select queue_position from public.my_open_times(false)) is distinct from (i-1)::bigint then raise exception 'position';end if;
 end loop;
 update public.lesson_records set type='leave',leave_source='student' where student_id=kids[1];
 perform set_config('request.jwt.claim.sub',t::text,true);
 if (select used+reserved from public.lesson_passes('teacher') where id=b) is distinct from 0::bigint then raise exception 'release';end if;
 perform set_config('request.jwt.claim.sub',us[3]::text,true);
 if (select availability from public.my_open_times(false)) is distinct from 'waiting' then raise exception 'queue';end if;
 begin perform public.choose_time(sid,'book',kids[3]);raise exception 'jump';exception when others then if sqlerrm<>'reserved' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',us[2]::text,true);
 if (select availability from public.my_open_times(false)) is distinct from 'open' then raise exception 'first';end if;
 if (select priority_until from public.my_open_times(false)) is distinct from now()+interval '2 hours' then raise exception 'deadline';end if;
 if (select uid from tutor_private.event_candidates where kind='turn') is distinct from us[2] then raise exception 'turn mail';end if;
 begin
  update tutor_private.open_slots set lesson=a where id=sid;
  -- Simulate release one hour before class, avoiding the midnight boundary.
  update tutor_private.open_slots set day=((now() at time zone 'Asia/Taipei')+interval '1 hour')::date,
   starts=date_trunc('minute',(now() at time zone 'Asia/Taipei')+interval '1 hour')::time,
   ends=date_trunc('minute',(now() at time zone 'Asia/Taipei')+interval '75 minutes')::time,lesson=null
   where id=sid and ((now() at time zone 'Asia/Taipei')+interval '1 hour')::time<time '23:45';
  if found and (select count(*) from tutor_private.active_queue where slot=sid and
   priority_until between now()+interval '19 minutes'*place and now()+interval '20 minutes'*place)<>2
   then raise exception 'short release';end if;
  raise sqlstate 'Z0001';
 exception when sqlstate 'Z0001' then null;end;
 begin
  perform public.choose_time(sid,'withdraw',kids[2]);
  if (select uid from tutor_private.event_candidates where kind='turn') is distinct from us[3] then raise exception 'withdrawal';end if;
  perform set_config('request.jwt.claim.sub',us[3]::text,true);
  perform public.choose_time(sid,'withdraw',kids[3]);
  if exists(select from tutor_private.event_candidates where kind='turn') or
   (select availability from public.my_open_times(false)) is distinct from 'open' then raise exception 'queue empty';end if;
  raise sqlstate 'Z0001';
 exception when sqlstate 'Z0001' then null;end;
 begin
  perform public.choose_time(sid,'book',kids[2]);
  if not exists(select from tutor_private.active_queue where slot=sid and user_id=us[3] and priority_until is null)
   then raise exception 'reset after rebooking';end if;
  update public.lesson_records set type='leave',leave_source='teacher' where student_id=kids[2];
  if exists(select from public.my_open_times(false)) then raise exception 'teacher closed';end if;
  raise sqlstate 'Z0001';
 exception when sqlstate 'Z0001' then null;end;
 update tutor_private.slot_queue set priority_until=now() where slot=sid and link in (select id from public.student_links where user_id=us[2]);
 if (select availability from public.my_open_times(false)) is distinct from 'reserved' then raise exception 'elapsed';end if;
 if (select uid from tutor_private.event_candidates where kind='turn') is distinct from us[3] then raise exception 'promotion';end if;
 perform set_config('request.jwt.claim.sub',us[3]::text,true);
 perform public.choose_time(sid,'book',kids[3]);
 if exists(select from tutor_private.event_candidates where kind='turn') then raise exception 'stale mail';end if;
 update public.lesson_records set type='leave',leave_source='teacher' where student_id=kids[3];
 if exists(select from public.my_open_times(false)) then raise exception 'teacher cancelled';end if;
 perform set_config('request.jwt.claim.sub',t::text,true);
 insert into public.lesson_records(owner_id,student_id,workspace_id,student,lesson_date,subject,start_time,end_time,type)
 values(t,kids[1],w,'QA',(now() at time zone 'Asia/Taipei')::date,'QA','00:00','23:59','planned') returning id into a;
 begin perform public.configure_room(a,false,'https://invalid.example/');raise exception 'bad url';exception when check_violation then null;end;
 perform public.configure_room(a,false,'https://meet.google.com/abc-defg-hij');
 b:=public.configure_room(a,true);
 perform set_config('request.jwt.claim.sub',us[2]::text,true);
 if exists(select from public.classroom_times(false) where lesson=a) then raise exception 'wrong class';end if;
 begin perform public.attend_room(b,true);raise exception 'wrong user';exception when others then if sqlerrm<>'unavailable' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',us[1]::text,true);
 if public.attend_room(b,false)->>'confirmed'<>'false' then raise exception 'preview';end if;
 if public.attend_room(b,true)->>'confirmed'<>'true' then raise exception 'attendance';end if;
 begin perform public.attend_room(b,true);raise exception 'replay';exception when no_data_found then null;end;
 if not exists(select from public.classroom_times(false) where lesson=a and checked_at is not null) then raise exception 'missing';end if;
 perform set_config('request.jwt.claim.sub',t::text,true);
 insert into public.lesson_records(owner_id,student_id,workspace_id,student,lesson_date,subject,start_time,end_time,type)
 values(t,kids[1],w,'QA',d+1,'QA','12:00','13:30','planned') returning id into a;
 begin
  perform public.move_calendar_lesson(a,(select updated_at from public.lesson_records where id=a),d+2,'14:00','15:00');
  raise exception 'duration';
 exception when others then if sqlerrm<>'locked' then raise;end if;end;
 perform public.move_calendar_lesson(a,(select updated_at from public.lesson_records where id=a),d+2,'14:00','15:30');
 if not exists(select from public.lesson_records where id=a and lesson_date=d+2 and start_time='14:00') then raise exception 'move';end if;
 begin
  perform public.move_calendar_lesson(a,now()-interval '2 days',d+3,'14:00','15:30');
  raise exception 'stale';
 exception when no_data_found then null;end;
end;$$;
rollback;
