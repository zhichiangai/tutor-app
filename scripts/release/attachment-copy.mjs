import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {Writable} from 'node:stream';
import assert from 'node:assert/strict';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
async function verify(body,item){
 const hash=createHash('sha256');
 let n=0;
 await pipeline(Readable.from(body),new Writable({write(chunk,encoding,done){
  n+=chunk.length;
  if(n>item.bytes)return done(Error('oversize object'));
  hash.update(chunk);done();
 }}));
 assert.equal(n,item.bytes);
 if(hash.digest('hex')!==item.checksum)throw Error('copy integrity failed');
}
// Supply two independent private stores. Never mirror source deletions.
// The immutable manifest is committed only after the whole set verifies.
export async function replicate({source,vault,rows,version}){
 assert.ok(source.account&&vault.account&&source.account!==vault.account);
 assert.match(version,/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ$/);
 const objects=[],seen=new Set();
 let copied=0;
 for(const {state,id,workspace,checksum,bytes} of rows){
  if(state!=='ready')continue;
  assert.match(id,uuid);assert.match(workspace,uuid);assert.match(checksum,/^[a-f0-9]{64}$/);
  assert.ok(Number.isSafeInteger(bytes)&&bytes>0&&bytes<=50000000);
  const key='objects/'+workspace+'/'+checksum;
  const item={id,workspace,checksum,bytes};
  if(!seen.has(key)){
   if(!await vault.has(key)){
    await vault.createOnly(key,await source.read(workspace+'/'+id),bytes);
    copied++;
   }
   await verify(await vault.read(key),item);
   seen.add(key);
  }
  objects.push(item);
 }
 const manifest=Buffer.from(JSON.stringify({version,objects}));
 await vault.createOnly('manifests/'+version+'.json',[manifest],manifest.length);
 return {copied,files:objects.length,unique:seen.size};
}
