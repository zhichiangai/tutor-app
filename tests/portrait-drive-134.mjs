import test from 'node:test';
import assert from 'node:assert/strict';
import drive from '../api/backup-drive.js';
const {archivePortrait}=drive._test;
const id='ff111111-2222-4333-b444-555555555555',sha='a2'.repeat(32);
const bytes=Buffer.from(Array.from({length:32768},(_,i)=>i%256));
const cipher=bytes.toString('base64').match(/.{1,76}/g).join('\n');
const snapshot={id,sha,cipher};
const name='portrait-'+id+'-'+sha+'.pgp';
const folder='1BI0K6xk604y2mclqC1QVcjbMgJaWHVg8';
function fake(options={}){
 const privateItem={owners:[{emailAddress:'zhichiang@rapid4grad.com'}],trashed:false,shared:false};
 const saved={uploads:0,reads:0};
 saved.send=async (url,opts)=>{
  const u=new URL(url);
  assert.equal(opts.redirect,'error');
  assert.equal(u.protocol,'https:');
  if(u.hostname==='oauth2.googleapis.com')return Response.json({
   access_token:'fixture',scope:options.scope||'https://www.googleapis.com/auth/drive.file'
  });
  assert.equal(u.hostname,'www.googleapis.com');
  assert.equal(opts.headers.Authorization,'Bearer fixture');
  if(u.pathname.endsWith('/'+folder))return Response.json({...privateItem,id:folder,
   parents:['1Xs0WF3ZDVKz-maWrTqc_QySn1NRn_-Ii'],mimeType:'application/vnd.google-apps.folder',...options.dir});
  if(opts.method==='POST'){
   assert.equal(u.pathname,'/upload/drive/v3/files');
   saved.uploads++;
   if(options.reject)return new Response(null,{status:403});
   const boundary=opts.headers['Content-Type'].split('boundary=')[1];
   const body=opts.body;
   const begin=body.indexOf('\r\n\r\n')+4;
   const end=body.indexOf('\r\n--'+boundary,begin);
   const meta=JSON.parse(body.subarray(begin,end));
   assert.deepEqual(meta,{name,parents:[folder]});
   saved.bytes=body.subarray(body.indexOf('\r\n\r\n',end)+4,body.lastIndexOf('\r\n--'+boundary+'--'));
   return Response.json({id:'fixture-1'});
  }
  if(u.pathname.endsWith('/files')){
   assert.equal(u.searchParams.get('q'),"'"+folder+"' in parents and trashed=false and name='"+name+"'");
   return Response.json({files:saved.uploads?[{id:'fixture-1'}]:[],...options.list});
  }
  assert.equal(u.pathname,'/drive/v3/files/fixture-1');
  if(u.searchParams.get('alt')==='media'){
   saved.reads++;
   const data=Buffer.from(saved.bytes);
   if(options.corrupt)data[0]^=1;
   return new Response(data);
  }
  return Response.json({...privateItem,name,parents:[folder],size:String(saved.bytes.length),...options.meta});
 };
 return saved;
}
test('照片密文支援 PG 換行與 32 KiB，重試讀回同檔且不另存明文資訊',async()=>{
 const f=fake();
 await archivePortrait(snapshot,{},f.send);
 await archivePortrait({...snapshot,cipher:cipher.replaceAll('\n','\r\n')},{},f.send);
 assert.equal(f.uploads,1);assert.equal(f.reads,2);
 assert.equal(f.bytes.equals(bytes),true);
 f.bytes[0]^=1;
 await assert.rejects(archivePortrait(snapshot,{},f.send),/verification failed/);
 assert.equal(f.uploads,1);
});
test('識別碼、雜湊與編碼錯誤在連線前拒絕',async()=>{
 let calls=0;
 for(const invalid of [
  {id:id.toUpperCase()},{id:id.replace('4333','5333')},{id:id.replace('b444','7444')},{id:[id]},{id:id+"'"},{id:'../x'},
  {sha:sha.toUpperCase()},{sha:[sha]},{sha:sha.slice(1)},{sha:sha+'a'},
  {cipher:''},{cipher:'AA'},{cipher:'A A=='},{cipher:'AA**'},{cipher:'AB=='},{cipher:[]},
  {cipher:Buffer.alloc(32769).toString('base64')}
 ])await assert.rejects(archivePortrait({...snapshot,...invalid},{},()=>{calls++}),/verification failed/);
 assert.equal(calls,0);
});
test('共用目錄、錯誤授權、檔名衝突、結果不完整均不得上傳',async()=>{
 for(const options of [{dir:{shared:true}},{dir:{parents:[]}},{dir:{owners:[]}},{scope:'other'},
  {list:{nextPageToken:'more'}},{list:{incompleteSearch:true}},{list:{files:[{id:'1'},{id:'2'}]}}]){
  const f=fake(options);
  await assert.rejects(archivePortrait(snapshot,{},f.send),/verification failed/);
  assert.equal(f.uploads,0);
 }
});
test('拒絕失敗上傳、回讀不符、檔案分享、移動、大小及名稱改變',async()=>{
 for(const options of [{reject:true},{corrupt:true},{meta:{shared:true}},{meta:{trashed:true}},
  {meta:{parents:[]}},{meta:{size:'1'}},{meta:{name:'other'}}]){
  const f=fake(options);
  await assert.rejects(archivePortrait(snapshot,{},f.send),/verification failed/);
  assert.equal(f.uploads,1);
 }
});
