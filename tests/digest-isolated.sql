begin;
do $$
declare v jsonb; u uuid:=gen_random_uuid(); initial int;
begin
 if has_function_privilege('anon','public.ops_three_day_digest()','execute')
 or has_function_privilege('authenticated','public.ops_three_day_digest()','execute')
 or not has_function_privilege('service_role','public.ops_three_day_digest()','execute') then raise exception 'role';end if;
 v:=public.ops_three_day_digest();
 initial:=(v->>'joined')::int;
 if v->>'backupFresh'<>'false' or (v->>'expectedTables')::int<1 then raise exception 'backup';end if;
 insert into auth.users(id,email,created_at) values(u,'qa@local.invalid',now()-interval '1 day');
 if (public.ops_three_day_digest()->>'joined')::int<>initial+1 then raise exception 'joined';end if;
 insert into tutor_private.ops_testers(user_id,label) values(u,'A');
 v:=public.ops_three_day_digest();
 if (v->>'joined')::int<>initial or v::text like '%@%' or v::text like '%'||u::text||'%' then raise exception 'private';end if;
end;$$;
rollback;
