begin;
-- PR135 remains the only implementation of booking, conversion, assignment and
-- billing. Keep its function name (its PL/pgSQL uses trial_desk.persona).
alter function public.trial_desk(text,text,jsonb) set schema tutor_private;
revoke all on function tutor_private.trial_desk(text,text,jsonb) from public,anon,authenticated,service_role;

create index trial_author_activity on tutor_private.trial_post(author,sent desc);

-- Only the teacher's party row stores a one-way grant. It names the specific
-- recipient; a guardian taking over a student's thread never inherits it.
-- Pre-existing mutual exchanges use {method,value} and stay separate.
create function tutor_private.trial_contact_view(r tutor_private.trial_room, viewer uuid)
returns jsonb language plpgsql stable set search_path='' as $$
declare
 grant_data jsonb;
 status_name text;
begin
 if r.workspace is not null or r.teacher is null or r.family is null
    or viewer not in (r.teacher,r.family) or r.persona is null or r.code is not null
    or tutor_private.trial_phase(r) in ('cancel','expired','decline','closed','absent','joined')
    or tutor_private.trial_blocked(r.teacher,r.family) then return null; end if;

 select p.contact into grant_data from tutor_private.trial_party p where p.room=r.id and p.actor=r.teacher;
 if (grant_data is not null and grant_data->>'flow' is distinct from 'teacher-share')
    or exists(select from tutor_private.trial_party p where p.room=r.id and p.actor=r.family and p.contact is not null)
    then return null; end if;
 if grant_data is not null and grant_data->>'recipient' is distinct from r.family::text then return null; end if;
 status_name:=coalesce(grant_data->>'state','open');
 if r.persona='student' then
  if status_name in ('pending','shared') and grant_data->>'adult' is distinct from 'yes' then return null; end if;
  if viewer=r.teacher and status_name not in ('pending','shared') then return null; end if;
 end if;
 if status_name='shared' then
  return jsonb_build_object('state','shared','method',grant_data->>'channel',
   'details',jsonb_build_object('method',grant_data->>'channel','value',grant_data->>'address'));
 end if;
 return jsonb_build_object('state',status_name);
end$$;
revoke all on function tutor_private.trial_contact_view(tutor_private.trial_room,uuid) from public,anon,authenticated,service_role;

-- Cursor is the UUID of the final displayed post, scoped to this room. A stale
-- or foreign cursor falls back to a fresh window, never another room's data.
create function tutor_private.trial_chat_window(r tutor_private.trial_room, viewer uuid, after_id uuid)
returns jsonb language plpgsql set search_path='' as $$
declare
 after_time timestamptz; last_time timestamptz; last_id uuid;
 page jsonb; saved jsonb; extra boolean; result jsonb;
begin
 if after_id is not null then
  select p.sent into after_time from tutor_private.trial_post p where p.room=r.id and p.id=after_id;
 end if;
 if after_time is null then
  select jsonb_agg(jsonb_build_object('id',p.id,'mine',p.author=viewer,'text',p.body,'kind',p.kind,'at',p.sent) order by p.sent,p.id),
   (array_agg(p.id order by p.sent desc,p.id desc))[1], max(p.sent) into page,last_id,last_time
  from (select x.* from tutor_private.trial_post x where x.room=r.id order by x.sent desc,x.id desc limit 100) p;
  extra:=false;
 else
  with chunk as (
   select p.* from tutor_private.trial_post p where p.room=r.id and (p.sent,p.id)>(after_time,after_id)
   order by p.sent,p.id limit 101
  ), numbered as (select c.*,row_number() over(order by c.sent,c.id) as position_in_page from chunk c)
  select jsonb_agg(jsonb_build_object('id',p.id,'mine',p.author=viewer,'text',p.body,'kind',p.kind,'at',p.sent)
     order by p.sent,p.id) filter(where position_in_page<=100),
    (array_agg(p.id order by p.sent desc,p.id desc) filter(where position_in_page<=100))[1],
    max(p.sent) filter(where position_in_page<=100),count(*)>100
    into page,last_id,last_time,extra from numbered p;
  last_id:=coalesce(last_id,after_id);
  last_time:=coalesce(last_time,after_time);
 end if;
 if last_time is not null then
  insert into tutor_private.trial_party as party(room,actor,seen) values(r.id,viewer,last_time)
  on conflict(room,actor) do update set seen=excluded.seen where party.seen is null or party.seen<excluded.seen;
 end if;
 result:=tutor_private.trial_info(r,viewer);
 saved:=tutor_private.trial_contact_view(r,viewer);
 if saved is not null then
  result:=(result-'exchange')||jsonb_build_object('contact',saved);
 elsif exists(select from tutor_private.trial_party p where p.room=r.id and p.contact->>'flow'='teacher-share') then
  result:=result-'exchange';
  if viewer=r.teacher and r.workspace is null and result->>'phase'='expired'
     and exists(select from tutor_private.trial_party p where p.room=r.id and p.actor=viewer
       and p.contact->>'flow'='teacher-share' and p.contact->>'state'='shared') then
   result:=result||jsonb_build_object('canRevoke',true);
  end if;
 end if;
 if after_time is null then
  result:=result||jsonb_build_object('historyBefore',case when jsonb_array_length(page)=100 and exists(
    select from tutor_private.trial_post p where p.room=r.id and (p.sent,p.id)<((page#>>'{0,at}')::timestamptz,(page#>>'{0,id}')::uuid)
   ) then page#>>'{0,id}' end);
 end if;
 return result||jsonb_build_object('posts',coalesce(page,'[]'::jsonb),'cursor',last_id,'delta',after_time is not null,'more',extra);
end$$;
revoke all on function tutor_private.trial_chat_window(tutor_private.trial_room,uuid,uuid) from public,anon,authenticated,service_role;

create function public.trial_desk(action text,persona text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); w uuid; rid uuid; r tutor_private.trial_room%rowtype;
 result jsonb; cursor_id uuid; cursor_time timestamptz; previous text; state_name text; data jsonb;
 channel_name text; address_value text; event_text text; v integer;
begin
 if u is null or persona is null or persona not in ('teacher','student','parent')
    or jsonb_typeof(payload) is distinct from 'object' or pg_column_size(payload)>12000 or action is null then
  raise exception 'not allowed';
 end if;
 if action not in ('read','poll','history','contact_request','contact_cancel','contact_decline','contact_share','contact_revoke','exchange','revoke') then
  result:=tutor_private.trial_desk(action,persona,payload);
  if action='list' then
   -- Never include addresses, phone numbers or LINE IDs in the inbox. Do not
   -- present the new teacher-side marker as an old mutual-exchange offer.
   select jsonb_set(result,'{rooms}',coalesce(jsonb_agg(
    case when p.contact is null then j.item
         when j.item->>'blocked'='true' or j.item->>'phase' in ('cancel','expired','decline','closed','absent','joined')
          then j.item-'exchange'
         else (j.item-'exchange')||jsonb_build_object('contact',jsonb_build_object('state',p.contact->>'state')) end
    order by j.ord),'[]'::jsonb)) into result
   from jsonb_array_elements(result->'rooms') with ordinality j(item,ord)
   left join tutor_private.trial_room x on x.id=(j.item->>'id')::uuid
   left join tutor_private.trial_party p on p.room=x.id and p.actor=x.teacher and p.contact->>'flow'='teacher-share'
    and x.workspace is null and p.contact->>'recipient'=x.family::text and u in (x.teacher,x.family);
  elsif action='guardian' then
   -- Issuing a handoff invalidates the earlier student consent immediately.
   update tutor_private.trial_party p set contact=null where p.room=(result->>'id')::uuid;
  elsif action='unblock' then
   -- Blocking already bumps every room version; undoing it must also do so.
   select x.* into r from tutor_private.trial_room x where x.id=(payload->>'id')::uuid;
   update tutor_private.trial_room x set version=x.version+1 where
    (x.teacher=r.teacher and x.family=r.family) or (x.teacher=r.family and x.family=r.teacher);
  end if;
  return result;
 end if;

 if not exists(select from public.profiles p where p.id=u and p.roles_configured and trial_desk.persona=any(p.enabled_roles)) then
  raise exception 'not allowed';
 end if;
 w:=(payload->>'workspace')::uuid; rid:=(payload->>'id')::uuid;
 if w is not null and (persona<>'teacher' or not tutor_private.trial_member(w,u,false)) then raise exception 'not allowed';end if;
 if action not in ('read','poll','history') then
  perform pg_advisory_xact_lock(hashtext('trial-writer'),hashtext(u::text));
 end if;
 if action='poll' then
  cursor_id:=(payload->>'cursor')::uuid;
  v:=(payload->>'version')::integer;
  -- No list scan, seen update or row lock on the common unchanged path.
  if exists(
   select from tutor_private.trial_room x where x.id=rid and x.version=v
    and tutor_private.trial_phase(x)=payload->>'phase'
    and (x.workspace is null or tutor_private.trial_member(x.workspace,x.teacher,true))
    and ((trial_desk.persona='teacher' and x.workspace is not distinct from w and (x.teacher=u or (w is not null and x.staff=u)))
         or (trial_desk.persona<>'teacher' and x.family=u and x.persona=trial_desk.persona))
    and cursor_id=(select p.id from tutor_private.trial_post p where p.room=x.id order by p.sent desc,p.id desc limit 1)
  ) then return '{"unchanged":true}'::jsonb; end if;
 end if;
 select x.* into r from tutor_private.trial_room x where x.id=rid for update;
 if not found or (r.workspace is not null and not tutor_private.trial_member(r.workspace,r.teacher,true)) then
  raise exception 'not available';
 end if;
 if not coalesce((persona='teacher' and r.workspace is not distinct from w and (r.teacher=u or (w is not null and r.staff=u)))
       or (persona<>'teacher' and r.family=u and r.persona=persona),false) then raise exception 'not allowed';end if;
 if action in ('read','poll') then
  return tutor_private.trial_chat_window(r,u,cursor_id);
 end if;
 if action='history' then
  -- Same role and assignment checks as read. No contact, fee, or location
  -- fields and no change to the unread watermark when scrolling backwards.
  cursor_id:=(payload->>'before')::uuid;
  select p.sent into cursor_time from tutor_private.trial_post p where p.room=rid and p.id=cursor_id;
  if not found then raise exception 'not available';end if;
  with page as (
   select x.* from tutor_private.trial_post x where x.room=rid and (x.sent,x.id)<(cursor_time,cursor_id)
   order by x.sent desc,x.id desc limit 101
  ), numbered as (select p.*,row_number() over(order by p.sent desc,p.id desc) as n from page p)
  select jsonb_build_object(
   'posts',coalesce(jsonb_agg(jsonb_build_object('id',p.id,'mine',p.author=u,'text',p.body,'kind',p.kind,'at',p.sent)
     order by p.sent,p.id) filter(where p.n<=100),'[]'::jsonb),
   'historyBefore',case when count(*)>100 then max(p.id::text) filter(where p.n=100) end
  ) into result from numbered p;
  return result;
 end if;
 if (payload->>'version')::integer is distinct from r.version then raise exception 'stale'; end if;
 -- Opening another room (including from a cached legacy client) must not
 -- bypass the teacher's decision. Existing mutual grants remain revocable.
 if action in ('contact_request','exchange') and u=r.family and r.workspace is null
    and not exists(select from tutor_private.trial_party p where p.room=rid and p.contact is not null)
    and exists(select from tutor_private.trial_room x
      join tutor_private.trial_party p on p.room=x.id and p.actor=x.teacher
      where x.family=u and x.teacher=r.teacher and x.workspace is null and x.id<>rid
      and p.contact->>'flow'='teacher-share' and p.contact->>'recipient'=u::text
      and p.contact->>'state' in ('pending','declined','revoked') and x.touched>now()-interval '30 days')
    then raise exception 'slow down';end if;
 if action in ('exchange','revoke') then
  -- A legacy client may use the mutual protocol only outside the new flow.
  if exists(select from tutor_private.trial_party p where p.room=rid and p.contact->>'flow'='teacher-share')
     or (action='revoke' and not exists(select from tutor_private.trial_party p where p.room=rid and p.contact is not null)) then
   raise exception 'not allowed';
  end if;
  if action='exchange' and (select count(*) from tutor_private.trial_post p where p.author=u
    and p.kind='exchange' and p.sent>now()-interval '1 day')>=10 then raise exception 'slow down';end if;
  return tutor_private.trial_desk(action,persona,payload);
 end if;

 previous:=tutor_private.trial_contact_view(r,u)->>'state';
 if previous is null and action='contact_revoke' and u=r.teacher and r.workspace is null and exists(
    select from tutor_private.trial_party p where p.room=rid and p.actor=u
     and p.contact->>'flow'='teacher-share' and p.contact->>'state'='shared') then
  -- Expired contacts are no longer visible but may still be erased by their owner.
  previous:='shared';
 end if;
 if previous is null then raise exception 'not allowed'; end if;
 if action='contact_request' and u=r.family and previous='open' then
  if r.persona='student' and payload->>'adult' is distinct from 'yes' then raise exception 'guardian required';end if;
  if exists(select from tutor_private.trial_post p join tutor_private.trial_room x on x.id=p.room
      where p.author=u and p.kind='contact_request' and x.teacher=r.teacher and p.sent>now()-interval '1 day')
     or (select count(*) from tutor_private.trial_post p where p.author=u and p.kind='contact_request' and p.sent>now()-interval '1 day')>=10
     then raise exception 'slow down';end if;
  state_name:='pending';event_text:='希望申請聯絡方式，仍可繼續站內對話';
 elsif action='contact_cancel' and u=r.family and previous='pending' then
  state_name:='open';event_text:='已取消聯絡申請';
 elsif action='contact_decline' and u=r.teacher and previous='pending' then
  state_name:='declined';event_text:='老師選擇繼續在站內聯絡';
 elsif action='contact_revoke' and u=r.teacher and previous='shared' then
  state_name:='revoked';event_text:='老師已停止顯示聯絡資料';
 elsif action='contact_share' and u=r.teacher and previous<>'shared' and payload->>'consent'='yes' then
  if (select count(*) from tutor_private.trial_post p where p.author=u and p.kind='contact_share'
      and p.sent>now()-interval '1 hour')>=12 then raise exception 'slow down';end if;
  channel_name:=payload->>'method';
  address_value:=btrim(payload->>'text');
  if not coalesce(
    (channel_name='LINE' and address_value~'^[a-zA-Z0-9_.-]{3,32}$')
    or (channel_name='Email' and length(address_value)<=120 and address_value~'^[^@[:space:]<>]+@[^@[:space:]<>]+[.][^@[:space:]<>]+$')
    or (channel_name='手機' and address_value~'^09[0-9]{8}$'),false) then raise exception 'invalid contact';end if;
  state_name:='shared';event_text:='老師分享了聯絡方式，請在對話內查看';
 else raise exception 'not allowed';end if;
 data:=jsonb_strip_nulls(jsonb_build_object('flow','teacher-share','recipient',r.family,'state',state_name,
  'channel',channel_name,'address',address_value,
  'adult',case when r.persona='student' and state_name in ('pending','shared') then 'yes' end));
 insert into tutor_private.trial_party(room,actor,contact) values(rid,r.teacher,data)
  on conflict(room,actor) do update set contact=excluded.contact;
 update tutor_private.trial_room x set version=x.version+1,touched=clock_timestamp() where x.id=rid returning x.version into v;
 insert into tutor_private.trial_post(room,author,body,kind) values(rid,u,event_text,action);
 return jsonb_build_object('id',rid,'version',v);
end$$;
revoke all on function public.trial_desk(text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.trial_desk(text,text,jsonb) to authenticated;
commit;
