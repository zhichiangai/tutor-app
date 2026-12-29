import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.document={addEventListener(){}};
const {firstLessonStep:step}=await import('../v2/daily.js');
delete globalThis.document;
const teacher={uid:'one', workspace:true,students:[{teacher_id:'one',id:10}],lessons:[],schedules:[]};
test('first class is scoped to personal students',()=>{
 assert.equal(step({...teacher,workspace:null}),1);
 assert.equal(step({...teacher,students:[{teacher_id:'two',id:20}]}),2);
 assert.equal(step({...teacher,students:[{teacher_id:'one',id:10,is_archived:true}]}),2);
 assert.equal(step(teacher),3);
 const lesson={owner_id:'one',student_id:10,type:'planned'};
 for (const override of [{owner_id:'two'},{student_id:20},{source:'team'},{type:'leave'},{type:'moved'}])
  assert.equal(step({...teacher,lessons:[{...lesson,...override}]}),3);
 for(const type of ['lesson','planned'])assert.equal(step({...teacher,lessons:[{...lesson,type}]}),0);
});
test('recurring classes advance only for this teacher and active schedule',()=>{
 const s={student_id:10,teacher_id:'one'};
 assert.equal(step({...teacher,schedules:[s]}),0);
 for(const override of [{cancelled_from:'2030-01-01'},{teacher_id:'two'},{student_id:20}])
  assert.equal(step({...teacher,schedules:[{...s,...override}]}),3);
});
