begin;
-- Three complete Taipei calendar days. No names, email addresses or payment details.
create function public.ops_three_day_digest() returns jsonb
language sql stable security definer set search_path='' set timezone='Asia/Taipei' as $$
 with spaces as materialized (
   select w.id from public.workspaces w where tutor_private.center_space(w.id)='live'
 ), courses as (
   select l.owner_id teacher from public.lesson_records l join spaces w on w.id=l.workspace_id
   join public.students s on s.id=l.student_id
   where l.lesson_date>=current_date-3 and l.lesson_date<current_date and l.type='lesson'
    and not coalesce(s.is_qa,false)
   union all
   select l.teacher_user_id from public.v5_team_lessons l
   join public.v5_teams t on t.id=l.team_id join spaces w on w.id=t.anchor_workspace_id
   where l.lesson_start>=(current_date-3)::timestamptz and l.lesson_start<current_date::timestamptz
    and l.status='completed'
 ), backup as (
   select table_count,created_at,octet_length(ciphertext)>0 populated
   from tutor_private.ops_backup order by created_at desc limit 1
 )
 select jsonb_build_object(
 'fromDay',current_date-3,'throughDay',current_date-1,
 'joined',(select count(*) from auth.users u where u.created_at>=(current_date-3)::timestamptz
   and u.created_at<current_date::timestamptz and u.deleted_at is null and tutor_private.center_scope(u.id)='live'),
 'completed',(select count(*) from courses),
 'teachers',(select count(distinct teacher) from courses),
 'activePlans',(select count(distinct b.workspace_id) from tutor_private.v57_ecpay_subscriptions b
   join spaces w on w.id=b.workspace_id where b.status='active'),
 'support',(select count(*) from tutor_private.ops_support s where answered_at is null and tutor_private.center_scope(s.actor)='live'),
 'review',(select count(*) from tutor_private.renewal_notices n join tutor_private.v57_ecpay_subscriptions b on b.id=n.subscription
   join spaces w on w.id=b.workspace_id where n.state='review'),
 'backupFresh',coalesce((select populated and created_at between now()-interval '36 hours' and now() from backup),false),
 'savedTables',coalesce((select table_count from backup),0),
 'expectedTables',(select count(*) from information_schema.tables where table_schema in ('public','tutor_private')
   and table_type='BASE TABLE' and table_name not in ('ops_backup','ops_backup_key'))
 );
$$;
revoke all on function public.ops_three_day_digest() from public,anon,authenticated;
grant execute on function public.ops_three_day_digest() to service_role;
commit;
