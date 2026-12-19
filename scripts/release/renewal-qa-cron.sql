-- Operator-only opt-in after verification. Do not replace an existing job.
begin;
do $$
declare v_renewal_job_id bigint;
begin
 if exists(select from cron.job where jobname='tutor-renewal-qa') then
  raise exception 'Existing job must be reviewed';
 end if;
 v_renewal_job_id:=cron.schedule('tutor-renewal-qa','7,37 * * * *','select tutor_private.renew_qa_tick()');
 if not exists(select from cron.job j where j.jobid=v_renewal_job_id and active and schedule='7,37 * * * *'
    and command='select tutor_private.renew_qa_tick()') then raise exception 'Schedule check failed';end if;
end;$$;
commit;
-- To retire only this job after verifying name and command:
-- select cron.unschedule('tutor-renewal-qa');
