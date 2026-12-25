import test from 'node:test';
import assert from 'node:assert/strict';
import {localSplit} from '../v2/v5-billing.js';
import {studioError,studioLabel} from '../v2/team-studio.js';
test('主管本機拆帳試算以分為單位，四捨五入後仍符合總額',()=>{
 assert.deepEqual(localSplit(100000,'70'),{teacher:70000,team:30000});
 assert.deepEqual(localSplit(1,'50'),{teacher:1,team:0});
 assert.deepEqual(localSplit(13000,'0'),{teacher:0,team:13000});
 assert.deepEqual(localSplit(13000,'100'),{teacher:13000,team:0});
 for(const value of ['-1','100.01','40.001','0.000','NaN','',null])assert.equal(localSplit(123,value),null);
 for(const amount of [-1,0.3,NaN,Infinity])assert.equal(localSplit(amount,'10'),null);
});
test('團隊姓名與衝突訊息不暴露其他課程內容',()=>{
 assert.equal(studioLabel([{user_id:'abc',studio_name:'王老師'}],'abc'),'王老師');
 assert.equal(studioLabel([],'123456789'),'老師 · 456789');
 assert.match(studioError({code:'23P01'}),/換時段/);
 assert.match(studioError({code:'40001'}),/重新整理/);
 assert.doesNotMatch(studioError({message:'Internal'}),/Internal/);
});
