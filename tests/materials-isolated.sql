begin;
do $$
declare u uuid:=gen_random_uuid(); w uuid; s uuid; f uuid; b jsonb; n integer;
begin
 if inet_server_addr() is not null or current_setting('data_directory') not like '%/tutor-qa-1218/temp/qa.%/db' then raise exception 'isolated only'; end if;
 insert into auth.users(id,email) values(u,u::text||'@local.invalid');
 insert into public.workspaces(owner_id) values(u) returning id into w;
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into public.students(teacher_id,name,workspace_id,hourly_rate) values(u,'File QA',w,0) returning id into s;
 if has_function_privilege('authenticated','public.claim_daily_export()','EXECUTE') or has_function_privilege('authenticated','public.reserve_lesson_file(uuid,uuid,text,text,bigint,boolean)','EXECUTE') then raise exception 'unsafe grants';end if;
 begin
 perform public.reserve_lesson_file(gen_random_uuid(),s,'x','image/png',8,false);
 raise exception 'unexpected access';
 exception when others then if sqlerrm<>'not allowed' then raise;end if;end;
 if (public.lesson_upload_limits(s)->>'available')::bigint is distinct from 100000000 then raise exception 'quota preview';end if;
 for i in 1..10 loop
 f:=public.reserve_lesson_file(u,s,'x','application/pdf',10000000,false);
 end loop;
 begin
 perform public.reserve_lesson_file(u,s,'overflow','image/png',1,false);
 raise exception 'overflow accepted';
 exception when others then if sqlerrm<>'quota exceeded' then raise;end if;end;
 if not public.queue_lesson_file(f,u,repeat('a',64)) then raise exception 'queue';end if;
 if (select count(*) from public.lesson_file_list('teacher'))<>0 then raise exception 'quarantine'; end if;
 perform public.complete_lesson_file(f,u,10000000,'application/pdf',repeat('a',64));
 perform public.gift_lesson_space(w,u,50,30,'isolated quota test');
 perform public.reserve_lesson_file(u,s,'gift','image/png',1,false);
 update tutor_private.file_quota_grants set amount=500000000 where workspace=w;
 update tutor_private.lesson_files set bytes=50000000 where workspace=w and id<>f and label='x';
 perform public.reserve_lesson_file(u,s,'fill','application/pdf',9999999,false);
 for i in 1..3 loop
 perform public.reserve_lesson_file(u,s,'fill','application/pdf',10000000,false);
 end loop;
 if (public.lesson_capacity()->>'used')::bigint<>500000000 then raise exception 'capacity';end if;
 begin
 perform public.reserve_lesson_file(u,s,'overflow','image/png',1,false);
 raise exception 'platform overflow accepted';
 exception when others then if sqlerrm<>'platform quota exceeded' then raise;end if;end;
 if (select count(*) from public.lesson_file_list('teacher'))<>1 then raise exception 'visibility';end if;
 select count(*) into n from information_schema.tables where table_schema in ('public','tutor_private') and table_type='BASE TABLE' and table_name not in ('ops_backup','ops_backup_key');
 insert into tutor_private.ops_backup(created_at,table_count,sha256,ciphertext) values(now(),n,repeat('b',64),decode('1122','hex'));
 b:=public.claim_daily_export();
 if b is null or public.claim_daily_export() is not null then raise exception 'locking'; end if;
 perform public.finish_daily_export(now(),true);
 begin
 perform public.confirm_monthly_restore(now(),repeat('0',64),n);
 raise exception 'bad restore accepted';
 exception when others then if sqlerrm<>'snapshot mismatch' then raise;end if;end;
 perform public.confirm_monthly_restore(now(),encode(sha256(decode('1122','hex')),'hex'),n);
 if public.recovery_summary()->'restore'->>'status' is distinct from 'verified' then raise exception 'restore';end if;
 if public.recovery_summary()->'drive'->>'status' is distinct from 'verified' or public.claim_daily_export() is not null then raise exception 'retry'; end if;
end$$;
rollback;
