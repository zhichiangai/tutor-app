import test from 'node:test';
import assert from 'node:assert/strict';
import {studyPlan} from '../v2/homework.js';

const now=Date.parse('2026-12-29T10:00:00+08:00');
const lesson={student_id:'a',type:'lesson',lesson_date:'2026-12-28',start_time:'10:00:00',lesson_content:'分數'};

test('作業依實際截止時間排序，截止當刻仍可準時繳交，保留原始順序',()=>{
 const next={due_at:'2026-12-29T03:00:00Z'};
 const late={due_at:'2026-12-29T09:59:59+08:00'};
 const due={due_at:'2026-12-29T10:00:00+08:00'};
 const rows=Object.freeze([next,due,late]);
 const plan=studyPlan(rows,[],now);
 assert.deepEqual(plan.open,[late,due,next]);
 assert.equal(plan.late,1);
 assert.equal(studyPlan(rows,[],now+1).late,2);
});

test('補交後轉成已交，老師看過仍只計入一次完成進度',()=>{
 const due_at='2026-12-28T12:00:00Z';
 const sent={due_at,submitted_at:'2026-12-29T00:30:00Z'};
 const reviewed={...sent,reviewed_at:'2026-12-29T01:30:00Z'};
 const rows=[sent,reviewed,{due_at}];
 const plan=studyPlan(rows,[],now);
 assert.deepEqual(plan.sent,[sent]);
 assert.deepEqual(plan.reviewed,[reviewed]);
 assert.deepEqual(plan.open,[{due_at}]);
 assert.equal(plan.late,1);
 assert.equal(plan.sent.length+plan.reviewed.length,2);
});

test('最近課程依學生分開，以日期及同日上課時間挑選，不依賴輸入順序',()=>{
 const latest={...lesson,start_time:'14:00:00',lesson_content:'約分'};
 const earlier={...lesson,lesson_date:'2026-12-27',start_time:'20:00:00'};
 const other={...lesson,student_id:'b',lesson_date:'2026-12-29',lesson_content:'幾何'};
 const rows=[latest,other,lesson,earlier];
 for(const order of [rows,[...rows].reverse()]){
  const plan=studyPlan([],order,now);
  assert.equal(plan.latest.get('a').lesson_content,'約分');
  assert.equal(plan.latest.get('b').lesson_content,'幾何');
  assert.equal(plan.latest.has('c'),false);
 }
});

test('個人作業不引用團隊、預排、空白或無學生識別的課程摘要',()=>{
 const other={...lesson,start_time:'15:00:00',lesson_content:'不應顯示'};
 const excluded=[{...other,source:'team'},{...other,type:'scheduled'},
  {...other,lesson_content:'  '},{...other,lesson_content:null},{...other,student_id:null}];
 assert.deepEqual([...studyPlan([], [lesson,...excluded],now).latest],[['a',lesson]]);
 assert.equal(studyPlan([],excluded,now).latest.size,0);
});

test('沒有作業或學習紀錄時不沿用上一個學生的進度',()=>{
 studyPlan([{student_id:'a',due_at:'2026-12-01T00:00:00Z'}],[lesson],now);
 assert.deepEqual(studyPlan([]),{open:[],sent:[],reviewed:[],latest:new Map(),late:0});
});
