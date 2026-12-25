begin;
create or replace function public.in_person_counts() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
 'pages',(select count(*) from tutor_private.teacher_pages t join public.profiles p on p.id=t.owner_id
   where t.published and p.roles_configured and 'teacher'=any(p.enabled_roles)),
 'studios',(select count(*) from public.v5_team_governance g join public.v5_workspace_entitlements e using(workspace_id)
   where e.plan_code='team' and g.studio->>'published'='true'),
 'firstLessons',(select count(distinct owner_id) from public.lesson_records where type='lesson'),
 'activeTeams',(select count(distinct team_id) from public.v5_team_lessons where status='completed'),
 'mailEnabled',(select count(*) from tutor_private.renew_qa q join auth.users u on u.id=q.uid and q.address=u.email
   where q.events_since<=now() and q.expires>now() and u.email_confirmed_at is not null and u.deleted_at is null),
 'mailPending',(select count(*) from tutor_private.event_candidates c left join tutor_private.event_delivery d using(uid,kind,ref) where d.uid is null or d.state in ('retry','sending')),
 'mailSilent',exists(select from tutor_private.event_candidates c left join tutor_private.event_delivery d using(uid,kind,ref)
    join tutor_private.visit_terms v on c.ref='visit:'||v.lesson::text||':'||extract(epoch from v.changed_at)::text
    where d.uid is null and v.changed_at<now()-interval '15 minutes'),
 'mailSent',(select count(*) from tutor_private.event_delivery where state='sent' and tried>now()-interval '24 hours'),
 'trials',(select count(*) from tutor_private.trial_notes),
 'converted',(select count(*) from tutor_private.trial_notes where phase='已轉正式'),
 'enrolled',(select count(*) from tutor_private.trial_notes where converted_student is not null),
 'fees',(select count(*) from public.lesson_records where type='planned' and visit_fee>0),
 'waiting',(select count(*) from tutor_private.visit_terms v join public.lesson_records l on v.lesson=l.id and v.student=l.student_id and v.teacher=l.owner_id
 where l.type='planned' and l.lesson_date>=(now() at time zone 'Asia/Taipei')::date and v.decision='待確認'
 and v.stamp=jsonb_build_array(l.lesson_date,l.start_time,l.end_time,l.subject)),
 'locked',not has_function_privilege('authenticated','public.request_teacher(text,text)','execute') and not exists(select from public.find_teacher_pages('',null)));
$$;

-- Use the existing opted-in Google test channel. Never put place, amount or names in mail.
revoke all on function public.in_person_counts() from public,anon,authenticated;
grant execute on function public.in_person_counts() to service_role;
commit;
