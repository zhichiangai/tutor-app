begin;

-- Operational reservations only. No image, draft, owner ID or durable business
-- record lives here. A restart discards leases, never a saved page or photo.
create schema portrait_runtime;
revoke all on schema portrait_runtime from public,anon,authenticated,service_role;
create unlogged table portrait_runtime.lease(
 account bytea primary key, token uuid not null unique, until_at timestamptz not null,
 day_tw date not null, attempts int not null, draft_hash bytea not null, sha text not null
);
alter table portrait_runtime.lease enable row level security;
revoke all on portrait_runtime.lease from public,anon,authenticated,service_role;

-- Lock order: teacher first, capacity second. Keep the original validation
-- for every ordinary field and the original URLs. A client cannot insert,
-- swap, clear or resurrect a protected reference via the normal save RPC.
create function portrait_runtime.checked(u uuid, draft jsonb, changing boolean)
returns jsonb language plpgsql set search_path='' as $$
declare prev tutor_private.teacher_pages%rowtype; d jsonb; old_photo text;
begin
 if u is null or not exists(select from public.profiles where id=u and roles_configured and 'teacher'=any(enabled_roles))
 or not exists(select from public.workspaces where owner_id=u) then raise exception 'teacher required';end if;
 perform pg_advisory_xact_lock(hashtext('teacher_page'),hashtext(u::text));
 select * into prev from tutor_private.teacher_pages where owner_id=u for update;
 if prev.updated_at is distinct from (draft->>'updated_at')::timestamptz then raise exception 'stale';end if;
 if prev.slug is not null and prev.slug is distinct from draft->>'slug' then raise exception 'fixed slug';end if;
 old_photo:=coalesce(prev.appearance->>'photo','');
 d:=coalesce(prev.appearance,'{}')||draft;
 if changing then
  if draft->>'photo' is distinct from '' then raise exception 'unexpected photo';end if;
 elsif old_photo like 'portrait:%' then
  if d->>'photo' is distinct from old_photo then raise exception 'protected photo';end if;
  return tutor_private.brand_fields(d||'{"photo":""}'::jsonb,'teacher')||jsonb_build_object('photo',old_photo);
 end if;
 return tutor_private.brand_fields(d,'teacher');
end;$$;

create function portrait_runtime.write_page(u uuid, d jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare saved tutor_private.teacher_pages%rowtype;
begin
 insert into tutor_private.teacher_pages(owner_id,slug,title,subjects,bio,fees,contact,published,listed,appearance)
 values(u,d->>'slug',d->>'title',d->>'subjects',d->>'bio',d->>'fees',d->>'contact',(d->>'published')::boolean,false,
  d-array['slug','title','subjects','bio','fees','contact','published'])
 on conflict(owner_id) do update set title=excluded.title,subjects=excluded.subjects,bio=excluded.bio,fees=excluded.fees,
 contact=excluded.contact,published=excluded.published,listed=false,appearance=excluded.appearance,updated_at=clock_timestamp()
 returning * into saved;
 return to_jsonb(saved)-'owner_id';
end;$$;
revoke all on function portrait_runtime.checked(uuid,jsonb,boolean),portrait_runtime.write_page(uuid,jsonb)
 from public,anon,authenticated,service_role;

create or replace function public.save_teacher_page(draft jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 return portrait_runtime.write_page(u,portrait_runtime.checked(u,draft,false));
end;$$;

-- Only the trusted backend receives ciphertext. Never return storage paths or
-- service credentials to the caller. A lease binds the exact validated form.
create function public.portrait_prepare(actor uuid,draft jsonb,payload text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 acct bytea:=extensions.digest(actor::text,'sha256'); t uuid:=gen_random_uuid();
 today date:=(now() at time zone 'Asia/Taipei')::date;
 n int; slots int; raw bytea; sha256 text:=''; seal text:=''; prior text; keydata bytea;
begin
 if payload is null or length(payload)>32768 or pg_column_size(draft)>16384 then raise exception 'invalid request';end if;
 perform portrait_runtime.checked(actor,draft,true);
 if exists(select from tutor_private.teacher_pages where slug=draft->>'slug' and owner_id<>actor) then
  return '{"error":"duplicate"}';
 end if;
 select appearance->>'photo' into prior from tutor_private.teacher_pages where owner_id=actor;
 if payload='' and coalesce(prior,'') not like 'portrait:%' then raise exception 'no previous portrait';end if;
 perform pg_advisory_xact_lock(hashtext('portrait_capacity'),134);
 delete from portrait_runtime.lease where day_tw<today and until_at<now();
 if exists(select from portrait_runtime.lease where account=acct and until_at>now()) then
  return '{"error":"limit"}';
 end if;
 select coalesce(max(attempts),0) into n from portrait_runtime.lease where account=acct and day_tw=today;
 if payload<>'' then
  if n>=8 or (select coalesce(sum(attempts),0) from portrait_runtime.lease where day_tw=today)>=500 then
   return '{"error":"limit"}';
  end if;
  -- Count all versions, including orphaned objects. No write to the storage schema.
  select count(*) into slots from storage.objects where bucket_id='tutor-portraits';
  if slots+(select count(*) from portrait_runtime.lease where until_at>now() and sha<>'')>=2048 then
   return '{"error":"capacity"}';
  end if;
  raw:=decode(payload,'base64');
  if octet_length(raw) not between 32 and 24576 or translate(encode(raw,'base64'),chr(10),'')<>payload
    or substring(raw from 1 for 4)<>decode('52494646','hex') or substring(raw from 9 for 8)<>decode('5745425056503820','hex')
    or substring(raw from 24 for 7)<>decode('9d012a00010001','hex') then raise exception 'invalid webp';end if;
  sha256:=encode(extensions.digest(raw,'sha256'),'hex');
  select pub into strict keydata from tutor_private.ops_backup_key;
  seal:=encode(extensions.pgp_pub_encrypt_bytea(raw,keydata,'compress-algo=0,cipher-algo=aes256'),'base64');
  n:=n+1;
 end if;
 insert into portrait_runtime.lease(account,token,until_at,day_tw,attempts,draft_hash,sha)
 values(acct,t,clock_timestamp()+interval '2 minutes',today,n,extensions.digest(draft::text,'sha256'),sha256)
 on conflict(account) do update set token=t,until_at=excluded.until_at,day_tw=today,attempts=n,draft_hash=excluded.draft_hash,sha=sha256;
 return jsonb_build_object('ticket',t,'sha',sha256,'cipher',seal,'previous',
  case when prior like 'portrait:%' then prior else '' end);
exception when raise_exception then
 if sqlerrm='stale' then return '{"error":"stale"}'; end if;
 raise;
end;$$;

-- Called only after the backend has checked Storage AND the encrypted Drive readback.
create function public.portrait_commit(actor uuid,ticket uuid,draft jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d jsonb; digest_hex text;
begin
 d:=portrait_runtime.checked(actor,draft,true);
 update portrait_runtime.lease set until_at='-infinity'
 where account=extensions.digest(actor::text,'sha256') and token=ticket and until_at>clock_timestamp()
 and draft_hash=extensions.digest(draft::text,'sha256') returning sha into strict digest_hex;
 if digest_hex<>'' then
  d:=d||jsonb_build_object('photo','portrait:'||ticket::text||':'||digest_hex);
 end if;
 return portrait_runtime.write_page(actor,d);
exception
 when unique_violation then return '{"error":"duplicate"}';
 when raise_exception then
  if sqlerrm='stale' then return '{"error":"stale"}'; end if;
  raise;
end;$$;
revoke all on function public.portrait_prepare(uuid,jsonb,text), public.portrait_commit(uuid,uuid,jsonb)
 from public,anon,authenticated,service_role;
grant execute on function public.portrait_prepare(uuid,jsonb,text), public.portrait_commit(uuid,uuid,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
