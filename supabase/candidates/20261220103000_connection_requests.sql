begin;
create table tutor_private.page_requests(
 id uuid primary key default gen_random_uuid(),
 teacher uuid not null references tutor_private.teacher_pages(owner_id) on delete cascade,
 requester uuid not null references auth.users on delete cascade,
 purpose text not null check(purpose in ('student','parent')),
 address text, created timestamptz not null default now(),
 unique(teacher,requester,purpose),check(teacher<>requester)
);
alter table tutor_private.page_requests enable row level security;
revoke all on tutor_private.page_requests from public,anon,authenticated,service_role;
create index on tutor_private.page_requests(requester,created);
create index on tutor_private.page_requests(created);
create function tutor_private.retire_requests() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update tutor_private.page_requests set address=null where teacher=new.owner_id and address is not null;
 return new;
end;$$;
revoke all on function tutor_private.retire_requests() from public,anon,authenticated;
create trigger retire_requests after update of published on tutor_private.teacher_pages
 for each row when(old.published and not new.published) execute function tutor_private.retire_requests();

create view tutor_private.valid_page_requests as
 select r.* from tutor_private.page_requests r
 join auth.users u on u.id=r.requester and lower(u.email)=r.address and u.email_confirmed_at is not null and u.deleted_at is null
 join public.profiles p on p.id=r.requester and r.purpose=any(p.enabled_roles)
 where r.created>now()-interval '7 days';
revoke all on tutor_private.valid_page_requests from public,anon,authenticated,service_role;

create function public.request_teacher(handle text,purpose text)
returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); owner uuid; mail text; result uuid;
begin
 perform pg_advisory_xact_lock(hashtext('page_request'),hashtext(u::text));
 delete from tutor_private.page_requests where created<=now()-interval '7 days';
 select lower(a.email) into strict mail from auth.users a join public.profiles p on p.id=a.id
 where a.id=u and a.email_confirmed_at is not null and a.deleted_at is null and a.email is not null
 and p.roles_configured and purpose=any(p.enabled_roles) and purpose in ('student','parent');
 select t.owner_id into strict owner from tutor_private.teacher_pages t join public.profiles p on p.id=t.owner_id
 where t.slug=handle and t.published and t.owner_id<>u and p.roles_configured and 'teacher'=any(p.enabled_roles)
 for share of t;
 select r.id into result from tutor_private.valid_page_requests r where r.requester=u and r.teacher=owner and r.purpose=request_teacher.purpose;
 if found then return result;end if;
 if exists(select from tutor_private.page_requests r where r.requester=u and r.teacher=owner and r.purpose=request_teacher.purpose and r.created>now()-interval '1 day')
 or (select count(*) from tutor_private.page_requests r where r.requester=u and r.created>now()-interval '1 day')>=5
 then raise exception 'daily limit';end if;
 delete from tutor_private.page_requests r where r.requester=u and r.teacher=owner and r.purpose=request_teacher.purpose;
 insert into tutor_private.page_requests(teacher,requester,purpose,address) values(owner,u,purpose,mail) returning id into result;
 return result;
end;$$;

create function public.page_inbox(teaching boolean)
returns table(request_id uuid,slug text,title text,purpose text,address text,expires timestamptz)
language sql stable security definer set search_path='' as $$
 select r.id,t.slug,t.title,r.purpose,case when teaching then r.address end,r.created+interval '7 days'
 from tutor_private.valid_page_requests r join tutor_private.teacher_pages t on t.owner_id=r.teacher
 join public.profiles p on p.id=t.owner_id
 where (teaching and r.teacher=auth.uid() and 'teacher'=any(p.enabled_roles))
 or (not teaching and r.requester=auth.uid() and t.published and 'teacher'=any(p.enabled_roles))
 order by r.created desc
$$;
create function public.review_page_request(rid uuid,student uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare r tutor_private.page_requests%rowtype; result uuid;
begin
 select * into strict r from tutor_private.page_requests where id=rid and auth.uid() in (teacher,requester) and address is not null for update;
 if student is not null then
  if r.teacher<>auth.uid() or not exists(select from tutor_private.valid_page_requests where id=rid)
   or not exists(select from public.profiles where id=auth.uid() and 'teacher'=any(enabled_roles))
   then raise exception 'unavailable';end if;
  perform from public.students where id=student and teacher_id=r.teacher and not is_archived for update;
  if not found then raise exception 'unavailable';end if;
  if r.purpose='student' then
   if exists(select from public.student_links where student_id=student) then raise exception 'already linked';end if;
   insert into public.student_invites(teacher_id,student_id,email) values(r.teacher,student,r.address) returning id into result;
  else
   insert into public.guardian_invites(teacher_id,student_id,email) values(r.teacher,student,r.address) returning id into result;
  end if;
 end if;
 update tutor_private.page_requests set address=null where id=rid;
 return result;
end;$$;
revoke all on function public.request_teacher(text,text),public.page_inbox(boolean),public.review_page_request(uuid,uuid) from public,anon;
grant execute on function public.request_teacher(text,text),public.page_inbox(boolean),public.review_page_request(uuid,uuid) to authenticated;
commit;
