begin;
create table tutor_private.lesson_pass(
 id uuid primary key, teacher uuid not null references auth.users,
 student uuid not null references public.students, label text not null check(length(btrim(label)) between 1 and 50),
 quantity int not null check(quantity between 1 and 200),
 created timestamptz not null default clock_timestamp(), closed timestamptz
);
create table tutor_private.pass_use(
 id uuid primary key default gen_random_uuid(), pass uuid not null references tutor_private.lesson_pass,
 lesson uuid not null, original_rate numeric not null, original_amount numeric not null,
 reserved timestamptz not null default clock_timestamp(), used timestamptz, released timestamptz
);
create unique index pass_one_per_lesson on tutor_private.pass_use(lesson) where released is null;
create index pass_uses on tutor_private.pass_use(pass);
alter table tutor_private.lesson_pass enable row level security;
alter table tutor_private.pass_use enable row level security;
revoke all on tutor_private.lesson_pass,tutor_private.pass_use from public,anon,authenticated;

create function public.lesson_passes(mode text)
returns table(id uuid,student_id uuid,student_name text,label text,quantity int,reserved bigint,used bigint,entries jsonb)
language sql stable security definer set search_path='' as $$
 select p.id,p.student,s.name::text,p.label,p.quantity,
 count(x.id) filter(where x.used is null),count(x.used),
 coalesce(jsonb_agg(jsonb_build_object('lesson',x.lesson,'day',l.lesson_date,'subject',l.subject,'used',x.used is not null)
 order by l.lesson_date) filter(where x.id is not null),'[]'::jsonb)
 from tutor_private.lesson_pass p join public.students s on s.id=p.student and s.teacher_id=p.teacher
 left join tutor_private.pass_use x on x.pass=p.id and x.released is null
 left join public.lesson_records l on l.id=x.lesson and l.student_id=p.student and l.owner_id=p.teacher
 where p.closed is null and not s.is_archived and
 ((mode='teacher' and p.teacher=auth.uid()) or
 (mode='student' and exists(select from public.student_links a where a.student_id=p.student and a.user_id=auth.uid())) or
 (mode='parent' and exists(select from public.student_guardians a where a.student_id=p.student and a.guardian_id=auth.uid())))
 group by p.id,s.name order by p.created desc;
$$;

create function public.new_lesson_pass(request_id uuid,student_id uuid,title text,units int)
returns uuid language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.students s where s.id=student_id and s.teacher_id=auth.uid() and not s.is_archived for share;
 if not found then raise exception 'denied';end if;
 insert into tutor_private.lesson_pass(id,teacher,student,label,quantity)
 values(request_id,auth.uid(),student_id,btrim(title),units) on conflict(id) do nothing;
 if not exists(select from tutor_private.lesson_pass where id=request_id and teacher=auth.uid()
 and student=student_id and label=btrim(title) and quantity=units) then raise exception 'mismatch';end if;
 return request_id;
end;$$;

create function public.apply_lesson_pass(pid uuid,lid uuid,release_slot boolean)
returns void language plpgsql security definer set search_path='' as $$
declare p tutor_private.lesson_pass%rowtype;l public.lesson_records%rowtype;x tutor_private.pass_use%rowtype;
begin
 select * into strict l from public.lesson_records where id=lid and owner_id=auth.uid() and type='planned' for update;
 select * into strict p from tutor_private.lesson_pass where id=pid and teacher=auth.uid() and student=l.student_id and closed is null for update;
 if l.status<>'未付款' or exists(select from public.payment_batch_items where lesson_id=lid)
 or not exists(select from public.students where id=p.student and not is_archived and teacher_id=p.teacher)
 then raise exception 'locked';end if;
 if release_slot then
  update tutor_private.pass_use set released=clock_timestamp() where lesson=lid and pass=pid and released is null and used is null returning * into strict x;
  update public.lesson_records set hourly_rate=x.original_rate,total_amount=x.original_amount where id=lid;
 else
  if (select count(*) from tutor_private.pass_use where pass=pid and released is null)>=p.quantity then raise exception 'empty';end if;
  insert into tutor_private.pass_use(pass,lesson,original_rate,original_amount) values(pid,lid,l.hourly_rate,l.total_amount);
  update public.lesson_records set hourly_rate=0,total_amount=0 where id=lid;
 end if;
end;$$;

create function tutor_private.pass_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare x tutor_private.pass_use%rowtype;
begin
 select * into x from tutor_private.pass_use where lesson=old.id and released is null for update;
 if not found then
  if tg_op='DELETE' then return old;end if;
  return new;
 end if;
 if tg_op='DELETE' then
  if x.used is not null then raise exception '已扣堂紀錄不可刪除';end if;
  update tutor_private.pass_use set released=clock_timestamp() where id=x.id;
  return old;
 end if;
 if (new.id,new.student_id,new.owner_id,new.workspace_id) is distinct from (old.id,old.student_id,old.owner_id,old.workspace_id)
 or new.status<>'未付款' then raise exception '請先解除套票';end if;
 if new.type='lesson' then
  if x.used is null then update tutor_private.pass_use set used=clock_timestamp() where id=x.id;end if;
 elsif new.type in ('leave','moved') then
  update tutor_private.pass_use set released=clock_timestamp() where id=x.id;
  new.hourly_rate:=x.original_rate;new.total_amount:=0;
  return new;
 elsif new.type='planned' and x.used is not null then
  update tutor_private.pass_use set used=null where id=x.id;
 elsif new.type<>'planned' then raise exception 'invalid state';
 end if;
 new.hourly_rate:=0;new.total_amount:=0;
 return new;
end;$$;
create trigger pass_guard before update or delete on public.lesson_records for each row execute function tutor_private.pass_guard();
revoke all on function tutor_private.pass_guard() from public,anon,authenticated;
revoke all on function public.lesson_passes(text),public.new_lesson_pass(uuid,uuid,text,int),public.apply_lesson_pass(uuid,uuid,boolean) from public,anon;
grant execute on function public.lesson_passes(text),public.new_lesson_pass(uuid,uuid,text,int),public.apply_lesson_pass(uuid,uuid,boolean) to authenticated;
commit;
