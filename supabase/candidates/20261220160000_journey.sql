-- Keep recurrence identity separate from the day the family actually sees.
alter table public.family_requests add column effective_date date;
alter table public.schedule_exceptions add column leave_on date;

create function tutor_private.keep_leave_day() returns trigger
language plpgsql set search_path='' as $$
begin
 new.leave_on:=null;
 if new.action in ('student_leave','teacher_leave') then
  new.leave_on:=new.original_date;
  if tg_op='UPDATE' and old.schedule_id=new.schedule_id and old.original_date=new.original_date then
   new.leave_on:=coalesce(old.moved_to,old.leave_on,new.original_date);
  end if;
 end if;
 return new;
end $$;
create trigger keep_leave_day before insert or update on public.schedule_exceptions
 for each row execute function tutor_private.keep_leave_day();

create function tutor_private.snapshot_leave_day() returns trigger
language plpgsql set search_path='' as $$
declare actual date;
begin
 if tg_op='UPDATE' then new.effective_date:=old.effective_date;
 else new.effective_date:=null; end if;
 if new.kind='leave' and new.schedule_id is not null then
  select coalesce(e.moved_to,e.leave_on) into actual from public.schedule_exceptions e
   where e.schedule_id=new.schedule_id and e.original_date=new.scheduled_date and e.teacher_id=new.teacher_id;
  actual:=coalesce(actual,new.scheduled_date);
  if tg_op='INSERT' then new.effective_date:=actual;
  elsif new.status='approved' and old.status='pending' and actual is distinct from coalesce(old.effective_date,old.scheduled_date) then
   raise exception '課程日期已有變動，請退回後重新申請';
  end if;
 end if;
 return new;
end $$;
create trigger snapshot_leave_day before insert or update on public.family_requests
 for each row execute function tutor_private.snapshot_leave_day();
revoke all on function tutor_private.keep_leave_day(), tutor_private.snapshot_leave_day() from public, anon, authenticated;

-- Teacher-entered receipts are ledger entries only. Never create a guardian identity.
alter table public.payment_batches alter column parent_id drop not null,
 add column receipt_method text, add column receipt_key uuid,
 add constraint receipt_source check (
 (parent_id is not null and receipt_method is null and receipt_key is null) or
 (parent_id is null and receipt_key is not null and receipt_method is not null and receipt_method in ('現金','轉帳','行動支付','其他'))),
 add constraint teacher_receipt_once unique(teacher_id,receipt_key);

create policy linked_receipt on public.payment_batches for select to authenticated using (
 parent_id is null and receipt_method is not null and exists (
 select from public.student_guardians g where g.guardian_id=(select auth.uid())
 and g.student_id=payment_batches.student_id and g.teacher_id=payment_batches.teacher_id
 and g.workspace_id=payment_batches.workspace_id));
create policy linked_receipt_items on public.payment_batch_items for select to authenticated using (
 exists(select from public.payment_batches b where b.id=payment_batch_items.batch_id
 and b.workspace_id=payment_batch_items.workspace_id and b.receipt_method is not null));
create policy linked_receipt_corrections on public.payment_batch_corrections for select to authenticated using (
 exists(select from public.payment_batches b where b.id=payment_batch_corrections.batch_id
 and b.receipt_method is not null));

create function public.record_teacher_receipt(
 p_teacher_id uuid,p_student_id uuid,p_period_start date,p_period_end date,
 p_paid_on date,p_paid_amount numeric,p_method text,p_key uuid
) returns uuid
language plpgsql security definer set search_path=''
as $$
declare
 v_actor uuid := (select auth.uid());
 v_prior public.payment_batches%rowtype;
 v_left numeric(12,2);
 v_available numeric(12,2);
 v_reserved numeric(12,2);
 v_sum numeric(12,2):=0;
 v_batch uuid;
 v_row record;
begin
 if v_actor is null then raise exception 'Authentication required'; end if;
 if p_teacher_id is null or p_student_id is null then raise exception 'Student and teacher are required'; end if;
 if p_period_start is null or p_period_end is null or p_period_start>p_period_end or p_period_end-p_period_start>730
 then raise exception 'Invalid date range'; end if;
 if p_paid_on is null or p_paid_on>(now() at time zone 'Asia/Taipei')::date then raise exception 'Payment date cannot be in the future'; end if;
 if p_paid_amount is null or p_paid_amount<=0 or p_paid_amount<>round(p_paid_amount,2) then raise exception 'Invalid payment amount'; end if;
 if p_teacher_id<>v_actor or not exists(select from public.students where id=p_student_id and teacher_id=v_actor)
 then raise exception 'Not authorized'; end if;
 if p_key is null or p_method is null or p_method not in ('現金','轉帳','行動支付','其他') then raise exception 'Invalid receipt'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_student_id::text));
 select * into v_prior from public.payment_batches where teacher_id=v_actor and receipt_key=p_key;
 if found then
  if (v_prior.student_id,v_prior.period_start,v_prior.period_end,v_prior.paid_on,v_prior.paid_amount,v_prior.receipt_method)
    is distinct from (p_student_id,p_period_start,p_period_end,p_paid_on,p_paid_amount,p_method)
   then raise exception 'Receipt key already used'; end if;
  return v_prior.id;
 end if;
 -- Lock all eligible lesson rows to keep the amount calculation stable.
 perform 1 from public.lesson_records l
  where l.student_id=p_student_id and l.owner_id=p_teacher_id
    and l.lesson_date between p_period_start and p_period_end
    and l.type='lesson'
  order by l.lesson_date,l.id for update;

 for v_row in
  select l.id,l.total_amount,l.status,l.lesson_date from public.lesson_records l
  where l.student_id=p_student_id and l.owner_id=p_teacher_id
    and l.lesson_date between p_period_start and p_period_end
    and l.type='lesson' and l.total_amount>0
    and l.status not in ('家長已付款','老師已收到')
    and not exists(select 1 from public.family_requests r where r.lesson_id=l.id and r.kind='payment' and r.status in ('pending','approved'))
  order by l.lesson_date,l.id
 loop
  select coalesce(sum(i.allocated_amount - case when b.status='confirmed' then coalesce((
      select sum(ci.amount) from public.payment_batch_correction_items ci
      where ci.batch_id=i.batch_id and ci.lesson_id=i.lesson_id),0) else 0 end),0) into v_reserved
   from public.payment_batch_items i join public.payment_batches b on b.id=i.batch_id
   where i.lesson_id=v_row.id and b.status in ('pending','confirmed');
  v_sum:=v_sum+greatest(v_row.total_amount-v_reserved,0);
 end loop;
 if v_sum=0 then raise exception 'No eligible unpaid lessons for this period'; end if;
 if p_paid_amount>v_sum+0.005 then raise exception 'Payment exceeds available unpaid amount'; end if;

 insert into public.payment_batches (teacher_id,student_id,parent_id,period_start,period_end,paid_on,paid_amount,note,receipt_method,receipt_key)
 values (p_teacher_id,p_student_id,null,p_period_start,p_period_end,p_paid_on,p_paid_amount,'老師登記・'||p_method,p_method,p_key)
 returning id into v_batch;

 v_left:=p_paid_amount;
 for v_row in
  select l.id,l.total_amount from public.lesson_records l
  where l.student_id=p_student_id and l.owner_id=p_teacher_id
    and l.lesson_date between p_period_start and p_period_end
    and l.type='lesson' and l.total_amount>0
    and l.status not in ('家長已付款','老師已收到')
    and not exists(select 1 from public.family_requests r where r.lesson_id=l.id and r.kind='payment' and r.status in ('pending','approved'))
  order by l.lesson_date,l.id
 loop
  exit when v_left <= 0;
  select coalesce(sum(i.allocated_amount - case when b.status='confirmed' then coalesce((
      select sum(ci.amount) from public.payment_batch_correction_items ci
      where ci.batch_id=i.batch_id and ci.lesson_id=i.lesson_id),0) else 0 end),0) into v_reserved
   from public.payment_batch_items i join public.payment_batches b on b.id=i.batch_id
   where i.lesson_id=v_row.id and b.status in ('pending','confirmed');
  v_available:=least(v_left,greatest(v_row.total_amount-v_reserved,0));
  if v_available>0 then
   insert into public.payment_batch_items(batch_id,lesson_id,allocated_amount) values(v_batch,v_row.id,v_available);
   v_left:=v_left-v_available;
  end if;
 end loop;
 if v_left>0.005 then raise exception 'Could not allocate full reported amount'; end if;
 perform tutor_private.review_range_payment(v_batch,true,p_paid_on);
 return v_batch;
end; $$;

revoke all on function public.record_teacher_receipt(uuid,uuid,date,date,date,numeric,text,uuid) from public,anon;
grant execute on function public.record_teacher_receipt(uuid,uuid,date,date,date,numeric,text,uuid) to authenticated;

create function public.invitation_context(invite uuid, audience text) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('teacher',coalesce(nullif(trim(p.display_name),''),'未設定姓名的老師'),'child',s.name)
 from (
 select teacher_id,student_id,email from public.student_invites where audience='student' and id=invite
 union all
 select teacher_id,student_id,email from public.guardian_invites where audience='parent' and id=invite
 ) i join public.students s on s.id=i.student_id and s.teacher_id=i.teacher_id
 join public.profiles p on p.id=i.teacher_id
 join auth.users u on u.id=auth.uid() and lower(u.email)=lower(i.email)
 where not s.is_archived and u.email_confirmed_at is not null
$$;

create table tutor_private.series_rooms(
 rule uuid references public.recurring_schedules(id) on delete cascade,
 origin date, primary key(rule,origin),
 meet text check(meet ~ '^https://meet[.]google[.]com/[a-z]{3}-[a-z]{4}-[a-z]{3}$'),
 ticket uuid unique,expires timestamptz,checked_at timestamptz,checked_by uuid references auth.users(id) on delete set null
);
alter table tutor_private.series_rooms enable row level security;
revoke all on tutor_private.series_rooms from public,anon,authenticated;
create function public.series_times(teaching boolean)
returns table(rule uuid,origin date,subject text,day date,starts text,ends text,student_name text,meet text,checked_at timestamptz,available boolean)
language sql stable security definer set search_path='' as $$
 with bounds as (select (now() at time zone 'Asia/Taipei')::date as today)
 select r.id,k.d,r.subject::text,a.dt,r.start_time::text,r.end_time::text,s.name::text,c.meet,c.checked_at,
 now() between ((a.dt+r.start_time::time) at time zone 'Asia/Taipei')-interval '15 minutes'
 and ((a.dt+r.end_time::time) at time zone 'Asia/Taipei')
 from public.recurring_schedules r join public.students s on s.id=r.student_id and s.teacher_id=r.teacher_id
 cross join bounds
 cross join lateral (select today+i d from generate_series(0,180) i
 union select original_date from public.schedule_exceptions where schedule_id=r.id and moved_to between today and today+180) k
 left join public.schedule_exceptions e on e.schedule_id=r.id and e.original_date=k.d
 cross join lateral (select coalesce(e.moved_to,k.d) dt) a
 left join tutor_private.series_rooms c on c.rule=r.id and c.origin=k.d
 where not s.is_archived and a.dt between today and today+180 and (e.action is null or e.action='reschedule')
 and k.d>=r.starts_on and k.d<=coalesce(r.ends_on,k.d) and (r.cancelled_from is null or k.d<r.cancelled_from)
 and extract(isodow from k.d)::smallint=any(r.weekdays)
 and ((date_trunc('week',k.d::timestamp)::date-date_trunc('week',r.starts_on::timestamp)::date)/7)%r.every_weeks=0
 and not exists(select from public.lesson_records l where l.schedule_id=r.id and l.scheduled_date=k.d)
 and ((teaching and r.teacher_id=auth.uid()) or (not teaching and exists(
 select from public.student_links sl where sl.student_id=r.student_id and sl.user_id=auth.uid() and sl.teacher_id=r.teacher_id)))
 order by a.dt,r.start_time
$$;
create function public.configure_series_room(rid uuid, original date, expected date, issue boolean,address text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare k uuid; current_slot record;
begin
 perform from public.recurring_schedules where id=rid and teacher_id=auth.uid() for update;
 if not found then raise exception 'unavailable';end if;
 select * into strict current_slot from public.series_times(true) where rule=rid and origin=original and day=expected;
 if issue then
  if not current_slot.available then raise exception 'outside class';end if;
  k:=gen_random_uuid();
  insert into tutor_private.series_rooms(rule,origin,ticket,expires) values(rid,original,k,now()+interval '10 minutes')
  on conflict(rule,origin) do update set ticket=excluded.ticket,expires=excluded.expires where tutor_private.series_rooms.checked_at is null;
  if not found then raise exception 'already checked';end if;
 else
  insert into tutor_private.series_rooms(rule,origin,meet) values(rid,original,nullif(btrim(address),''))
  on conflict(rule,origin) do update set meet=excluded.meet;
 end if;
 return k;
end;$$;

create function public.attend_class(code uuid,confirm_attendance boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c tutor_private.series_rooms%rowtype; slot record;
begin
 select * into c from tutor_private.series_rooms where ticket=code and expires>now();
 if not found then return public.attend_room(code,confirm_attendance);end if;
 perform from public.recurring_schedules r join public.student_links sl on sl.student_id=r.student_id and sl.teacher_id=r.teacher_id
 where r.id=c.rule and sl.user_id=auth.uid() for share of r,sl;
 if not found then raise exception 'unavailable';end if;
 select * into strict slot from public.series_times(false) where rule=c.rule and origin=c.origin and available;
 if confirm_attendance then
  update tutor_private.series_rooms set checked_at=now(),checked_by=auth.uid(),ticket=null,expires=null
  where ticket=code and expires>now() and checked_at is null;
  if not found then raise exception 'unavailable';end if;
 end if;
 return jsonb_build_object('subject',slot.subject,'day',slot.day,'starts',slot.starts,'confirmed',confirm_attendance);
end;$$;

create function tutor_private.reset_series_room() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='schedule_exceptions' then
  if tg_op<>'INSERT' then update tutor_private.series_rooms set ticket=null,expires=null,checked_at=null,checked_by=null where rule=old.schedule_id and origin=old.original_date;end if;
  if tg_op<>'DELETE' then update tutor_private.series_rooms set ticket=null,expires=null,checked_at=null,checked_by=null where rule=new.schedule_id and origin=new.original_date;end if;
 else
  update tutor_private.series_rooms set ticket=null,expires=null,
    meet=case when old.student_id=new.student_id and old.teacher_id=new.teacher_id then meet end,
    checked_at=case when old.student_id=new.student_id and old.teacher_id=new.teacher_id then checked_at end,
    checked_by=case when old.student_id=new.student_id and old.teacher_id=new.teacher_id then checked_by end
    where rule=old.id;
 end if;
 return null;
end;$$;
create trigger reset_series_room after update on public.recurring_schedules for each row execute function tutor_private.reset_series_room();
create trigger reset_series_room after insert or update or delete on public.schedule_exceptions for each row execute function tutor_private.reset_series_room();
revoke all on function tutor_private.reset_series_room() from public,anon,authenticated;
revoke all on function public.series_times(boolean),public.configure_series_room(uuid,date,date,boolean,text),public.attend_class(uuid,boolean),public.invitation_context(uuid,text) from public,anon;
grant execute on function public.series_times(boolean),public.configure_series_room(uuid,date,date,boolean,text),public.attend_class(uuid,boolean),public.invitation_context(uuid,text) to authenticated;

-- Course edits require explicit teacher approval unless that relationship has been opted in.
create table tutor_private.course_access(
 student uuid primary key references public.students on delete cascade,
 teacher uuid not null, student_direct boolean not null default false, guardian_direct boolean not null default false
);
create table tutor_private.course_proposals(
 id uuid primary key default gen_random_uuid(),student uuid not null references public.students on delete cascade,
 teacher uuid not null,actor uuid not null, audience text not null, action text not null,target uuid,payload jsonb not null,
 previous jsonb,created_at timestamptz default now(),status text default 'pending',reviewed_at timestamptz
);
alter table tutor_private.course_access enable row level security;
alter table tutor_private.course_proposals enable row level security;
revoke all on tutor_private.course_access,tutor_private.course_proposals from public,anon,authenticated;
create index on tutor_private.course_proposals(teacher,status);
create index on tutor_private.course_proposals(actor,status);

create function public.course_permission(sid uuid,student_direct boolean,guardian_direct boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.students where id=sid and teacher_id=auth.uid() and not is_archived) then raise exception 'unavailable';end if;
 insert into tutor_private.course_access values(sid,auth.uid(),student_direct,guardian_direct)
 on conflict(student) do update set teacher=excluded.teacher,student_direct=excluded.student_direct,guardian_direct=excluded.guardian_direct;
end;$$;
create function tutor_private.course_actor(sid uuid,tid uuid,who uuid)
returns text language sql stable set search_path='' as $$
 select case when tid=who then 'teacher'
 when exists(select from public.student_guardians where student_id=sid and teacher_id=tid and guardian_id=who) then 'guardian'
 when exists(select from public.student_links where student_id=sid and teacher_id=tid and user_id=who) then 'student' end
$$;

alter function public.shared_course_action(text,uuid,uuid,jsonb) set schema tutor_private;
revoke all on function tutor_private.shared_course_action(text,uuid,uuid,jsonb),tutor_private.course_actor(uuid,uuid,uuid) from public,anon,authenticated;
create function public.shared_course_action(p_action text,p_student_id uuid,p_target_id uuid default null,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare tid uuid; who text; prior jsonb; proposal uuid;
begin
 select teacher_id into strict tid from public.students where id=p_student_id and not is_archived;
 who:=tutor_private.course_actor(p_student_id,tid,auth.uid());
 if who is null then raise exception 'unavailable';end if;
 if who='teacher' or exists(select from tutor_private.course_access a where a.student=p_student_id and a.teacher=tid
 and case when who='guardian' then a.guardian_direct else a.student_direct end) then
  return tutor_private.shared_course_action(p_action,p_student_id,p_target_id,p_payload);
 end if;
 if p_action not in ('create_lesson','create_schedule','update_lesson','update_schedule','cancel_lesson','cancel_schedule','change_occurrence','cancel_occurrence')
 or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>4096 then raise exception 'invalid request';end if;
 perform pg_advisory_xact_lock(hashtextextended(tid::text,42034));
 if p_action in ('change_occurrence','cancel_occurrence') then
  select to_jsonb(e) into prior from public.schedule_exceptions e where schedule_id=p_target_id and teacher_id=tid and original_date=(p_payload->>'original_date')::date;
 end if;
 if p_action in ('update_lesson','cancel_lesson') then
  if not exists(select from public.lesson_records l where l.id=p_target_id and l.student_id=p_student_id and l.owner_id=tid and l.type='planned') then raise exception 'unavailable'; end if;
 elsif p_action not in ('create_lesson','create_schedule') then
  if not exists(select from public.recurring_schedules r where r.id=p_target_id and r.student_id=p_student_id and r.teacher_id=tid) then raise exception 'unavailable';end if;
 end if;
 if exists(select from tutor_private.course_proposals where student=p_student_id and actor=auth.uid() and action=p_action and target is not distinct from p_target_id and payload=p_payload and status='pending')
 then raise exception '已送出相同申請';end if;
 if (select count(*) from tutor_private.course_proposals where actor=auth.uid() and status='pending')>=30 then raise exception '待處理申請過多';end if;
 insert into tutor_private.course_proposals(student,teacher,actor,audience,action,target,payload,previous)
 values(p_student_id,tid,auth.uid(),who,p_action,p_target_id,p_payload,prior) returning id into proposal;
 return jsonb_build_object('pending',true,'id',proposal);
end;$$;

create function public.course_decision(pid uuid,approve boolean)
returns void language plpgsql security definer set search_path='' as $$
declare q tutor_private.course_proposals%rowtype; prior jsonb;
begin
 select * into strict q from tutor_private.course_proposals where id=pid and teacher=auth.uid() and status='pending' for update;
 if approve then
  perform pg_advisory_xact_lock(hashtextextended(q.teacher::text,42034));
  if not exists(select from public.students where id=q.student and teacher_id=q.teacher and not is_archived)
   or tutor_private.course_actor(q.student,q.teacher,q.actor) is distinct from q.audience then raise exception '連結已變更';end if;
  if q.action in ('change_occurrence','cancel_occurrence') then
   select to_jsonb(e) into prior from public.schedule_exceptions e where schedule_id=q.target and teacher_id=q.teacher and original_date=(q.payload->>'original_date')::date for update;
   if prior is distinct from q.previous then raise exception '課程已異動，請退回';end if;
  end if;
  perform tutor_private.shared_course_action(q.action,q.student,q.target,q.payload||'{"cancellation_source":"student"}'::jsonb);
 end if;
 update tutor_private.course_proposals set status=case when approve then 'approved' else 'declined' end,reviewed_at=now() where id=pid;
end;$$;

create function public.course_inbox(teaching boolean)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('access',coalesce((select jsonb_agg(to_jsonb(a)-'teacher') from tutor_private.course_access a where teaching and a.teacher=auth.uid()),'[]'),
 'requests',coalesce((select jsonb_agg(x) from (
 select q.id,q.audience,q.action,q.payload,q.status,q.created_at,s.name,coalesce(q.previous->>'moved_to',l.lesson_date::text,q.payload->>'original_date',r.starts_on::text) as previous_day,
 coalesce(l.subject,r.subject) as subject
 from tutor_private.course_proposals q join public.students s on s.id=q.student and s.teacher_id=q.teacher
 left join public.lesson_records l on l.id=q.target and l.student_id=q.student
 left join public.recurring_schedules r on r.id=q.target and r.student_id=q.student
 where (teaching and q.teacher=auth.uid()) or (not teaching and q.actor=auth.uid() and tutor_private.course_actor(q.student,q.teacher,q.actor)=q.audience)
 order by (q.status='pending') desc,q.created_at desc limit 100) x),'[]'))
$$;
revoke all on function public.course_inbox(boolean),public.course_decision(uuid,boolean),public.course_permission(uuid,boolean,boolean),public.shared_course_action(text,uuid,uuid,jsonb) from public,anon;
grant execute on function public.course_inbox(boolean),public.course_decision(uuid,boolean),public.course_permission(uuid,boolean,boolean),public.shared_course_action(text,uuid,uuid,jsonb) to authenticated;

-- Preserve the deployed student projection and add only the effective leave date.
do $patch$
declare body text:=pg_get_functiondef('public.student_portal_data()'::regprocedure);
begin
 if strpos(body,'''moved_to'',e.moved_to')=0 then raise exception 'Unexpected student projection';end if;
 execute replace(body,'''moved_to'',e.moved_to','''moved_to'',e.moved_to,''leave_on'',e.leave_on');
end $patch$;
