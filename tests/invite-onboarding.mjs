import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const code=readFileSync('v2/app.js','utf8');
function setup({requested,another=false,linked=false}={}){
 const email='fixture@local.invalid',stored=new Map();
 const chain={update:()=>chain,eq:()=>chain,select:()=>chain,single:async()=>({})};
 const context={
  activeUser:{id:'fixture',email},authPhase:'ready',journeyOwner:null,
  state:{studentInvites:[{id:'first',email},{id:'foreign',email:'other@local.invalid'}],
   invites:another?[{id:'second',email}]:[],studentLinks:linked?[{user_id:'fixture',student_id:'s'}]:[],guardians:[]},
  sessionStorage:{getItem:k=>stored.get(k),setItem:(k,v)=>stored.set(k,v)},
  localStorage:{setItem(){}},WORKSPACE_MODE_STORAGE:'workspace',
  client:{from(name){assert.equal(name,'profiles');return chain}},
  beginJourney:opts=>{context.options=opts},assertResult(){},restoreWorkspaceMode(){},setRole(){},
  toast(){},loadTeaching(){},nextInvite(){},setTimeout(fn){assert.equal(fn,context.nextInvite)}
 };
 context.state.studentInvites[0].student_id='s';
 vm.createContext(context);
 vm.runInContext(code.slice(code.indexOf('function launchJourney('),code.indexOf('function deliverInvite(')),context);
 if(requested)stored.set('hh.pendingInvitation.v1',JSON.stringify({...requested,at:Date.now()}));
 context.launchJourney('fixture');
 return context;
}
test('跨分頁只有一筆有效邀請時，完成偏好後只恢復待確認狀態',async()=>{
 const c=setup();
 assert.deepEqual([...c.options.defaults],['student']);
 await c.options.save({roles:['student'],role:'student'});
 assert.equal(c.pendingJoin().id,'first');
 assert.equal(c.state.studentLinks.length,0);
 const changed=setup();
 await changed.options.save({roles:['teacher'],role:'teacher'});
 assert.equal(changed.pendingJoin(),null);
});
test('多筆、已連結、撤銷或角色不符不猜測身分',()=>{
 for(const args of [{another:true},{linked:true},{requested:{role:'student',id:'revoked'}},
   {requested:{role:'parent',id:'first'}},{requested:{role:'student',id:'foreign'}}]){
  assert.equal(setup(args).options.defaults.length,0);
 }
 const exact=setup({another:true,requested:{role:'parent',id:'second'}});
 assert.deepEqual([...exact.options.defaults],['parent']);
});
