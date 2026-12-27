-- Keep the existing RPC authorization, grants, and write paths intact.
-- Student IDs disambiguate siblings. The student portal exposes only a linked
-- classroom's display name, never a teacher profile, contact or private brand draft.
begin;
do $patch$
declare
  inbox text := pg_get_functiondef('public.course_inbox(boolean)'::regprocedure);
  visits text := pg_get_functiondef('public.visit_agreement(text,uuid,uuid,jsonb,text)'::regprocedure);
  portal text := pg_get_functiondef('public.student_portal_data()'::regprocedure);
  from_inbox constant text := 'select q.id,q.audience,q.action,';
  to_inbox constant text := 'select q.id,q.student as student_id,q.audience,q.action,';
  from_visits constant text := $src$jsonb_build_object('id',l.id,'day',l.lesson_date,$src$;
  to_visits constant text := $src$jsonb_build_object('id',l.id,'student_id',l.student_id,'day',l.lesson_date,$src$;
  from_portal constant text := $src$'teacher_id',s.teacher_id,'subject',s.subject))$src$;
  to_portal constant text := $src$'teacher_id',s.teacher_id,'subject',s.subject,
   'workspace_name',(select nullif(btrim(w.name),'')
      from public.workspaces w
      where sl.user_id=auth.uid() and sl.student_id=s.id and sl.teacher_id=s.teacher_id
        and w.id=s.workspace_id and w.owner_id=sl.teacher_id and w.kind='individual'
        and not s.is_archived and btrim(w.name)<>'我的家教空間'
        and w.name!~* '[@＠]|https?://|www[.]|[[:cntrl:]]'
        and length(regexp_replace(w.name,'[^0-9０-９]','','g'))<8)))$src$;
begin
  if strpos(inbox,to_inbox)=0 then
    if cardinality(string_to_array(inbox,from_inbox))<>2 then
      raise exception 'Unexpected course_inbox definition';
    end if;
    execute replace(inbox,from_inbox,to_inbox);
  end if;
  if strpos(visits,to_visits)=0 then
    if cardinality(string_to_array(visits,from_visits))<>2 then
      raise exception 'Unexpected visit_agreement definition';
    end if;
    execute replace(visits,from_visits,to_visits);
  end if;
  if strpos(replace(portal,chr(13),''),replace(to_portal,chr(13),''))=0 then
    if cardinality(string_to_array(portal,from_portal))<>2 or strpos(portal,'''workspace_name''')<>0 then
      raise exception 'Unexpected student_portal_data definition';
    end if;
    execute replace(portal,from_portal,to_portal);
  end if;
end;
$patch$;
commit;
