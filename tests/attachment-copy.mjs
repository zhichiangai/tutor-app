import {replicate} from '../scripts/release/attachment-copy.mjs';
import {createHash,randomUUID} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
test('incremental, workspace boundaries, damaged vault and manifest protection',async()=>{
 const mem=new Map(),bytes=Buffer.from('abc'),checksum=createHash('sha256').update(bytes).digest('hex');
 const a={workspace:randomUUID(),state:'ready',id:randomUUID(),bytes:3,checksum};
 const source={account:'a',read:()=>[bytes]};
 const vault={account:'b',has:key=>mem.has(key),read:key=>[mem.get(key)],async createOnly(k,body){assert.ok(!mem.has(k));mem.set(k,Buffer.concat(body))}};
 const args={source,vault,rows:[a,{...a,id:randomUUID()},{...a,id:randomUUID(),workspace:randomUUID()},{state:'reserved'}]};
 const run=day=>replicate({...args,version:'2026-12-'+day+'T00-00-00Z'});
 assert.deepEqual(await run(22),{copied:2,unique:2,files:3});
 assert.equal((await run(23)).copied,0);
 mem.set('objects/'+a.workspace+'/'+checksum,Buffer.from('bad'));
 await assert.rejects(run(24),/integrity/);
 assert.equal(mem.size,4);
 vault.account='a';await assert.rejects(run(25));
});
