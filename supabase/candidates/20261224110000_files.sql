begin;
create table tutor_private.file_quota_grants(
 id uuid primary key default gen_random_uuid(),
 workspace uuid not null references public.workspaces on delete cascade,
 amount bigint not null check(amount between 1 and 50000000000),
 operator_id uuid,
 expires_at timestamptz not null, reason text not null check(length(btrim(reason))>=10)
);
create table tutor_private.lesson_files(
 id uuid primary key default gen_random_uuid(),
 workspace uuid not null references public.workspaces on delete cascade,
 student uuid not null references public.students on delete restrict,
 uploader uuid not null references auth.users on delete restrict,
 kind text not null check(kind in ('resource','homework')),
 label text not null check(length(btrim(label)) between 1 and 120),
 bytes bigint not null check(bytes>0),
 mime text not null check(mime in ('application/pdf','image/jpeg','image/png','image/webp')),
 family boolean not null default false,
 state text not null default 'reserved' check(state in ('reserved','queued','ready','rejected')),
 checksum text check(checksum ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default now(),
 check(state<>'ready' or checksum is not null),
 check(kind<>'homework' or not family)
);
create index lesson_files_workspace on tutor_private.lesson_files(workspace,state);
alter table tutor_private.file_quota_grants enable row level security;
alter table tutor_private.lesson_files enable row level security;
revoke all on tutor_private.lesson_files,tutor_private.file_quota_grants from public,anon,authenticated;
create function public.reserve_lesson_file(actor uuid,sid uuid,filename text,media text,size_bytes bigint,for_family boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare s public.students%rowtype; tier text; cap bigint; used bigint; allowed bigint; fid uuid;
begin
 select * into strict s from public.students where id=sid and not is_archived;
 if actor is null or (s.teacher_id<>actor and (for_family or not exists(
  select from public.student_links where user_id=actor and teacher_id=s.teacher_id and student_id=sid)))
 then raise exception 'not allowed'; end if;
 -- Serialise all workspaces before either balance is read. Expired reservations
 -- still count globally until the private object is confirmed absent.
 perform pg_catalog.pg_advisory_xact_lock(1224,2026);
 if (select count(*) from tutor_private.lesson_files where uploader=actor and created_at>now()-interval '1 hour')>=30
 then raise exception 'upload rate exceeded';end if;
 select plan_code into strict tier from public.v5_workspace_entitlements where workspace_id=s.workspace_id for update;
 cap:=case tier when 'team' then 10000000000 when 'pro' then 1000000000 else 100000000 end;
 allowed:=case when media='application/pdf' then case tier when 'team' then 50 when 'pro' then 30 else 10 end
 else case when tier in ('team','pro') then 10 else 5 end end * 1000000;
 if size_bytes>allowed then raise exception 'file too large';end if;
 select cap+coalesce(sum(amount),0) into cap from tutor_private.file_quota_grants where workspace=s.workspace_id and expires_at>now();
 select coalesce(sum(bytes),0) into used from tutor_private.lesson_files where workspace=s.workspace_id
 and state<>'rejected';
 if used+size_bytes>cap then raise exception 'quota exceeded';end if;
 select coalesce(sum(bytes),0) into used from tutor_private.lesson_files where state<>'rejected';
 if used+size_bytes>500000000 then raise exception 'platform quota exceeded';end if;
 insert into tutor_private.lesson_files(workspace,student,uploader,kind,label,bytes,mime,family)
 values(s.workspace_id,sid,actor,case when s.teacher_id=actor then 'resource' else 'homework' end,filename,size_bytes,media,for_family)
 returning id into fid;
 return fid;
end$$;
create function public.complete_lesson_file(fid uuid,actor uuid,actual_size bigint,actual_type text,clean_hash text)
returns void language plpgsql security definer set search_path='' as $$
begin
 update tutor_private.lesson_files f set state='ready',checksum=clean_hash
 from public.students s where f.id=fid and f.uploader=actor and s.id=f.student and f.workspace=s.workspace_id
 and not s.is_archived and (s.teacher_id=actor or exists(select from public.student_links where student_id=s.id and user_id=actor and teacher_id=s.teacher_id))
 and f.state='queued' and f.bytes=actual_size and f.mime=actual_type and f.checksum=clean_hash;
 if not found then raise exception 'invalid reservation';end if;
end$$;
create function public.lesson_file_list(mode text)
returns table(id uuid,student_id uuid,student_name text,label text,kind text,bytes bigint,created_at timestamptz,checksum text,mime text)
language sql stable security definer set search_path='' as $$
 select f.id,s.id,s.name::text,f.label,f.kind,f.bytes,f.created_at,f.checksum,f.mime from tutor_private.lesson_files f
 join public.students s on s.id=f.student and s.workspace_id=f.workspace
 where f.state='ready' and not s.is_archived and (f.kind='homework' or f.uploader=s.teacher_id) and (
 (mode='teacher' and s.teacher_id=auth.uid()) or
 (mode='student' and (f.kind='resource' or f.uploader=auth.uid()) and exists(select from public.student_links x where x.student_id=s.id and x.teacher_id=s.teacher_id and x.user_id=auth.uid())) or
 (mode='parent' and f.family and exists(select from public.student_guardians x where x.student_id=s.id and x.teacher_id=s.teacher_id and x.guardian_id=auth.uid())))
 order by f.created_at desc
$$;
revoke all on function public.reserve_lesson_file(uuid,uuid,text,text,bigint,boolean),public.complete_lesson_file(uuid,uuid,bigint,text,text),public.lesson_file_list(text) from public,anon,authenticated;
grant execute on function public.reserve_lesson_file(uuid,uuid,text,text,bigint,boolean),public.complete_lesson_file(uuid,uuid,bigint,text,text) to service_role;
grant execute on function public.lesson_file_list(text) to authenticated;
create function public.lesson_upload_targets(mode text)
returns table(id uuid,label text) language sql stable security definer set search_path='' as $$
 select s.id,s.name::text from public.students s where not s.is_archived and (
 (mode='teacher' and s.teacher_id=auth.uid()) or
 (mode='student' and s.teacher_id<>auth.uid() and exists(select from public.student_links x
  where x.student_id=s.id and x.teacher_id=s.teacher_id and x.user_id=auth.uid())))
 order by s.name
$$;
revoke all on function public.lesson_upload_targets(text) from public,anon;
grant execute on function public.lesson_upload_targets(text) to authenticated;
create function public.queue_lesson_file(fid uuid,actor uuid,hash text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 update tutor_private.lesson_files set state='queued',checksum=hash
 where id=fid and uploader=actor and state='reserved' and created_at>now()-interval '15 minutes' and hash is not null;
 return found;
end$$;
create function public.lesson_scan_queue() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) from
 (select id,uploader,workspace,bytes,mime,checksum,state from tutor_private.lesson_files
 where state='queued' or (state='reserved' and created_at<now()-interval '30 minutes')
 order by created_at limit 10) q
$$;
create function public.reject_lesson_file(fid uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 update tutor_private.lesson_files set state='rejected' where id=fid and
 (state='queued' or (state='reserved' and created_at<now()-interval '30 minutes'));
 return found;
end$$;
revoke all on function public.queue_lesson_file(uuid,uuid,text),public.lesson_scan_queue(),public.reject_lesson_file(uuid) from public,anon,authenticated;
grant execute on function public.queue_lesson_file(uuid,uuid,text),public.lesson_scan_queue(),public.reject_lesson_file(uuid) to service_role;
create function public.lesson_file_reservation(fid uuid,actor uuid) returns bigint
language sql stable security definer set search_path='' as $$
 select bytes from tutor_private.lesson_files where id=fid and uploader=actor and state='reserved' and created_at>now()-interval '15 minutes'
$$;
revoke all on function public.lesson_file_reservation(uuid,uuid) from public,anon,authenticated;
grant execute on function public.lesson_file_reservation(uuid,uuid) to service_role;
create function public.my_file_status() returns table(label text,state text,bytes bigint)
language sql stable security definer set search_path='' as $$
 select f.label,f.state,f.bytes from tutor_private.lesson_files f where f.uploader=auth.uid() and f.state<>'ready'
 and f.created_at>now()-interval '7 days' order by f.created_at desc limit 20
$$;
revoke all on function public.my_file_status() from public,anon;
grant execute on function public.my_file_status() to authenticated;
create function public.lesson_capacity() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('limit',500000000,'used',coalesce(sum(bytes) filter(where state<>'rejected'),0),
 'queued',count(*) filter(where state='queued'),'ready',count(*) filter(where state='ready'),
 'rejected',count(*) filter(where state='rejected'),'oldest',min(created_at) filter(where state='queued'))
 from tutor_private.lesson_files
$$;
create function public.gift_lesson_space(wid uuid,operator_id uuid,mb int,days int,note text)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform pg_catalog.pg_advisory_xact_lock(1224,2026);
 if mb not in (25,50,100) or days not in (7,30,90) or operator_id is null or length(btrim(note)) not between 10 and 500
 or exists(select from tutor_private.file_quota_grants where workspace=wid and expires_at>now())
 then raise exception 'invalid or active gift';end if;
 insert into tutor_private.file_quota_grants(workspace,operator_id,amount,expires_at,reason)
 values(wid,operator_id,mb*1000000,now()+make_interval(days=>days),note);
end$$;
revoke all on function public.lesson_capacity(),public.gift_lesson_space(uuid,uuid,int,int,text) from public,anon,authenticated;
grant execute on function public.lesson_capacity(),public.gift_lesson_space(uuid,uuid,int,int,text) to service_role;
commit;
