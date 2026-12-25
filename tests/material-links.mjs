import test from 'node:test';
import assert from 'node:assert/strict';
import {safeMaterial} from '../v2/materials.js';
test('教材只接受直接檔案、資料夾與影片',()=>{
 for(const path of ['youtu.be/redirect?q=bad','www.youtube.com/redirect?q=bad','drive.google.com/file/d/id/../../redirect','docs.google.com/file/d/test','drive.google.com.evil.example/file/d/test','x@drive.google.com/file/d/test'])assert.equal(safeMaterial('https://'+path),null);
 for(const path of ['docs.google.com/document/d/abc/edit?usp=sharing','drive.google.com/drive/folders/abc?resourcekey=x','drive.google.com/file/d/abc/view'])assert.equal(safeMaterial('https://'+path).url,'https://'+path);
 for(const path of ['youtu.be/abc12345678?si=tracking','www.youtube.com/shorts/abc12345678','www.youtube.com/watch?v=abc12345678'])assert.equal(safeMaterial('https://'+path).url,'https://www.youtube.com/watch?v=abc12345678');
});
test('雲端硬碟連結移除帳號選擇資訊並保留資源金鑰',()=>{
 for(const [path,expected] of [
  ['drive.google.com/drive/u/2/folders/abc?authuser=2&resourcekey=123','drive.google.com/drive/folders/abc?resourcekey=123'],
  ['docs.google.com/document/u/1/d/abc/edit#heading=h','docs.google.com/document/d/abc/edit#heading=h']
 ])assert.equal(safeMaterial('https://'+path).url,'https://'+expected);
 for(const path of ['drive/my-drive','drive/u/0/my-drive','drive/u/2/folders/abc/redirect'])assert.equal(safeMaterial('https://drive.google.com/'+path),null);
});
import files from '../api/lesson-files.js';
import {randomUUID} from 'node:crypto';
test('教師與未連結帳號不能預留教材附件，學生不可代為授權家長',async()=>{
 const host='qa.vercel.app',ref='a'.repeat(20),sid=randomUUID();
 const env={VERCEL_ENV:'preview',VERCEL_URL:host,V5_ADMIN_PREVIEW_ENABLED:'true',V4_PREVIEW_SUPABASE_PROJECT_REF:ref,V4_PREVIEW_SUPABASE_URL:'https://'+ref+'.supabase.co',V4_PREVIEW_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',V5_ADMIN_SERVICE_ROLE_KEY:'test',V5_ADMIN_OPERATOR_UIDS:randomUUID()};
 for(const family of [true,false]){
  const req={method:'POST',headers:{host,origin:'https://'+host,authorization:'Bearer fixture','content-type':'application/json'},body:{op:'reserve',sid,label:'test.pdf',bytes:100,mime:'application/pdf',family}};
  const res={setHeader(){},end(){}};
  await files._test.handle(req,res,env,async(url,init)=>{
   if(url.endsWith('/auth/v1/user'))return Response.json({id:randomUUID()});
   assert.match(url,/lesson_upload_targets[?]/);
   assert.equal(init.headers.authorization,req.headers.authorization);
   assert.deepEqual(JSON.parse(init.body),{mode:'student'});
   return Response.json([{id:randomUUID()}]);
  });
  assert.equal(res.statusCode,403);
 }
});
