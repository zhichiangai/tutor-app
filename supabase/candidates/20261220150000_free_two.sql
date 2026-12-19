-- Preserve existing rows, function signatures, permissions and bonus seats.
do $quota$
declare
  fn regprocedure;
  ddl text;
  old_clause constant text := 'when ''free'' then 3 when ''pro'' then 20';
  new_clause constant text := 'when ''free'' then 2 when ''pro'' then 20';
begin
  foreach fn in array array[
    'tutor_private.v5_enforce_cumulative_student_quota()'::regprocedure,
    'public.v5_my_plan()'::regprocedure,
    'tutor_private.v5_admin_snapshot_private()'::regprocedure
  ] loop
    ddl := pg_get_functiondef(fn);
    if cardinality(string_to_array(ddl,old_clause)) <> 2 then
      raise exception 'Unexpected quota definition in %',fn;
    end if;
    execute replace(ddl,old_clause,new_clause);
  end loop;
end;
$quota$;
