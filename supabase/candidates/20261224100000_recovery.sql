begin;
create table tutor_private.recovery_checks(
 kind text primary key check(kind in ('drive','archive','restore')),
 snapshot_at timestamptz not null,
 status text not null check(status in ('running','verified','failed')),
 checked_at timestamptz not null default now(),
 verified_at timestamptz
);
alter table tutor_private.recovery_checks enable row level security;
revoke all on tutor_private.recovery_checks from public,anon,authenticated;
create function public.recovery_summary() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(kind,jsonb_build_object('status',status,'verified_at',verified_at,'snapshot_at',snapshot_at,'checked_at',checked_at)),'{}'::jsonb)
 from tutor_private.recovery_checks
$$;
create function public.claim_daily_export() returns jsonb
language plpgsql security definer set search_path='' as $$
declare b tutor_private.ops_backup%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended('tutor_daily_drive',0));
 select * into strict b from tutor_private.ops_backup order by created_at desc limit 1;
 if b.created_at>now() or b.created_at<now()-interval '24 hours' or octet_length(b.ciphertext)=0 or b.table_count<>(
 select count(*) from information_schema.tables where table_schema in ('public','tutor_private') and table_type='BASE TABLE' and table_name not in ('ops_backup','ops_backup_key'))
 then raise exception 'snapshot unavailable'; end if;
 if exists(select from tutor_private.recovery_checks where kind='drive' and snapshot_at=b.created_at and
 (status='verified' or (status='running' and checked_at>now()-interval '15 minutes'))) then return null; end if;
 insert into tutor_private.recovery_checks(kind,snapshot_at,status) values('drive',b.created_at,'running')
 on conflict(kind) do update set snapshot_at=b.created_at,status='running',checked_at=now();
 return jsonb_build_object('at',b.created_at,'sha',b.sha256,'tables',b.table_count,'cipher',encode(b.ciphertext,'base64'));
end$$;
create function public.finish_daily_export(taken timestamptz,passed boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 update tutor_private.recovery_checks set checked_at=now(),status=case when passed then 'verified' else 'failed' end,
 verified_at=case when passed then now() else verified_at end
 where kind='drive' and snapshot_at=taken and status='running';
 if not found then raise exception 'stale claim'; end if;
end$$;
revoke all on function public.recovery_summary(),public.claim_daily_export(),public.finish_daily_export(timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.recovery_summary(),public.claim_daily_export(),public.finish_daily_export(timestamptz,boolean) to service_role;
create function public.confirm_monthly_restore(taken timestamptz, seal text, total int) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from tutor_private.ops_backup b where b.created_at=taken
  and b.table_count=total and encode(pg_catalog.sha256(b.ciphertext),'hex')=seal
  and b.created_at between now()-interval '7 days' and now())
 then raise exception 'snapshot mismatch'; end if;
 insert into tutor_private.recovery_checks(kind,snapshot_at,status,verified_at)
 values('archive',taken,'verified',now()),('restore',taken,'verified',now())
 on conflict(kind) do update set snapshot_at=excluded.snapshot_at,checked_at=now(),verified_at=now(),status='verified'
 where tutor_private.recovery_checks.snapshot_at<excluded.snapshot_at;
 return true;
end$$;
revoke all on function public.confirm_monthly_restore(timestamptz,text,int) from public,anon,authenticated;
grant execute on function public.confirm_monthly_restore(timestamptz,text,int) to service_role;
commit;
