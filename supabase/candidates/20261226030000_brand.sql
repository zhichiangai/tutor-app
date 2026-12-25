begin;

-- Each Team brand belongs to its durable governance row. A departing member's
-- consent disappears with their roster row, including when rejoining later.
alter table tutor_private.teacher_pages add column appearance jsonb not null default '{}';
alter table public.v5_team_governance add column studio jsonb;
create unique index v5_studio_slug on public.v5_team_governance ((studio->>'slug')) where studio is not null;
alter table public.v5_team_roster add column introduction jsonb;

-- Whitelist every field crossing the public boundary. No account information.
create function tutor_private.brand_fields(d jsonb, scope text) returns jsonb
language plpgsql immutable set search_path='' as $$
declare
 result jsonb:='{}'; k text; val text; lim int;
begin
 if jsonb_typeof(d) is distinct from 'object' or scope not in ('teacher','studio','member') then raise exception 'invalid profile'; end if;
 for k,lim in select * from (values ('title',48),('subjects',120),('bio',800),('headline',64),
  ('photo',500),('area',64),('method',60),('duration',48),('trial',100),('fees',100),('contact',120)) specs loop
  if scope='member' and k in ('fees','contact','trial','method','duration','area') then continue; end if;
  val:=btrim(coalesce(d->>k,''));
  if length(val)>lim or (k in ('title','subjects','bio') and val!~'[^[:space:]]') then raise exception 'invalid field: %',k; end if;
  if k='photo' and val<>'' and val!~'^https://(i\.imgur\.com|lh3\.googleusercontent\.com|images\.unsplash\.com|images\.pexels\.com|res\.cloudinary\.com)/[A-Za-z0-9_./~?&=%+,!:@-]+$' then
   raise exception 'invalid image';
  end if;
  result:=result||jsonb_build_object(k,val);
 end loop;
 if scope='member' then return result; end if;
 if coalesce(d->>'slug','')!~'^[a-z][a-z0-9-]{2,39}$' then raise exception 'invalid slug'; end if;
 if coalesce(d->>'layout','classic') not in ('classic','cover') or
    coalesce(d->>'tone','brick') not in ('brick','indigo','pine','plum') then raise exception 'invalid style'; end if;
 if scope='studio' and d->'published'='true'::jsonb and result->>'contact'!~'[^[:space:]]' then raise exception 'studio contact required'; end if;
 return result||jsonb_build_object('slug',d->>'slug','layout',coalesce(d->>'layout','classic'),
  'tone',coalesce(d->>'tone',case when scope='studio' then 'indigo' else 'brick' end),
  'published',coalesce(d->'published'='true'::jsonb,false));
end;$$;
revoke all on function tutor_private.brand_fields(jsonb,text) from public,anon,authenticated;

create or replace function public.save_teacher_page(draft jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); prev tutor_private.teacher_pages%rowtype; d jsonb;
begin
 if not exists(select from public.profiles where id=u and roles_configured and 'teacher'=any(enabled_roles))
 or not exists(select from public.workspaces where owner_id=u) then raise exception 'teacher required';end if;
 perform pg_advisory_xact_lock(hashtext('teacher_page'),hashtext(u::text));
 select * into prev from tutor_private.teacher_pages where owner_id=u for update;
 if prev.updated_at is distinct from (draft->>'updated_at')::timestamptz then raise exception 'stale';end if;
 if prev.slug is not null and prev.slug is distinct from draft->>'slug' then raise exception 'fixed slug';end if;
 d:=tutor_private.brand_fields(coalesce(prev.appearance,'{}')||draft,'teacher');
 insert into tutor_private.teacher_pages(owner_id,slug,title,subjects,bio,fees,contact,published,listed,appearance)
 values(u,d->>'slug',d->>'title',d->>'subjects',d->>'bio',d->>'fees',d->>'contact',(d->>'published')::boolean,false,
  d-array['slug','title','subjects','bio','fees','contact','published'])
 on conflict(owner_id) do update set title=excluded.title,subjects=excluded.subjects,bio=excluded.bio,fees=excluded.fees,
 contact=excluded.contact,published=excluded.published,listed=false,appearance=excluded.appearance,updated_at=clock_timestamp();
 return public.my_teacher_page();
end;$$;

-- Both anonymous endpoints require the exact shared slug. No directory query.
create function public.open_brand(handle text, studio_page boolean) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when studio_page then (
  select (g.studio-'version')||jsonb_build_object('members',coalesce((
   select jsonb_agg(r.introduction->'card' order by r.joined_at,r.user_id)
   from public.v5_team_roster r join public.profiles p on p.id=r.user_id
   where r.workspace_id=g.workspace_id and r.introduction->>'state'='approved'
   and p.roles_configured and 'teacher'=any(p.enabled_roles)
  ),'[]'::jsonb))
  from public.v5_team_governance g join public.v5_workspace_entitlements e using(workspace_id)
  where e.plan_code='team' and g.studio->>'slug'=handle and g.studio->'published'='true'::jsonb
 ) else (
  select to_jsonb(t)||b.appearance from public.find_teacher_pages('',handle) t
  join tutor_private.teacher_pages b on b.slug=t.slug where t.slug=handle
 ) end where handle~'^[a-z][a-z0-9-]{2,39}$';
$$;

-- An instructor can only submit/withdraw their own Team-only card. Managers
-- can approve or return that exact revision, never edit it on their behalf.
create function public.studio_brand(space uuid, op text default 'read', draft jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); manager boolean; page jsonb; mine jsonb; card jsonb; roster jsonb; available boolean;
begin
 if actor is null or op is null then raise exception 'denied'; end if;
 select g.manager_user_id=actor,g.studio,e.plan_code='team' into manager,page,available
 from public.v5_team_governance g join public.v5_workspace_entitlements e using(workspace_id)
 where g.workspace_id=space and exists(select from public.v5_team_roster r where r.workspace_id=space and r.user_id=actor)
 for update of g;
 if not found or (not available and op not in ('withdraw','read')) then raise exception 'team required'; end if;
 select r.introduction into mine from public.v5_team_roster r where r.workspace_id=space and r.user_id=actor for update;
 if not found then raise exception 'membership required'; end if;
 if op='save' and manager then
  if page->>'version' is distinct from draft->>'version' then raise exception 'stale'; end if;
  if page is not null and page->>'slug' is distinct from draft->>'slug' then raise exception 'fixed slug'; end if;
  page:=tutor_private.brand_fields(draft,'studio')||jsonb_build_object('version',gen_random_uuid());
  update public.v5_team_governance set studio=page where workspace_id=space;
 elsif op in ('submit','withdraw') then
  if mine->>'version' is distinct from draft->>'version' then raise exception 'stale'; end if;
  if op='withdraw' then
   mine:=null;
  else
   if page is null or page->>'version' is distinct from draft->>'studio_version' or draft->'consent' is distinct from 'true'::jsonb
    or not exists(select from public.profiles where id=actor and roles_configured and 'teacher'=any(enabled_roles))
   then raise exception 'consent required'; end if;
   card:=tutor_private.brand_fields(draft,'member');
   mine:=jsonb_build_object('version',gen_random_uuid(),'state','pending','card',card,'consented_at',now());
  end if;
  update public.v5_team_roster set introduction=mine where workspace_id=space and user_id=actor;
 elsif op in ('approve','return') and manager then
  update public.v5_team_roster set introduction=introduction||jsonb_build_object(
   'version',gen_random_uuid(),'state',case when op='approve' then 'approved' else 'returned' end,'reviewed_at',now())
  where workspace_id=space and user_id=(draft->>'member')::uuid
   and introduction->>'version'=draft->>'version'
   and (introduction->>'state'='pending' or (op='return' and introduction->>'state'='approved'));
  if not found then raise exception 'stale'; end if;
  select introduction into mine from public.v5_team_roster where workspace_id=space and user_id=actor;
 elsif op<>'read' then raise exception 'denied'; end if;
 if manager then
  select jsonb_agg(r.introduction||jsonb_build_object('member',r.user_id) order by r.joined_at,r.user_id)
  into roster from public.v5_team_roster r where r.workspace_id=space and r.introduction is not null;
 end if;
 return jsonb_build_object('manager',manager,'available',available,'page',case when manager then page else null end,
  'name',page->>'title','studio_version',page->>'version','public_slug',case when available and page->'published'='true'::jsonb then page->>'slug' end,
  'mine',mine,'roster',coalesce(roster,'[]'::jsonb));
end;$$;
revoke all on function public.open_brand(text,boolean),public.studio_brand(uuid,text,jsonb),public.save_teacher_page(jsonb) from public,anon,authenticated;
grant execute on function public.open_brand(text,boolean) to anon,authenticated;
grant execute on function public.studio_brand(uuid,text,jsonb),public.save_teacher_page(jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
