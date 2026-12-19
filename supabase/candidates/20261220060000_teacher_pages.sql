begin;
create table tutor_private.teacher_pages(
 owner_id uuid primary key references auth.users on delete cascade,
 slug text unique not null check(slug ~ '^[a-z][a-z0-9-]{2,39}$'),
 title text not null check(length(btrim(title)) between 1 and 48),
 subjects text not null check(length(btrim(subjects)) between 1 and 120),
 bio text not null check(length(btrim(bio)) between 1 and 800),
 fees text not null check(length(fees)<=100),
 contact text not null check(length(contact)<=120),
 published boolean not null default false,
 listed boolean not null default false check(not listed or published),
 updated_at timestamptz not null default now()
);
alter table tutor_private.teacher_pages enable row level security;
revoke all on tutor_private.teacher_pages from public,anon,authenticated;
create function public.my_teacher_page() returns jsonb language sql stable security definer set search_path='' as $$
 select to_jsonb(t)-'owner_id' from tutor_private.teacher_pages t where owner_id=auth.uid();
$$;
create function public.save_teacher_page(draft jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); old tutor_private.teacher_pages%rowtype;
begin
 if not exists(select from public.profiles where id=u and roles_configured and 'teacher'=any(enabled_roles))
 or not exists(select from public.workspaces where owner_id=u) then raise exception 'teacher required';end if;
 perform pg_advisory_xact_lock(hashtext('teacher_page'),hashtext(u::text));
 select * into old from tutor_private.teacher_pages where owner_id=u for update;
 if old.updated_at is distinct from (draft->>'updated_at')::timestamptz then raise exception 'stale';end if;
 if old.slug is not null and old.slug is distinct from draft->>'slug' then raise exception 'fixed slug';end if;
 insert into tutor_private.teacher_pages(owner_id,slug,title,subjects,bio,fees,contact,published,listed)
 values(u,draft->>'slug',btrim(draft->>'title'),btrim(draft->>'subjects'),btrim(draft->>'bio'),
 btrim(draft->>'fees'),btrim(draft->>'contact'),draft->'published'='true'::jsonb,draft->'listed'='true'::jsonb)
 on conflict(owner_id) do update set title=excluded.title,subjects=excluded.subjects,bio=excluded.bio,
 fees=excluded.fees,contact=excluded.contact,published=excluded.published,listed=excluded.listed,updated_at=clock_timestamp();
 return public.my_teacher_page();
end;$$;
create function public.find_teacher_pages(keyword text default '',handle text default null)
returns table(slug text,title text,subjects text,bio text,fees text,contact text)
language sql stable security definer set search_path='' as $$
 select t.slug,t.title,t.subjects,t.bio,t.fees,t.contact from tutor_private.teacher_pages t
 join public.profiles p on p.id=t.owner_id
 where t.published and p.roles_configured and 'teacher'=any(p.enabled_roles)
 and ((handle is not null and t.slug=handle) or (handle is null and t.listed and length(keyword)<=80
 and strpos(lower(t.title||' '||t.subjects||' '||t.bio),lower(btrim(keyword)))>0))
 order by t.updated_at desc,t.slug limit 30;
$$;
revoke all on function public.my_teacher_page(),public.save_teacher_page(jsonb),public.find_teacher_pages(text,text) from public,anon,authenticated;
grant execute on function public.my_teacher_page(),public.save_teacher_page(jsonb) to authenticated;
grant execute on function public.find_teacher_pages(text,text) to anon,authenticated;
commit;
