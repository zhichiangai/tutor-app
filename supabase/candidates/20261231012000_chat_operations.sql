begin;
-- Reuse the existing verified, time-limited test audience and the mail worker's
-- unique (uid,kind,ref) claim. Do not include content or addresses in refs.
create or replace view tutor_private.event_candidates as
with audience as (
 select q.uid,a.email,r.id,r.created,r.booked,tutor_private.trial_phase(r) as stage,r.maker,r.first_reply,
        tutor_private.trial_contact_view(r,q.uid)->>'state' as status,
        q.events_since,pref.reminders,pr.seen
 from tutor_private.renew_qa q
 join auth.users a on a.id=q.uid and a.email=q.address and a.email_confirmed_at is not null and a.deleted_at is null
 join tutor_private.trial_pref pref on pref.actor=q.uid and pref.mail
 join tutor_private.trial_room r on q.uid in (r.teacher,r.family,r.staff)
 left join tutor_private.trial_party pr on pr.room=r.id and pr.actor=q.uid
 where q.events_since<=now() and q.expires>now() and r.family is not null and r.teacher is not null
 and not tutor_private.trial_blocked(r.teacher,r.family)
 and (r.workspace is null or (tutor_private.trial_member(r.workspace,r.teacher,true)
      and (q.uid is distinct from r.staff or tutor_private.trial_member(r.workspace,q.uid,false))))
), digest as (
 select distinct m.uid,m.email,'change'::text as kind,
    'trial-digest:'||to_char(now() at time zone 'Asia/Taipei','YYYY-MM-DD') as ref
 from audience m
 where m.stage not in ('expired','cancel','closed','decline','absent','joined')
 and exists(select from tutor_private.trial_post p where p.room=m.id and p.author<>m.uid
   and (p.kind='message' or (m.status=case p.kind when 'contact_request' then 'pending'
      when 'contact_share' then 'shared' when 'contact_decline' then 'declined' end
      and p.id=(select z.id from tutor_private.trial_post z where z.room=m.id
       and z.kind like 'contact_%' order by z.sent desc,z.id desc limit 1)))
   and p.sent>=greatest(m.events_since,now()-interval '24 hours')
   and p.sent>coalesce(m.seen,'-infinity'::timestamptz)
   and p.sent<=now()-interval '30 minutes'
   and not exists(select from tutor_private.event_delivery d where d.uid=m.uid and d.kind='change'
    and (d.ref like 'trial-digest:%' or d.ref like 'trial-msg:%') and d.state='sent' and d.tried>=p.sent))
)
select * from tutor_private.event_candidates_pretrial
union all select * from digest
union all
select m.uid,m.email,ev.kind,ev.ref from audience m
cross join lateral (
 select 'change'::text kind,'trial:'||p.id::text ref from tutor_private.trial_post p
 where p.room=m.id and p.author<>m.uid and p.sent>=greatest(m.events_since,now()-interval '24 hours')
 and p.id=(select z.id from tutor_private.trial_post z where z.room=m.id
   and z.kind not in ('message','create','exchange','revoke','contact_request','contact_cancel','contact_decline','contact_share','contact_revoke')
   order by z.sent desc,z.id desc limit 1)
 union all
 select 'change','trial-wait:'||m.id::text where m.created between now()-interval '25 hours' and now()-interval '24 hours'
 and m.first_reply is null and m.uid<>m.maker and m.stage='ask' and m.created>=m.events_since
 and not exists(select from tutor_private.trial_post z where z.room=m.id and z.kind='message')
 union all
 select 'day','trial-day:'||m.id::text||':'||m.booked::text where m.reminders and m.booked between now()+interval '23 hours' and now()+interval '24 hours'
 union all
 select 'change','trial-soon:'||m.id::text||':'||m.booked::text where m.reminders and m.booked between now()+interval '1 hour' and now()+interval '2 hours'
) ev;
revoke all on tutor_private.event_candidates from public,anon,authenticated;

-- Admin only. Cohort: new introductions with at least one text in the last
-- 30 days. A second teacher on the same side is not a family response.
alter function public.in_person_counts() rename to in_person_counts_before_chat;
revoke all on function public.in_person_counts_before_chat() from public,anon,authenticated,service_role;
create function public.in_person_counts() returns jsonb language sql stable security definer set search_path='' as $$
 with cohort as (
   select r.id,r.converted is not null as enrolled, start_msg.sent as started,
    exists(select from tutor_private.trial_post p where p.room=r.id and p.kind='message'
      and p.sent>start_msg.sent and p.sent<=start_msg.sent+interval '24 hours'
      and (p.author in (r.family,coalesce(r.learner,r.family))) is distinct from
          (start_msg.author in (r.family,coalesce(r.learner,r.family)))) as replied,
    exists(select from tutor_private.trial_post p where p.room=r.id and p.kind='confirm') as booked
   from tutor_private.trial_room r cross join lateral (
     select p.sent,p.author from tutor_private.trial_post p where p.room=r.id and p.kind='message'
     order by p.sent,p.id limit 1) start_msg
   where r.created>=now()-interval '30 days' and r.family is not null and r.teacher is not null
 )
 select public.in_person_counts_before_chat()||jsonb_build_object('chatOps',jsonb_build_object(
  'rooms',count(*),'mature',count(*) filter(where started<=now()-interval '24 hours'),
  'answered',count(*) filter(where started<=now()-interval '24 hours' and replied),
  'booked',count(*) filter(where booked),'enrolled',count(*) filter(where booked and enrolled),
  'messages',(select count(*) from tutor_private.trial_post where kind='message' and sent>=now()-interval '30 days'),
  'digests',(select count(*) from tutor_private.event_delivery where ref like 'trial-digest:%' and state='sent' and tried>=now()-interval '30 days'),
  'dbBytes',pg_database_size(current_database()),
  'chatBytes',(select sum(pg_total_relation_size(x)) from unnest(array['tutor_private.trial_post'::regclass,
   'tutor_private.trial_party'::regclass,'tutor_private.trial_room'::regclass,'tutor_private.trial_pref'::regclass,
   'tutor_private.trial_safety'::regclass]) x)
 )) from cohort
$$;
revoke all on function public.in_person_counts() from public,anon,authenticated;
grant execute on function public.in_person_counts() to service_role;
notify pgrst,'reload schema';
commit;
