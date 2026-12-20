import test from 'node:test';
import assert from 'node:assert/strict';
import {expandSchedules} from '../v2/scheduling.js';
for(const action of ['teacher_leave','student_leave']){
 for(const target of ['2026-12-28','2027-04-04']){
  test(action+' retains moved date '+target,()=>{
   const rows=expandSchedules({schedules:[{id:'r',teacher_id:'t',student_id:'s',starts_on:'2026-12-26',ends_on:'2026-12-26',every_weeks:2,weekdays:[6],start_time:'14:00',end_time:'16:00',hourly_rate:800}],
    exceptions:[{schedule_id:'r',original_date:'2026-12-26',action,leave_on:target}],allowedStudents:['s'],today:target,month:new Date(target+'T12:00:00')});
   assert.deepEqual(rows.map(x=>[x.scheduled_date,x.lesson_date,x.type]),[['2026-12-26',target,'leave']]);
  });
 }
}
