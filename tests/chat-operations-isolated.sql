begin;
do $$
declare
 t uuid:=gen_random_uuid(); f uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
 c jsonb; ticket uuid;
begin
 if inet_server_addr() is not null or current_setting('data_directory') not like '%/temp/qa.%/db'
 then raise exception 'isolated QA only';end if;
 assert not has_function_privilege('authenticated','public.in_person_counts()','execute');
 assert not has_function_privilege('anon','public.in_person_counts()','execute');
 assert has_function_privilege('service_role','public.in_person_counts()','execute');
 assert not has_table_privilege('authenticated','tutor_private.event_candidates','select');
 insert into auth.users(id,email,email_confirmed_at) select id,id||'@local.invalid',now() from unnest(array[t,f]) id;
 insert into tutor_private.trial_room(id,maker,teacher,family,persona,topic,area,minutes,buffer,fee,travel,created)
 select k,f,t,f,'parent','試教','臺北',60,10,0,0,now()-interval '2 days' from unnest(array[a,b]) k;
 insert into tutor_private.trial_post(room,author,body,kind,sent)
 values(a,f,'開始','message',now()-interval '28 hours'),(a,t,'回覆','message',now()-interval '26 hours'),
 (a,t,'確認','confirm',now()-interval '25 hours'),(b,f,'詢問','message',now()-interval '10 minutes');
 insert into tutor_private.trial_pref(actor,mail) values (t,true);
 assert not exists(select from tutor_private.event_candidates where uid=t);
 insert into tutor_private.renew_qa(uid,address,expires,events_since) values(t,t||'@local.invalid',now()+interval '1 day',now()-interval '2 hours');
 assert not exists(select from tutor_private.event_candidates where uid=t);
 insert into tutor_private.trial_post(room,author,body,kind,sent)
 values(a,f,'詢問','message',now()-interval '38 minutes'),(b,f,'追問','message',now()-interval '40 minutes');
 assert (select count(*)=1 from tutor_private.event_candidates where uid=t and ref like 'trial-digest:%');
 update tutor_private.trial_room set expires=now()-interval '1 hour' where teacher=t;
 assert not exists(select from tutor_private.event_candidates where uid=t);
 update tutor_private.trial_room set expires=now()+interval '1 day' where teacher=t;
 insert into tutor_private.trial_party(room,actor,seen) values(a,t,now()),(b,t,now());
 assert not exists(select from tutor_private.event_candidates where uid=t);
 update tutor_private.trial_party set seen=now()-interval '1 hour' where actor=t;
 insert into tutor_private.trial_safety(actor,target,blocked) values(f,t,true);
 assert not exists(select from tutor_private.event_candidates where uid=t);
 update tutor_private.trial_safety set blocked=false where actor=f;
 update tutor_private.trial_pref set mail=false where actor=t;
 assert not exists(select from tutor_private.event_candidates where uid=t);
 update tutor_private.trial_pref set mail=true where actor=t;
 c:=public.event_qa_exchange('claim');
 ticket:=(c->>'attempt')::uuid;
 assert c->>'recipient'=t||'@local.invalid' and c->>'kind'='change';
 assert public.event_qa_exchange('claim') is null;
 assert public.event_qa_exchange('check',ticket)=jsonb_build_object('recipient',t||'@local.invalid');
 perform public.event_qa_exchange('sent',ticket);
 assert public.event_qa_exchange('claim') is null;
 insert into tutor_private.trial_post(room,author,body,kind,sent) values(b,f,'改期','offer',clock_timestamp());
 assert exists(select from tutor_private.event_candidates where uid=t and ref like 'trial:%');
 update tutor_private.renew_qa set expires=now()-interval '1 hour' where uid=t;
 assert not exists(select from tutor_private.event_candidates where uid=t);
 c:=public.in_person_counts()->'chatOps';
 assert (c->>'rooms')::int>=2 and (c->>'answered')::int>=1 and (c->>'mature')::int>=1;
 assert (c->>'booked')::int>=1 and (c->>'messages')::int>=4 and (c->>'digests')::int>=1;
 assert (c->>'dbBytes')::bigint>0 and (c->>'chatBytes')::bigint>0;
 assert c::text not like '%@%' and c::text not like '%詢問%';
end $$;
rollback;
