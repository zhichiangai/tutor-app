import test from 'node:test';
import assert from 'node:assert/strict';
import drive from '../api/backup-drive.js';
import {safeMaterial} from '../v2/materials.js';
const {transfer,handler}=drive._test;
const snap={at:'2026-12-23T19:15:00Z',sha:'0'.repeat(64),tables:105,cipher:Buffer.from('synthetic').toString('base64')};
const folder='1BI0K6xk604y2mclqC1QVcjbMgJaWHVg8';
function fake({shared=false,corrupt=false}={}){
 const items=new Map();
 const meta={shared,trashed:false,owners:[{emailAddress:'zhichiang@rapid4grad.com'}]};
 return {items,send:async(url,opts)=>{
  assert.equal(opts.redirect,'error');
  const u=new URL(url),id=u.pathname.split('/').pop();
  if(u.hostname==='oauth2.googleapis.com')return Response.json({scope:'https://www.googleapis.com/auth/drive.file',access_token:'fake'});
  assert.equal(u.hostname,'www.googleapis.com');
  if(id===folder)return Response.json({...meta,id,parents:['1Xs0WF3ZDVKz-maWrTqc_QySn1NRn_-Ii'],mimeType:'application/vnd.google-apps.folder'});
  if(opts.method==='POST'){
   const [,json,body]=opts.body.toString().split(/--backup-[a-f0-9-]+\r\n/);
   const data=JSON.parse(json.split('\r\n\r\n')[1]);
   assert.deepEqual(data.parents,[folder]);
   const bytes=body.split('\r\n\r\n')[1].split('\r\n')[0];
   const key=String(items.size+1);items.set(key,{...meta,...data,id:key,bytes,size:bytes.length});return Response.json({id:key});
  }
  if(id==='files')return Response.json({files:[...items.values()].filter(x=>u.searchParams.get('q').includes("'"+x.name+"'"))});
  const item=items.get(id);
  return u.searchParams.has('alt')?new Response(corrupt?'bad':item.bytes):Response.json(item);
 }};
}
test('sealed file and manifest readback, no duplicate on retry',async()=>{
 const f=fake();await transfer(snap,{},f.send);await transfer(snap,{},f.send);assert.equal(f.items.size,2);
 assert.equal(JSON.parse(f.items.get('2').bytes).tables,105);
});
test('shared destination and damaged downloads fail closed',async()=>{
 const f=fake({shared:true});await assert.rejects(transfer(snap,{},f.send));assert.equal(f.items.size,0);
 await assert.rejects(transfer(snap,{},fake({corrupt:true}).send));
});
test('no anonymous exports',async()=>{
 const res={end(){},setHeader(){}};await handler({headers:{}},res,{},()=>assert.fail());assert.equal(res.statusCode,403);
});
test('only supported HTTPS teaching sources',()=>{
 assert.ok(safeMaterial('https://drive.google.com/file/d/demo/view'));
 for(const u of ['javascript:alert(1)','https://drive.google.com.example.org/file/d/x','https://docs.google.com@evil.org/', 'https://drive.google.com/redirect?url=test'])assert.equal(safeMaterial(u),null);
});
