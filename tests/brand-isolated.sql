-- Synthetic identities only. Run after 20261226030000_brand.sql on the disposable QA instance.
begin;
do $$
declare m uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); w uuid; result jsonb; data jsonb; version text;
 page jsonb:='{"slug":"qa-brand","title":"QA 教室","subjects":"數學","bio":"實體教學","contact":"教室窗口","published":true}';
 card jsonb:='{"title":"測試老師","subjects":"數學","bio":"從例子開始","contact":"私人名片","fees":"個人鐘點費","consent":true}';
begin
 insert into auth.users(id,email,email_confirmed_at) values(m,m::text||'@local.invalid',now()),(t,t::text||'@local.invalid',now());
 insert into public.profiles(id,display_name,last_role,enabled_roles,roles_configured)
 values(m,'QA','teacher',array['teacher'],true),(t,'QA','teacher',array['teacher'],true);
 insert into public.workspaces(owner_id) values(m) returning id into w;
 insert into public.workspaces(owner_id) values(t);
 perform set_config('request.jwt.claim.sub',t::text,true);
 result:=public.save_teacher_page(page||'{"title":"個人名片","contact":"私人名片","listed":true,"tone":"plum","area":"台北"}');
 if public.open_brand('qa-brand',false)->>'area' is distinct from '台北' or result->>'listed'<>'false'
  or public.open_brand('',false) is not null or exists(select from public.find_teacher_pages('',null)) then raise exception 'teacher visibility'; end if;
 begin
  perform public.save_teacher_page(result||'{"photo":"https://i.imgur.com@evil.invalid/file.jpg"}');
  raise exception 'accepted unsafe image';
 exception when others then if sqlerrm<>'invalid image' then raise; end if; end;
 perform tutor_private.v5_admin_grant_entitlement(w,'team',0,'fixture','brand isolation test');
 perform set_config('request.jwt.claim.sub',m::text,true);
 result:=public.studio_brand(w,'save',page);
 if public.open_brand('qa-brand',true)->>'title' is distinct from 'QA 教室' then raise exception 'independent brands'; end if;
 perform set_config('request.jwt.claim.sub',t::text,true);
 begin
  perform public.studio_brand(w,'read'); raise exception 'outsider';
 exception when others then if sqlerrm<>'team required' then raise; end if; end;
 insert into public.v5_team_roster(workspace_id,user_id) values(w,t);
 begin
  perform public.studio_brand(w,'save',page); raise exception 'member wrote brand';
 exception when others then if sqlerrm<>'denied' then raise; end if; end;
 card:=card||jsonb_build_object('studio_version',result->>'studio_version');
 begin
  perform public.studio_brand(w,'submit',card-'consent'); raise exception 'no consent';
 exception when others then if sqlerrm<>'consent required' then raise; end if; end;
 for i in 1..2 loop
  result:=public.studio_brand(w,'submit',card);
  version:=result#>>'{mine,version}';
  if result->>'page' is not null or public.open_brand('qa-brand',true)->'members'<>'[]'::jsonb then raise exception 'approval bypass'; end if;
  data:=jsonb_build_object('member',t,'version',version);
  perform set_config('request.jwt.claim.sub',m::text,true);
  result:=public.studio_brand(w,'approve',data);
  if jsonb_array_length(public.open_brand('qa-brand',true)->'members') is distinct from 1
   or public.open_brand('qa-brand',true)::text ~ '私人名片|個人鐘點費|user_id|consented_at' then raise exception 'bad projection'; end if;
  begin
   perform public.studio_brand(w,'return',data); raise exception 'old revision';
  exception when others then if sqlerrm<>'stale' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',t::text,true);
  if i=1 then
   perform public.studio_brand(w,'withdraw',public.studio_brand(w)->'mine');
  else
   delete from public.v5_team_roster where workspace_id=w and user_id=t;
   insert into public.v5_team_roster(workspace_id,user_id) values(w,t);
  end if;
  if public.open_brand('qa-brand',true)->'members' is distinct from '[]'::jsonb then raise exception 'stale authorization'; end if;
 end loop;
 if has_function_privilege('anon','public.studio_brand(uuid,text,jsonb)','execute') or
  has_function_privilege('authenticated','public.request_teacher(text,text)','execute') then raise exception 'open privilege'; end if;
 perform set_config('request.jwt.claim.sub',m::text,true);
 perform public.studio_brand(w,'save',(public.studio_brand(w)->'page')||'{"published":false}');
 if public.open_brand('qa-brand',true) is not null or public.open_brand('qa-brand',false) is null then raise exception 'wrong unpublish'; end if;
end;$$;
rollback;
