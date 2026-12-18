import test from 'node:test';
import assert from 'node:assert/strict';
import {level,matches} from '../v2/admin-capacity.js';
const w={workspace_name:'北區 ABC',workspace_id:'abc123',plan:'pro',student_limit:20,student_used:1,teacher_limit:1,teacher_used:1,qa_deleted_eligible:2};
test('個人老師自占席次不觸發警報',()=>assert.equal(level(w),'ok'));
test('名額邊界與資料缺漏',()=>{
 for(const [student_used,status] of [[16,'near'],[20,'full'],[21,'full'],[null,'unknown'],[-1,'unknown']])
  assert.equal(level({...w,student_used}),status);
 assert.equal(level({...w,student_limit:0}),'unknown');
 assert.equal(level({...w,plan:'team'}),'full');
});
test('同時依名稱、代碼、方案及測試名額篩選',()=>{
 assert.ok(matches(w,'北區 abc','pro','qa'));
 assert.ok(matches(w,'C123','','ok'));
 assert.ok(!matches(w,'','team',''));
 assert.ok(!matches(w,'','','near'));
});
