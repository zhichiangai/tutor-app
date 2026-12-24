begin;
create table tutor_private.teaching_links(
 id uuid primary key default gen_random_uuid(),
 teacher uuid not null references auth.users on delete cascade,
 student uuid not null references public.students on delete cascade,
 title text not null check(char_length(title) between 1 and 90),
 url text not null check(length(url)<=2048 and url ~ '^https://(drive[.]google[.]com|docs[.]google[.]com|www[.]youtube[.]com|youtu[.]be)/[^[:space:]]+$'),
 family boolean not null default false,
 created_at timestamptz not null default now(),
 unique(teacher,student,url)
);
create index teaching_links_student on tutor_private.teaching_links(student,created_at desc);
alter table tutor_private.teaching_links enable row level security;
revoke all on tutor_private.teaching_links from public,anon,authenticated;
create function public.teaching_materials(mode text)
returns table(id uuid,student_id uuid,student_name text,title text,url text,family boolean)
language sql stable security definer set search_path='' as $$
 select m.id,s.id,s.name::text,m.title,m.url,m.family
 from tutor_private.teaching_links m join public.students s on s.id=m.student and s.teacher_id=m.teacher
 where not s.is_archived and (
 (mode='teacher' and m.teacher=auth.uid()) or
 (mode='student' and exists(select from public.student_links x where x.student_id=s.id and x.teacher_id=m.teacher and x.user_id=auth.uid())) or
 (mode='parent' and m.family and exists(select from public.student_guardians x where x.student_id=s.id and x.teacher_id=m.teacher and x.guardian_id=auth.uid())))
 order by m.created_at desc
$$;
create function public.share_teaching_link(sid uuid,label text,address text,include_family boolean default false)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.students where id=sid and teacher_id=auth.uid() and not is_archived for update)
 then raise exception 'not allowed'; end if;
 insert into tutor_private.teaching_links(teacher,student,title,url,family)
 values(auth.uid(),sid,btrim(label),btrim(address),include_family)
 on conflict(teacher,student,url) do update set title=excluded.title,family=excluded.family,created_at=now();
end$$;
create function public.revoke_teaching_link(mid uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 delete from tutor_private.teaching_links where id=mid and teacher=auth.uid();
 if not found then raise exception 'not allowed'; end if;
end$$;
revoke all on function public.teaching_materials(text),public.share_teaching_link(uuid,text,text,boolean),public.revoke_teaching_link(uuid) from public,anon;
grant execute on function public.teaching_materials(text),public.share_teaching_link(uuid,text,text,boolean),public.revoke_teaching_link(uuid) to authenticated;
commit;
