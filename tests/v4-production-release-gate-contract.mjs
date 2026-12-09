// Offline release safety contract. NO cloud access, credentials, or mutation.
// Production history is a read-only snapshot, not a set of migrations to replay.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';

const root=new URL('../',import.meta.url);
const text=path=>readFileSync(new URL(path,root),'utf8');
const manifest=JSON.parse(text('docs/qa/V4_PRODUCTION_MIGRATION_BASELINE_20261029.json'));
const preflight=text('supabase/diagnostics/v4_production_release_preflight_readonly.sql');
const versions=x=>x.map(p=>p.slice(0,14));

test('release blocks blindly replaying incompatible historical migrations',()=>{
 const files=readdirSync(new URL('supabase/migrations/',root)).filter(p=>p.endsWith('.sql')).sort();
 const replay=manifest.local_replay_baseline_files;
 const pending=manifest.proposed_forward_files;
 // This file is a frozen V4 release snapshot. New V5 migrations have a
 // separate release gate and must never be silently folded into V4 history.
 const v5Files=files.filter(p=>/^202611[0-9]{8}_v5_/.test(p));
 assert.deepEqual(v5Files.slice(0,9),[
  '20261104131300_v5_1_entitlements_student_seats.sql',
  '20261105171000_v5_1_admin_qa_release.sql',
  '20261105181500_v5_2_team_projects_invitations.sql',
  '20261105192000_v5_2_team_governance_transfer.sql',
  '20261105201500_v5_3_team_data_boundaries.sql',
  '20261106031000_v5_3_team_billing_foundation.sql',
  '20261106034000_v5_3_partial_payment_allocation.sql',
  '20261106043000_v5_4_team_advance_credit.sql',
  '20261106050000_v5_4_team_monthly_reconciliation.sql'
 ],'Historical nine-file V5 release snapshot is immutable');
 assert.deepEqual(v5Files.slice(9,12),[
  '20261109163000_v5_6_team_refund_correction_ledger.sql',
  '20261110032000_v5_6_team_allocated_refund_intake.sql',
  '20261110040000_v5_6_team_direct_refund_approval_reversal.sql'
 ],'V5.6 uses separate eleven/twelve-file source locks, not the frozen V4 release map');
 const futureAdditions=[
  '20261108230000_v57_team_operations_overview.sql',
  '20261209181512_v57_active_student_seats_and_teacher_confirmed_deletion.sql'
 ];
 assert.deepEqual(files.filter(p=>futureAdditions.includes(p)),futureAdditions,
  'Additional V5.7 SQL must be separately reviewed, never replayed as V4');
 const v4Files=files.filter(p=>!v5Files.includes(p)&&!futureAdditions.includes(p));
 assert.deepEqual(v4Files,[...replay,...pending].sort(),
  'Review and update V4 release map if historical migrations change');
 assert.equal(manifest.production_history.length,29,'Production baseline requires fresh read-only recheck');
 assert.equal(replay.length,28,'Recovered local replay is NOT one-to-one with Production');
 assert.equal(pending.length,9,'All V4 forward candidates require independent review');
 assert.ok(pending.every(x=>x.startsWith('20261023')||x.startsWith('20261024')||x.startsWith('20261029')));
 assert.equal(new Set(versions(files)).size,files.length,'No migration timestamp collision');
 const actualFormal=manifest.production_history.map(x=>x.version);
 assert.equal(new Set(actualFormal).size,29);
 const direct=replay.filter(f=>actualFormal.includes(f.slice(0,14))).length;
 const missing=actualFormal.filter(v=>!versions(replay).includes(v));
 assert.equal(direct,11);
 assert.equal(missing.length,18);
 assert.equal(manifest.direct_version_matches,direct);
 assert.deepEqual(manifest.formal_versions_missing_from_replay,missing);
 assert.match(manifest.note,/NO db push\/repair/);
});

test('production preflight reads metadata only and never grants release',()=>{
 const noComments=preflight.split('\n').filter(line=>!/^\s*--/.test(line)).join('\n');
 assert.doesNotMatch(noComments,/\b(insert|update|delete|alter|drop|truncate|grant|revoke|create|copy|call|execute|perform)\b/i,
  'No schema/data modification is permitted in read-only release diagnostics');
 assert.match(noComments,/supabase_migrations\.schema_migrations/);
 assert.match(noComments,/pg_policies/);
 assert.match(noComments,/student_guardians/);
 assert.match(noComments,/NO_GO_RESTORE_AND_APPROVAL_REQUIRED/);
 const sqlVersions=[...noComments.matchAll(/\('([0-9]{14})'\)/g)].map(m=>m[1]);
 assert.deepEqual(sqlVersions,manifest.production_history.map(x=>x.version),
  'Preflight must compare all formal versions, not just a migration count');
});
