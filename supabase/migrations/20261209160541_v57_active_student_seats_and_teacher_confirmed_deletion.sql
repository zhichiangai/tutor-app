-- V5.7: active student seats, reversible archive, and teacher-confirmed purge.
-- This file is source only until reviewed and applied through the release gate.

alter table public.students
  add column if not exists is_archived boolean not null default false;
alter table public.v5_team_students
  add column if not exists is_archived boolean not null default false;

create index if not exists students_active_workspace_idx
  on public.students(workspace_id) where is_archived=false;

-- Keep the historical identity ledger to prevent UUID reuse, while counting
-- only currently active rows for the entitlement. Archive/restore is serialized
-- on the workspace row just like student creation.
create or replace function tutor_private.v5_enforce_cumulative_student_quota()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_plan text; v_bonus integer; v_limit integer; v_used integer;
begin
  if tg_op='UPDATE' then
    if new.id<>old.id then
      raise exception '學生識別碼不可變更' using errcode='23514';
    end if;
    if new.workspace_id is distinct from old.workspace_id then
      raise exception '學生不可移轉到另一個工作空間' using errcode='23514';
    end if;
    if new.is_archived is not distinct from old.is_archived then return new; end if;
  end if;
  if new.workspace_id is null then
    raise exception 'V5: student workspace is required' using errcode='23514';
  end if;
  perform 1 from public.workspaces w where w.id=new.workspace_id for update;
  if not found then raise exception 'V5: workspace not found' using errcode='23503'; end if;

  if tg_op='INSERT' then
    if exists(select 1 from tutor_private.v5_student_seat_ledger
      where workspace_id=new.workspace_id and student_id=new.id) then
      raise exception '已刪除的學生識別碼不得重新使用' using errcode='23505';
    end if;
  end if;

  if not new.is_archived then
    select plan_code,extra_student_seats into v_plan,v_bonus
      from public.v5_workspace_entitlements where workspace_id=new.workspace_id;
    if not found then raise exception 'V5: workspace entitlement missing' using errcode='23514'; end if;
    v_limit := (case v_plan when 'free' then 3 when 'pro' then 20
      when 'team' then 100 else 0 end) + v_bonus;
    select count(*)::integer into v_used from public.students s
      where s.workspace_id=new.workspace_id and not s.is_archived
        and s.id<>coalesce(new.id,old.id);
    if v_used>=v_limit then
      raise exception '同時使用中的學生已達名額上限（% / %），請封存學生或升級方案',
        v_used,v_limit using errcode='P0001';
    end if;
  end if;

  insert into tutor_private.v5_student_seat_ledger(workspace_id,student_id)
    values(new.workspace_id,new.id) on conflict do nothing;
  return new;
end;$$;
drop trigger if exists zz_v5_student_seat_guard on public.students;
create trigger zz_v5_student_seat_guard
before insert or update on public.students for each row
execute function tutor_private.v5_enforce_cumulative_student_quota();

-- Team seats use the same active-student definition; lifetime identity rows
-- remain solely to prevent a deleted ID from being enrolled again.
create or replace function tutor_private.v5_team_student_quota_guard()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_workspace uuid;v_plan text;v_bonus int;v_used int;
begin
 select t.anchor_workspace_id into v_workspace from public.v5_teams t
  where t.id=new.team_id for update;
 if not found then raise exception 'Team 不存在' using errcode='23503'; end if;
 select e.plan_code,e.extra_student_seats into v_plan,v_bonus
  from public.v5_workspace_entitlements e where e.workspace_id=v_workspace;
 if not found then raise exception 'Team 方案資料尚未準備完成' using errcode='23514'; end if;
 if v_plan<>'team' then
  raise exception '必須啟用 Team 才能新增團隊學生' using errcode='42501';
 end if;
 if tg_op='UPDATE' then
  if new.id<>old.id or new.team_id<>old.team_id then
   raise exception '團隊學生不可移轉或更換識別碼' using errcode='23514';
  end if;
  if new.is_archived is not distinct from old.is_archived then return new; end if;
 end if;
 if tg_op='INSERT' and exists(select 1 from tutor_private.v5_team_student_seat_ledger l
   where l.team_id=new.team_id and l.student_id=new.id) then
  raise exception '學生識別碼不可重複使用' using errcode='23505';
 end if;
 if not new.is_archived then
  select count(*)::int into v_used from public.v5_team_students s
   where s.team_id=new.team_id and not s.is_archived
    and s.id<>coalesce(new.id,old.id);
  if v_used>=100+v_bonus then
   raise exception '團隊同時使用中的學生已達名額上限' using errcode='23514';
  end if;
 end if;
 if tg_op='INSERT' then
  insert into tutor_private.v5_team_student_seat_ledger(team_id,student_id)
   values(new.team_id,new.id);
 end if;
 return new;
end;$$;
drop trigger if exists v5_team_student_quota_guard on public.v5_team_students;
create trigger v5_team_student_quota_guard
before insert or update on public.v5_team_students for each row
execute function tutor_private.v5_team_student_quota_guard();

-- Archived students retain their history but cannot receive new classes,
-- invitations, guardian links or portal links until restored.
create function tutor_private.v57_require_active_student()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_teacher uuid;
begin
 if tg_op='UPDATE' and new.student_id is not distinct from old.student_id then
  return new;
 end if;
 if tg_table_name='lesson_records' then v_teacher:=new.owner_id;
 elsif tg_table_schema='tutor_private' then v_teacher:=new.created_by;
 else v_teacher:=new.teacher_id; end if;
 if exists(select 1 from public.students s where s.id=new.student_id
   and s.teacher_id=v_teacher and s.is_archived) then
  raise exception '這位學生已封存，請先恢復使用再新增課程或邀請。'
   using errcode='23514';
 end if;
 return new;
end;$$;
revoke all on function tutor_private.v57_require_active_student()
 from public,anon,authenticated;
do $$
declare v_table text;
begin
 foreach v_table in array array[
  'lesson_records','recurring_schedules','guardian_invites','student_invites',
  'family_requests','student_guardians','student_invitations','student_links',
  'v4_connection_requests'
 ] loop
  if to_regclass('public.'||v_table) is not null then
   execute format('drop trigger if exists v57_active_student_guard on public.%I',v_table);
   execute format('create trigger v57_active_student_guard before insert or update on public.%I for each row execute function tutor_private.v57_require_active_student()',v_table);
  end if;
 end loop;
end;$$;
do $$ begin
 if to_regclass('tutor_private.v4_invitation_links') is not null then
  execute 'drop trigger if exists v57_active_student_guard on tutor_private.v4_invitation_links';
  execute 'create trigger v57_active_student_guard before insert or update on tutor_private.v4_invitation_links for each row execute function tutor_private.v57_require_active_student()';
 end if;
end;$$;

create or replace function public.v5_my_plan()
returns jsonb language plpgsql security definer set search_path='' stable as $$
declare v_uid uuid:=(select auth.uid()); v_workspace uuid; v_plan text;
 v_bonus integer; v_students integer; v_teachers integer;
 v_student_limit integer; v_teacher_limit integer;
begin
 if v_uid is null then raise exception '請先登入'; end if;
 select w.id,e.plan_code,e.extra_student_seats into v_workspace,v_plan,v_bonus
  from public.workspaces w join public.v5_workspace_entitlements e on e.workspace_id=w.id
  where w.owner_id=v_uid;
 if not found then return null; end if;
 v_student_limit:=(case v_plan when 'free' then 3 when 'pro' then 20
  when 'team' then 100 else 0 end)+v_bonus;
 v_teacher_limit:=case v_plan when 'team' then 10 else 1 end;
 if v_plan='team' then
  select count(*)::int into v_students from public.v5_team_students s
   join public.v5_teams t on t.id=s.team_id
   where t.anchor_workspace_id=v_workspace and not s.is_archived;
  select count(*)::int into v_teachers from public.v5_team_roster r
   where r.workspace_id=v_workspace;
 else
  select count(*)::int into v_students from public.students s
   where s.workspace_id=v_workspace and not s.is_archived;
  select count(*)::int into v_teachers from public.workspace_members m
   where m.workspace_id=v_workspace and m.role in('owner','admin','teacher');
 end if;
 return jsonb_build_object('plan',v_plan,'student_used',v_students,
  'student_limit',v_student_limit,'teacher_used',v_teachers,
  'teacher_limit',v_teacher_limit,'student_can_add',v_students<v_student_limit,
  'teacher_can_add',v_teachers<v_teacher_limit,
  'monthly_price_twd',case v_plan when 'pro' then 99 when 'team' then 399 else 0 end,
  'billing_enabled',true);
end;$$;
revoke all on function public.v5_my_plan() from public,anon,authenticated;
grant execute on function public.v5_my_plan() to authenticated;

create or replace function tutor_private.v5_admin_snapshot_private()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 return coalesce((select jsonb_agg(jsonb_build_object(
  'workspace_id',w.id,'workspace_name',w.name,'plan',e.plan_code,
  'extra_student_seats',e.extra_student_seats,
  'student_used',(case when e.plan_code='team' then
   (select count(*)::int from public.v5_team_students s
    join public.v5_teams t on t.id=s.team_id
    where t.anchor_workspace_id=w.id and not s.is_archived)
   else (select count(*)::int from public.students s
    where s.workspace_id=w.id and not s.is_archived) end),
  'qa_deleted_eligible',(select count(*)::int from tutor_private.v5_student_seat_ledger l
   where l.workspace_id=w.id and l.is_qa_at_first_seen
    and not exists(select 1 from public.students s
     where s.id=l.student_id and s.workspace_id=l.workspace_id)),
  'teacher_used',(case when e.plan_code='team' then
   (select count(*)::int from public.v5_team_roster r where r.workspace_id=w.id)
   else (select count(*)::int from public.workspace_members m
    where m.workspace_id=w.id and m.role in('owner','admin','teacher')) end),
  'student_limit',(case e.plan_code when 'free' then 3 when 'pro' then 20 else 100 end)+e.extra_student_seats,
  'teacher_limit',case e.plan_code when 'team' then 10 else 1 end
 ) order by w.created_at,w.id) from public.workspaces w
 join public.v5_workspace_entitlements e on e.workspace_id=w.id),'[]'::jsonb);
end;$$;
revoke all on function tutor_private.v5_admin_snapshot_private()
 from public,anon,authenticated;
grant execute on function tutor_private.v5_admin_snapshot_private() to service_role;

-- Subscription checkout records; no card information is stored by Tutor.
create table tutor_private.v57_ecpay_subscriptions(
 id uuid primary key default gen_random_uuid(),
 merchant_trade_no text not null unique check(merchant_trade_no ~ '^[A-Za-z0-9]{1,20}$'),
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 plan_code text not null check(plan_code in ('pro','team')),
 amount_twd integer not null check(amount_twd in (99,399)),
 status text not null default 'pending' check(status in ('pending','active','failed','cancel_pending','cancelled')),
 ecpay_period_no text,
 last_trade_no text,
 last_payment_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table tutor_private.v57_ecpay_subscriptions enable row level security;
revoke all on tutor_private.v57_ecpay_subscriptions from public,anon,authenticated;

create function public.v57_start_plan_checkout(p_plan_code text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=(select auth.uid()); v_workspace uuid;
 v_amount integer; v_trade_no text; v_order tutor_private.v57_ecpay_subscriptions%rowtype;
 v_current_plan text;
begin
 if v_actor is null then raise exception '請先登入' using errcode='42501'; end if;
 if p_plan_code not in ('pro','team') then raise exception '不支援的方案' using errcode='22023'; end if;
 v_amount:=case p_plan_code when 'pro' then 99 else 399 end;
 select w.id into v_workspace from public.workspaces w where w.owner_id=v_actor for update;
 if not found then raise exception '請先建立個人家教空間' using errcode='23514'; end if;
 select e.plan_code into v_current_plan from public.v5_workspace_entitlements e
  where e.workspace_id=v_workspace;
 if not found then raise exception '方案資料尚未準備完成' using errcode='23514'; end if;
 if (case v_current_plan when 'free' then 0 when 'pro' then 1 when 'team' then 2 else 99 end)>=
    (case p_plan_code when 'pro' then 1 when 'team' then 2 else 99 end) then
  raise exception '只能升級至更高方案' using errcode='22023';
 end if;
 if exists(select 1 from tutor_private.v57_ecpay_subscriptions s
   where s.owner_id=v_actor and s.status in ('active','cancel_pending')
    and (s.status='cancel_pending' or s.plan_code=p_plan_code)) then
  raise exception '已有相同方案或方案切換正在處理中' using errcode='23514';
 end if;
 select * into v_order from tutor_private.v57_ecpay_subscriptions s
  where s.owner_id=v_actor and s.plan_code=p_plan_code and s.status='pending'
   and s.created_at>now()-interval '20 minutes'
  order by s.created_at desc limit 1;
 if not found then
  v_trade_no:='T'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,19));
  insert into tutor_private.v57_ecpay_subscriptions(
   merchant_trade_no,workspace_id,owner_id,plan_code,amount_twd)
   values(v_trade_no,v_workspace,v_actor,p_plan_code,v_amount)
   returning * into v_order;
 end if;
 return jsonb_build_object('merchant_trade_no',v_order.merchant_trade_no,
  'plan_code',v_order.plan_code,'amount_twd',v_order.amount_twd);
end;$$;
revoke all on function public.v57_start_plan_checkout(text) from public,anon;
grant execute on function public.v57_start_plan_checkout(text) to authenticated;

-- Called only by the signed ECPay callback after CheckMacValue validation.
-- Reserve any existing recurring subscription for cancellation before changing
-- entitlement, so Plus -> Team cannot leave two recurring charges active.
create function public.v57_prepare_ecpay_callback(
 p_merchant_trade_no text,p_amount_twd integer,p_rtn_code integer,
 p_period_no text,p_trade_no text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_order tutor_private.v57_ecpay_subscriptions%rowtype;
 v_old tutor_private.v57_ecpay_subscriptions%rowtype;
begin
 select * into v_order from tutor_private.v57_ecpay_subscriptions s
  where s.merchant_trade_no=p_merchant_trade_no for update;
 if not found then raise exception '訂單不存在' using errcode='P0002'; end if;
 if p_amount_twd is distinct from v_order.amount_twd then
  raise exception '付款金額與方案不符' using errcode='23514'; end if;
 if p_rtn_code<>1 then
  update tutor_private.v57_ecpay_subscriptions set
   status=case when status='active' then 'active' else 'failed' end,
   last_trade_no=coalesce(nullif(p_trade_no,''),last_trade_no),updated_at=now()
   where id=v_order.id;
  return jsonb_build_object('accepted',true,'paid',false);
 end if;
 if v_order.status='active' then
  return jsonb_build_object('accepted',true,'paid',true,'finalized',true);
 end if;
 if v_order.status not in ('pending','cancel_pending') then
  raise exception '此付款訂單已結束' using errcode='23514'; end if;
 select * into v_old from tutor_private.v57_ecpay_subscriptions s
  where s.owner_id=v_order.owner_id and s.id<>v_order.id
   and s.status in ('active','cancel_pending')
  order by s.created_at desc limit 1 for update;
 if found and v_old.plan_code=v_order.plan_code then
  raise exception '相同方案已存在定期付款' using errcode='23514'; end if;
 if found and (case v_old.plan_code when 'free' then 0 when 'pro' then 1 when 'team' then 2 else 99 end)>=
  (case v_order.plan_code when 'pro' then 1 when 'team' then 2 else 99 end) then
  raise exception '付款方案不可低於目前有效方案' using errcode='23514'; end if;
 if found then
  update tutor_private.v57_ecpay_subscriptions set status='cancel_pending',updated_at=now()
   where id=v_old.id;
 end if;
 update tutor_private.v57_ecpay_subscriptions set
   ecpay_period_no=coalesce(nullif(p_period_no,''),ecpay_period_no),
   last_trade_no=coalesce(nullif(p_trade_no,''),last_trade_no),
   last_payment_at=now(),updated_at=now() where id=v_order.id;
 return jsonb_build_object('accepted',true,'paid',true,
  'finalized',false,'old_merchant_trade_no',v_old.merchant_trade_no,
  'new_merchant_trade_no',v_order.merchant_trade_no);
end;$$;
revoke all on function public.v57_prepare_ecpay_callback(text,integer,integer,text,text)
 from public,anon,authenticated;
grant execute on function public.v57_prepare_ecpay_callback(text,integer,integer,text,text)
 to service_role;

create function public.v57_finalize_ecpay_callback(p_new_trade_no text,p_old_trade_no text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_new tutor_private.v57_ecpay_subscriptions%rowtype;
begin
 select * into v_new from tutor_private.v57_ecpay_subscriptions s
  where s.merchant_trade_no=p_new_trade_no for update;
 if not found then raise exception '新方案訂單不存在' using errcode='P0002'; end if;
 if v_new.status='active' then
  return jsonb_build_object('accepted',true,'finalized',true);
 end if;
 if p_old_trade_no is not null then
  update tutor_private.v57_ecpay_subscriptions set status='cancelled',updated_at=now()
   where merchant_trade_no=p_old_trade_no and owner_id=v_new.owner_id
    and status='cancel_pending';
  if not found then raise exception '舊方案定期付款狀態不符' using errcode='23514'; end if;
 end if;
 update tutor_private.v57_ecpay_subscriptions set status='active',updated_at=now()
  where id=v_new.id and status='pending';
 if not found then raise exception '新方案訂單狀態不符' using errcode='23514'; end if;
 update public.v5_workspace_entitlements set plan_code=v_new.plan_code,updated_at=now()
  where workspace_id=v_new.workspace_id;
 return jsonb_build_object('accepted',true,'finalized',true);
end;$$;
revoke all on function public.v57_finalize_ecpay_callback(text,text)
 from public,anon,authenticated;
grant execute on function public.v57_finalize_ecpay_callback(text,text) to service_role;

-- Private, transaction-scoped authorization lets the confirmed teacher remove
-- only one student's protected financial history without disabling triggers.
create table if not exists tutor_private.v4_student_purge_authorizations(
 txid bigint not null, teacher_id uuid not null, student_id uuid not null,
 primary key(txid,teacher_id,student_id)
);
alter table tutor_private.v4_student_purge_authorizations enable row level security;
revoke all on tutor_private.v4_student_purge_authorizations from public,anon,authenticated;

create or replace function tutor_private.v4_student_purge_is_authorized(
 p_student_id uuid,p_teacher_id uuid
) returns boolean language sql security definer set search_path='' stable as $$
 select exists(select 1 from tutor_private.v4_student_purge_authorizations a
  where a.txid=pg_catalog.txid_current() and a.teacher_id=p_teacher_id
   and a.student_id=p_student_id and p_teacher_id=(select auth.uid()))
$$;
revoke all on function tutor_private.v4_student_purge_is_authorized(uuid,uuid)
 from public,anon,authenticated;

create or replace function tutor_private.prevent_financial_lesson_delete()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tutor_private.v4_student_purge_is_authorized(old.student_id,old.owner_id) then
  return old;
 end if;
 if old.status in ('老師已收到','家長已付款')
  or exists(select 1 from public.payment_batch_items i where i.lesson_id=old.id)
  or exists(select 1 from public.family_requests r where r.lesson_id=old.id
    and r.kind='payment' and r.status in ('pending','approved')) then
  raise exception 'Reconcile paid lesson before deleting its financial history' using errcode='42501';
 end if;
 return old;
end;$$;

create or replace function tutor_private.v4_keep_correction_immutable()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_student uuid; v_teacher uuid;
begin
 if tg_table_name='payment_batch_corrections' then
  select b.student_id,b.teacher_id into v_student,v_teacher
   from public.payment_batches b where b.id=old.batch_id;
 else
  select l.student_id,l.owner_id into v_student,v_teacher
   from public.lesson_records l where l.id=old.lesson_id;
 end if;
 if tg_op='DELETE' and tutor_private.v4_student_purge_is_authorized(v_student,v_teacher)
 then return old; end if;
 raise exception 'Payment correction audit is immutable' using errcode='42501';
end;$$;

create or replace function public.v4_set_student_archived(
 p_student_id uuid,p_archived boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=(select auth.uid()); v_student public.students%rowtype;
begin
 if v_actor is null or p_student_id is null or p_archived is null then
  raise exception '請先登入並選擇學生' using errcode='42501'; end if;
 select * into v_student from public.students s
  where s.id=p_student_id and s.teacher_id=v_actor for update;
 if not found then raise exception '找不到由你管理的學生' using errcode='42501'; end if;
 if v_student.is_archived=p_archived then
  return jsonb_build_object('student_id',p_student_id,'is_archived',p_archived);
 end if;
 if p_archived then
  update public.recurring_schedules set cancelled_from=coalesce(cancelled_from,current_date)
   where student_id=p_student_id and teacher_id=v_actor and cancelled_from is null;
 end if;
 update public.students set is_archived=p_archived
  where id=p_student_id and teacher_id=v_actor;
 return jsonb_build_object('student_id',p_student_id,'is_archived',p_archived);
end;$$;
revoke all on function public.v4_set_student_archived(uuid,boolean) from public,anon;
grant execute on function public.v4_set_student_archived(uuid,boolean) to authenticated;

create or replace function public.v4_delete_student_permanently(
 p_student_id uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=(select auth.uid()); v_name text; v_lessons integer;
 v_batches integer; v_corrections integer;
begin
 if v_actor is null or p_student_id is null then
  raise exception '請先登入並選擇學生' using errcode='42501'; end if;
 select s.name into v_name from public.students s
  where s.id=p_student_id and s.teacher_id=v_actor for update;
 if not found then raise exception '找不到由你管理的學生' using errcode='42501'; end if;

 -- A Tutor student linked to separately owned Team financial records cannot
 -- be purged without first resolving that shared ownership explicitly.
 if to_regclass('tutor_private.v56_team_family_bridge_proposals') is not null and exists(
  select 1 from tutor_private.v56_team_family_bridge_proposals p
   where p.v4_student_id=p_student_id) then
  raise exception '這位學生仍連結團隊共同資料，請先在團隊資料中解除連結，再永久刪除。'
   using errcode='23514';
 end if;
 if exists(select 1 from tutor_private.v4_invitation_links i
  where i.student_id=p_student_id and i.created_by is distinct from v_actor) then
  raise exception '這位學生仍有其他管理者建立的帳號邀請，請先解除連結再永久刪除。'
   using errcode='23514';
 end if;

 select count(*)::int into v_lessons from public.lesson_records l
  where l.owner_id=v_actor and l.student_id=p_student_id;
 select count(*)::int into v_batches from public.payment_batches b
  where b.teacher_id=v_actor and b.student_id=p_student_id;
 select count(*)::int into v_corrections from public.payment_batch_corrections c
  join public.payment_batches b on b.id=c.batch_id
  where b.teacher_id=v_actor and b.student_id=p_student_id;

 insert into tutor_private.v4_student_purge_authorizations(txid,teacher_id,student_id)
  values(pg_catalog.txid_current(),v_actor,p_student_id);
 delete from public.family_requests where teacher_id=v_actor and student_id=p_student_id;
 delete from public.guardian_invites where teacher_id=v_actor and student_id=p_student_id;
 delete from public.student_guardians where teacher_id=v_actor and student_id=p_student_id;
 delete from public.recurring_schedules where teacher_id=v_actor and student_id=p_student_id;
 delete from public.payment_batch_correction_items ci using public.lesson_records l
  where ci.lesson_id=l.id and l.owner_id=v_actor and l.student_id=p_student_id;
 delete from public.payment_batch_correction_items ci using public.payment_batches b
  where ci.batch_id=b.id and b.teacher_id=v_actor and b.student_id=p_student_id;
 delete from tutor_private.payment_correction_status_authorizations a
  using public.payment_batch_corrections c,public.payment_batches b
  where a.correction_id=c.id and c.batch_id=b.id
   and b.teacher_id=v_actor and b.student_id=p_student_id;
 delete from public.payment_batch_corrections c using public.payment_batches b
  where c.batch_id=b.id and b.teacher_id=v_actor and b.student_id=p_student_id;
 delete from public.payment_batch_items i using public.payment_batches b
  where i.batch_id=b.id and b.teacher_id=v_actor and b.student_id=p_student_id;
 delete from public.v4_payment_batch_qa_marks q using public.payment_batches b
  where q.batch_id=b.id and b.teacher_id=v_actor and b.student_id=p_student_id;
 delete from tutor_private.v4_payment_batch_qa_audit q using public.payment_batches b
  where q.batch_id=b.id and b.teacher_id=v_actor and b.student_id=p_student_id;
 delete from public.v4_lesson_qa_marks q using public.lesson_records l
  where q.lesson_id=l.id and l.owner_id=v_actor and l.student_id=p_student_id;
 delete from tutor_private.v4_lesson_qa_audit q using public.lesson_records l
  where q.lesson_id=l.id and l.owner_id=v_actor and l.student_id=p_student_id;
 delete from tutor_private.v4_qa_receipt_reconciliation_authorizations a
  where a.teacher_id=v_actor and (
   exists(select 1 from public.lesson_records l where l.id=a.lesson_id
     and l.owner_id=v_actor and l.student_id=p_student_id)
   or exists(select 1 from public.payment_batches b where b.id=a.batch_id
     and b.teacher_id=v_actor and b.student_id=p_student_id));
 delete from public.payment_batches where teacher_id=v_actor and student_id=p_student_id;
 delete from public.lesson_records where owner_id=v_actor and student_id=p_student_id;
 delete from public.v4_connection_requests where teacher_id=v_actor and student_id=p_student_id;
 delete from tutor_private.v4_invitation_links where created_by=v_actor and student_id=p_student_id;
 delete from public.students where id=p_student_id and teacher_id=v_actor;
 if not found then raise exception '學生資料未能完整刪除，已取消整筆操作'; end if;
 delete from tutor_private.v4_student_purge_authorizations
  where txid=pg_catalog.txid_current() and teacher_id=v_actor and student_id=p_student_id;
 return jsonb_build_object('deleted',true,'student_name',v_name,
  'lessons_deleted',v_lessons,'payments_deleted',v_batches,
  'payment_corrections_deleted',v_corrections);
end;$$;
revoke all on function public.v4_delete_student_permanently(uuid) from public,anon;
grant execute on function public.v4_delete_student_permanently(uuid) to authenticated;
