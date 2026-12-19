-- Operator-only opt-in after verification. Do not replace an existing job.
begin;
do $$
declare job bigint;
begin
 if exists(select from cron.job where jobname='tutor-renewal-qa') then
  raise exception 'Existing job must be reviewed';
 end if;
 job:=cron.schedule('tutor-renewal-qa','7,37 * * * *','select tutor_private.renew_qa_tick()');
 if not exists(select from cron.job where jobid=job and active and schedule='7,37 * * * *'
    and command='select tutor_private.renew_qa_tick()') then raise exception 'Schedule check failed';end if;
end;$$;
commit;
-- To retire only this job after verifying name and command:
-- select cron.unschedule('tutor-renewal-qa');
