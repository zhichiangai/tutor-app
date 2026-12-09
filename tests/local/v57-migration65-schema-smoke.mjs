// Metadata-only smoke test after applying Migration 65 to disposable local CI.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

assert.equal(process.env.CI,'true');
assert.equal(process.env.V4_E2E_LOCAL,'1');
assert.match((await import('node:fs')).readFileSync('supabase/config.toml','utf8'),
 /^project_id = "tutor_v4_isolated"$/m);
assert.equal((await import('node:fs')).existsSync('supabase/.temp/project-ref'),false);
const db=sql=>execFileSync('docker',['exec','supabase_db_tutor_v4_isolated','psql','-X','-A','-t',
 '-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-c',sql],
 {encoding:'utf8',timeout:25000,maxBuffer:1024*1024,stdio:['ignore','pipe','pipe']}).trim();
for(const [label,sql] of [
 ['personal archive column',"select count(*) from information_schema.columns where table_schema='public' and table_name='students' and column_name='is_archived'"],
 ['Team archive column',"select count(*) from information_schema.columns where table_schema='public' and table_name='v5_team_students' and column_name='is_archived'"],
 ['archive RPC',"select to_regprocedure('public.v4_set_student_archived(uuid,boolean)') is not null"],
 ['permanent-delete RPC',"select to_regprocedure('public.v4_delete_student_permanently(uuid)') is not null"],
 ['checkout RPC',"select to_regprocedure('public.v57_start_plan_checkout(text)') is not null"],
 ['signed-callback prepare RPC',"select to_regprocedure('public.v57_prepare_ecpay_callback(text,integer,integer,text,text)') is not null"],
 ['signed-callback finalize RPC',"select to_regprocedure('public.v57_finalize_ecpay_callback(text,text)') is not null"],
 ['anon cannot purge students',"select has_function_privilege('anon','public.v4_delete_student_permanently(uuid)','EXECUTE')"],
 ['anon cannot start checkout',"select has_function_privilege('anon','public.v57_start_plan_checkout(text)','EXECUTE')"],
 ['service role can finalize provider callback',"select has_function_privilege('service_role','public.v57_finalize_ecpay_callback(text,text)','EXECUTE')"]
]){
 const value=db(sql);
 const expected=label.startsWith('anon cannot ')?'f':
  label==='service role can finalize provider callback'?'t':
  label.endsWith(' column')?'1':'t';
 assert.equal(value,expected,'Migration 65 metadata check failed: '+label);
}
console.log(JSON.stringify({status:'PASS',scope:'disposable_local_metadata_only',migration:'20261209160541',business_rows_read:0,business_rows_written:0}));
