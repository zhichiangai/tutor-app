import test from 'node:test';
import assert from 'node:assert/strict';
import {localSplit} from '../v2/v5-billing.js';
import {studioError,studioLabel,studioColumns,studioRoster,studioOverview} from '../v2/team-studio.js';
test('只有尚未部署新欄位的資料庫會改讀舊版名冊及課程',async()=>{
 const columns=[];
 const client={from:table=>({select:fields=>{
  assert.equal(table,'v5_team_roster');columns.push(fields);
  return fields.includes('studio_name')?{error:{code:'42703'}}:{data:[{user_id:'example'}]};
 }}),rpc:async name=>{assert.equal(name,'studio_overview');return {error:{code:'PGRST202'}}}};
 assert.deepEqual((await studioRoster(client)).data,[{user_id:'example'}]);
 assert.deepEqual(columns,['workspace_id,user_id,studio_name,skills,availability','workspace_id,user_id']);
 assert.deepEqual(await studioOverview(client),{data:[]});
 assert.deepEqual(await studioColumns(full=>full?{error:{code:'PGRST204'}}:{data:[1]}),{data:[1]});
});
test('新版讀取成功、權限拒絕或連線異常都不能觸發第二次讀取',async()=>{
 for(const response of [{data:[1]},{error:{code:'42501'}},{error:{code:'42P01'}},{error:{message:'network'}}]){
  const calls=[];
  assert.equal(await studioColumns(full=>{calls.push(full);return response}),response);
  assert.deepEqual(calls,[true]);
  assert.equal(await studioOverview({rpc:async()=>response}),response);
 }
});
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
