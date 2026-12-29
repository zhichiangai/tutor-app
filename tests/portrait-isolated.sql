-- Disposable local cluster only. A synthetic recipient public key must be installed.
begin;
do $$
declare
 t uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid(); ticket uuid; output jsonb; initial jsonb;
 form jsonb:='{"title":"測試老師","slug":"portrait-check","subjects":"國文","bio":"試教","photo":"","published":false}';
 payload text:=encode(decode('524946461800000057454250565038200c0000001000009d012a000100010000','hex'),'base64');
 photo text; out_page jsonb;
begin
 if has_function_privilege('anon','public.portrait_prepare(uuid,jsonb,text)','execute')
 or has_function_privilege('authenticated','public.portrait_commit(uuid,uuid,jsonb)','execute')
 or has_function_privilege('authenticated','public.portrait_prepare(uuid,jsonb,text)','execute')
 or has_schema_privilege('authenticated','portrait_runtime','usage')
 or not has_function_privilege('service_role','public.portrait_commit(uuid,uuid,jsonb)','execute') then
  raise exception 'bad grants';
 end if;
 insert into auth.users(id,email,email_confirmed_at) values(t,t::text||'@local.invalid',now()),(stranger,stranger::text||'@local.invalid',now());
 insert into public.profiles(id,display_name,last_role,enabled_roles,roles_configured)
 values(t,'QA','teacher',array['teacher'],true),(stranger,'QA','teacher',array['teacher'],true);
 insert into public.workspaces(owner_id) values(t),(stranger);
 perform set_config('request.jwt.claim.sub',t::text,true);
 initial:=public.save_teacher_page(form);
 form:=form||jsonb_build_object('updated_at',initial->'updated_at');
 output:=public.portrait_prepare(t,form,payload);
 ticket:=(output->>'ticket')::uuid;
 if ticket is null or length(output->>'cipher')<100 or output->>'sha' is distinct from encode(extensions.digest(decode(payload,'base64'),'sha256'),'hex')
  or public.portrait_prepare(t,form,payload)->>'error' is distinct from 'limit' then raise exception 'reservation';end if;
 if public.my_teacher_page() is distinct from initial then raise exception 'uncommitted change';end if;
 begin
  perform public.portrait_commit(t,ticket,form||'{"published":true}');
  raise exception 'draft was changed';
 exception when no_data_found then null;end;
 out_page:=public.portrait_commit(t,ticket,form);
 photo:=out_page#>>'{appearance,photo}';
 if photo is distinct from 'portrait:'||ticket||':'||(output->>'sha') or public.open_brand('portrait-check',false) is not null
  or public.my_teacher_page() is distinct from out_page or out_page?'owner_id' then raise exception 'private page';end if;
 if public.portrait_prepare(t,form,payload)->>'error' is distinct from 'stale' then raise exception 'stale write';end if;
 perform set_config('request.jwt.claim.sub',stranger::text,true);
 begin
  perform public.save_teacher_page(form||jsonb_build_object('updated_at',null,'slug','copy-attempt','photo',photo));
  raise exception 'photo stolen';
 exception when raise_exception then if sqlerrm<>'invalid image' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',t::text,true);
 begin
  perform public.save_teacher_page(out_page||'{"photo":""}');
  raise exception 'unexpected reset';
 exception when raise_exception then if sqlerrm<>'protected photo' then raise; end if;end;
 out_page:=public.save_teacher_page(out_page||jsonb_build_object('published',true,'photo',photo));
 if public.open_brand('portrait-check',false)->>'photo' is distinct from photo then raise exception 'share';end if;
 out_page:=public.save_teacher_page(out_page||'{"published":false}');
 if public.open_brand('portrait-check',false) is not null then raise exception 'revocation';end if;
 form:=form||jsonb_build_object('updated_at',out_page->'updated_at');
 output:=public.portrait_prepare(t,form,'');
 if output->>'previous' is distinct from photo then raise exception 'wrong removal';end if;
 out_page:=public.portrait_commit(t,(output->>'ticket')::uuid,form);
 if out_page#>>'{appearance,photo}' is distinct from '' then raise exception 'removal';end if;
 form:=form||jsonb_build_object('updated_at',out_page->'updated_at');
 update portrait_runtime.lease set attempts=8;
 if public.portrait_prepare(t,form,payload)->>'error' is distinct from 'limit' then raise exception 'frequency cap';end if;
end;$$;
rollback;
