import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const code=readFileSync(new URL('../v2/ops-ui.js',import.meta.url),'utf8');
const {chatPerformance,chatCapacity}=runInNewContext(
 code.slice(code.indexOf('export function chatPerformance'),code.indexOf('function analysis(key,q)')).replaceAll('export ','')+
 '({chatPerformance,chatCapacity})',{panel:(a,b)=>a+b,muted:a=>a,row:(a,b)=>a+b});
test('No fabricated results on missing metrics or zero denominators',()=>{
 assert.equal(chatPerformance(null)+chatCapacity(null),'');
 const out=chatPerformance({rooms:0,booked:0,mature:0,enrolled:0,answered:0});
 assert.doesNotMatch(out,/NaN|Infinity|0%/);
 assert.match(out,/尚無分母/);
});
test('Mature conversations and booked trials have separate denominators',()=>{
 const out=chatPerformance({rooms:10,booked:4,enrolled:1,mature:6,answered:5});
 for(const pct of ['83.3%','40%','25%'])assert.ok(out.includes(pct));
});
test('Storage warning only at 70% and data is never interpreted as markup',()=>{
 const v={dbBytes:349999999,chatBytes:12345,messages:'<svg>',digests:0};
 assert.doesNotMatch(chatCapacity(v),/已達預警值|<svg>/);
 assert.match(chatCapacity({...v,dbBytes:350000000}),/已達預警值/);
});
