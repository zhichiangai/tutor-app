-- Replay tests/fixtures/recruitment-pilot.sql before this rollback-only test.
begin;
set local plpgsql.check_asserts=on;
do $$
declare
 t uuid:=gen_random_uuid(); f uuid:=gen_random_uuid(); kid uuid:=gen_random_uuid(); x uuid:=gen_random_uuid();
 card jsonb; need jsonb; d jsonb; msg jsonb; thread jsonb; result jsonb; other jsonb;
 teacher_card jsonb:='{"name":"林老師","subject":"國中數學","area":"臺北市大安區","time":"週三晚上",
   "about":"先做程度評估，再訂每週進度。","price":800,"consent":"yes","revision":0}';
 parent_need jsonb:='{"subject":"國中數學","area":"臺北市大安區","time":"週五晚上",
   "about":"想先安排一次實體試教。","price":850,"consent":"yes","revision":0}';
begin
 if inet_server_addr() is not null or current_setting('data_directory') not like '%/temp/qa.%/db' then raise exception 'isolated QA only';end if;
 insert into auth.users(id,email,email_confirmed_at) select id,id||'@local.invalid',now() from unnest(array[t,f,kid,x]) id;
 insert into public.profiles(id,display_name,last_role,enabled_roles,roles_configured) values
  (t,'private-name','teacher',array['teacher'],true),(f,'private-name','parent',array['parent'],true),
  (kid,'private-name','student',array['student'],true),(x,'private-name','parent',array['parent'],true);
 insert into public.workspaces(owner_id) values(t);
 insert into tutor_private.pilot_members(actor,persona) values(t,'teacher'),(f,'parent'),(kid,'student');
 assert not has_function_privilege('anon','public.recruit_pilot(text,text,jsonb)','execute');
 assert not has_table_privilege('authenticated','tutor_private.pilot_listings','select');
 perform set_config('request.jwt.claim.sub',x::text,true);
 begin perform public.recruit_pilot('list','parent');raise exception 'missing pilot membership';exception when others then if sqlerrm<>'not allowed' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',t::text,true);
 begin perform public.recruit_pilot('publish','teacher',teacher_card-'consent');raise exception 'no consent';exception when others then if sqlerrm<>'invalid listing' then raise;end if;end;
 begin perform public.recruit_pilot('publish','teacher',teacher_card||'{"about":"not allowed"}');raise exception 'free text accepted';exception when others then if sqlerrm<>'invalid listing' then raise;end if;end;
 perform public.recruit_pilot('publish','teacher',teacher_card);
 card:=public.recruit_pilot('list','teacher')->'mine';
 assert card->>'name'='林老師' and (card->>'live')::boolean;
 perform set_config('request.jwt.claim.sub',kid::text,true);
 d:=public.recruit_pilot('list','student');
 assert not d?'price' and d::text not like '%"price"%' and d::text not like '%private-name%' and d::text not like '%'||t::text||'%';
 assert exists(select from jsonb_array_elements(d->'cards') j where j->>'code'=card->>'code');
 begin perform public.recruit_pilot('contact','student',card);raise exception 'minor contacted';exception when others then if sqlerrm<>'guardian required' then raise;end if;end;
 begin perform public.recruit_pilot('list','parent');raise exception 'impersonation';exception when others then if sqlerrm<>'not allowed' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',f::text,true);
 perform public.recruit_pilot('publish','parent',parent_need||'{"name":"private-name","secret":"private-name"}');
 need:=public.recruit_pilot('list','parent')->'mine';
 assert need->>'name'='家長徵師' and need::text not like '%private-name%';
 result:=public.recruit_pilot('contact','parent',card);
 assert not result?'code' and not (result->>'existing')::boolean;
 perform set_config('request.jwt.claim.sub',t::text,true);
 thread:=public.trial_desk('read','teacher',result);
 assert thread->>'connected'='true' and thread->'posts'->-1->>'kind'='message';
 assert (select code is null from tutor_private.trial_room where id=(result->>'id')::uuid);
 other:=public.recruit_pilot('contact','teacher',need);
 assert other->>'id'=result->>'id' and (other->>'existing')::boolean;
 perform public.trial_desk('cancel','teacher',jsonb_build_object('id',thread->'id','version',thread->'version'));
 other:=public.recruit_pilot('contact','teacher',need);
 assert other->>'id'<>result->>'id' and not (other->>'existing')::boolean;
 perform set_config('request.jwt.claim.sub',f::text,true);
 msg:=public.trial_desk('read','parent',other);
 assert msg->'posts'->-1->>'text' like '%週五晚上%';
 perform public.recruit_pilot('pause','parent',need);
 begin perform public.recruit_pilot('publish','parent',parent_need);raise exception 'stale accepted';exception when others then if sqlerrm<>'stale' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',t::text,true);
 begin perform public.recruit_pilot('contact','teacher',need);raise exception 'paused listing reachable';exception when others then if sqlerrm<>'not available' then raise;end if;end;
 perform public.trial_desk('block','teacher',jsonb_build_object('id',other->'id','version',msg->'version'));
 perform set_config('request.jwt.claim.sub',f::text,true);
 assert not exists(select from jsonb_array_elements(public.recruit_pilot('list','parent')->'cards') j where j->>'code'=card->>'code');
 begin perform public.recruit_pilot('contact','parent',card);raise exception 'blocked listing reachable';exception when others then if sqlerrm<>'not available' then raise;end if;end;
end$$;
rollback;
