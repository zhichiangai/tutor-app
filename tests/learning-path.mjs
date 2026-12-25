import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const moduleText=readFileSync(new URL('../v2/learning-path.js',import.meta.url));
const {milestones,showPath}=await import('data:text/javascript;base64,'+moduleText.toString('base64'));
test('學習足跡僅取已完成且屬於該孩子的個人紀錄，保留科目與日期排序',()=>{
 const base={type:'lesson',lesson_date:'2026-12-25',student_id:'one',remarks:'老師私人註記'};
 const rows=[base,{...base,student_id:'sibling'}, {...base,type:'planned'},
   {...base,start_time:'15:00',subject:'數學',lesson_content:'相似形'}];
 const path=milestones(rows,[{id:'one',name:'同學'}]);
 assert.equal(path.length,2);
 assert.deepEqual(path.map(x=>x.content),['相似形','']);
 assert.equal(JSON.stringify(path).includes(base.remarks),false);
});
test('登出或切換角色時清除兩個歷程區塊',t=>{
 const before=globalThis.document;
 t.after(()=>{globalThis.document=before});
 const roots=Object.fromEntries(['study-timeline','family-timeline'].map(id=>[id,{hidden:false,text:'上個帳號',replaceChildren(){this.text=''}}]));
 globalThis.document={getElementById:id=>roots[id]};
 showPath(null);
 for(const root of Object.values(roots)){assert.equal(root.hidden,true);assert.equal(root.text,'')}
});
