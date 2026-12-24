import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import backup from '../api/backup-drive.js';
test('月還原回報必須簽章正確且未逾時',async()=>{
 const ref='vctisuglfoxyuwlvyjee';
 const env={VERCEL_ENV:'production',V5_ADMIN_PRODUCTION_ENABLED:'true',V4_PRODUCTION_SUPABASE_PROJECT_REF:ref,V4_PRODUCTION_SUPABASE_URL:'https://'+ref+'.supabase.co',V4_PRODUCTION_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',V5_ADMIN_SERVICE_ROLE_KEY:'test',V5_ADMIN_OPERATOR_UIDS:'12345678-0000-4000-a000-123456789abc',CRON_SECRET:'x'.repeat(64)};
 const req={method:'POST',headers:{host:'tutor.rapid4grad.com'},body:{taken:new Date().toISOString(),seal:'a'.repeat(64),total:107,stamp:Date.now()}};
 const res={setHeader(){},end(){}};
 let calls=0;
 const run=async()=>{await backup._test.handler(req,res,env,async url=>{assert.ok(url.endsWith('/confirm_monthly_restore'));calls++;return Response.json(true)});return res.statusCode};
 assert.equal(await run(),403);
 req.headers['x-restore-proof']=createHmac('sha256',env.CRON_SECRET).update(['restore-v1',...Object.values(req.body)].join('|')).digest('hex');
 assert.equal(await run(),200);
 req.body.total++;assert.equal(await run(),403);
 req.body.stamp-=400000;assert.equal(await run(),400);assert.equal(calls,1);
});
