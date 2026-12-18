import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read=name=>readFileSync(new URL('../v2/'+name,import.meta.url),'utf8');
const billing=read('v5-billing.js');
const learning=read('v5-learning.js');
function excerpt(src,start,end){
 const a=src.indexOf(start), b=src.indexOf(end,a);
 assert.ok(a>=0&&b>a);
 return src.slice(a,b);
}
const render=excerpt(billing,'function render(){',"$('v5-billing-message').textContent")+'}';
for(const [state,pattern] of [
 [{loading:true},/正在確認/],
 [{error:'offline'},/暫時無法/],
 [{availableTeams:[]},/沒有管理權限/],
 [{valid:()=>false},/^$/],
 [{},/^$/]
]){
 test('帳務載入、錯誤與權限 '+pattern+' '+Object.keys(state),()=>{
  let hidden;
  const notice={textContent:'stale'},card={classList:{add(){hidden=true},toggle(k,v){hidden=v}}};
  vm.runInNewContext(render+';render()',{
   $:id=>id==='v5-billing-card'?card:notice,valid:()=>true,ready:true,
   loading:false,error:'',availableTeams:[{}],renderOperations(){},renderAdjustments(){},...state
  });
  assert.match(notice.textContent,pattern);
  assert.equal(hidden,Object.keys(state).length>0);
 });
}
test('課表載入中、錯誤及已有專案時不顯示空狀態，只有管理者看到建立專案指引',()=>{
 const fragment=excerpt(learning,"const noData=$('v5-learning-no-project')","$('v5-learning-student-form').querySelector");
 for(const [state,expected] of [[{},/確認專案指派/],[{manager:true},/建立/],[{loading:true},null],[{error:'offline'},null],[{ready:false},null],[{projectId:'assigned'},null]]){
  let hidden;
  const node={classList:{toggle(k,v){hidden=v}}};
  vm.runInNewContext(fragment,{$:()=>node,loading:false,ready:true,manager:false,error:'',projectId:'',...state});
  assert.equal(hidden,!expected);
  if(expected)assert.match(node.textContent,expected);
 }
});
