begin;
do $$
declare
 u uuid:=gen_random_uuid(); w uuid; a uuid; b uuid; item jsonb;
begin
 insert into auth.users(id,email) values(u,u::text||'@local.invalid');
 insert into public.workspaces(owner_id) values(u) returning id into w;
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into public.students(teacher_id,name,workspace_id,hourly_rate) values(u,'First',w,400) returning id into a;
 insert into public.students(teacher_id,name,workspace_id,hourly_rate) values(u,'Second',w,400) returning id into b;
 item:=public.v5_my_plan();
 if item->>'student_limit' is distinct from '2' or item->>'student_can_add' is distinct from 'false' then raise exception 'plan';end if;
 if not exists(select from jsonb_array_elements(tutor_private.v5_admin_snapshot_private()) j
   where j->>'workspace_id'=w::text and j->>'student_limit'='2') then raise exception 'admin';end if;
 begin
  insert into public.students(teacher_id,name,workspace_id,hourly_rate) values(u,'Third',w,400);
  raise exception 'third accepted';
 exception when sqlstate 'P0001' then if sqlerrm not like '%名額上限%' then raise;end if;end;
 update public.students set is_archived=true where id=a;
 insert into public.students(teacher_id,name,workspace_id,hourly_rate) values(u,'Replacement',w,400);
 begin
  update public.students set is_archived=false where id=a;
  raise exception 'restore accepted';
 exception when sqlstate 'P0001' then if sqlerrm not like '%名額上限%' then raise;end if;end;
 perform tutor_private.v5_admin_grant_entitlement(w,'free',1,'fixture','bonus seat check');
 update public.students set is_archived=false where id=a;
 perform tutor_private.v5_admin_grant_entitlement(w,'free',0,'fixture','preserve existing students');
 if (select count(*) from public.students where workspace_id=w and not is_archived)<>3 then raise exception 'history';end if;
 if public.v5_my_plan()->>'student_can_add' is distinct from 'false' then raise exception 'over limit';end if;
end;$$;
rollback;
