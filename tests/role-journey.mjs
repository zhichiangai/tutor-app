import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../v2/role-journey.js',import.meta.url),'utf8');
const {preference,asCourse,overlaps}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
test('role preferences cannot grant management rights',()=>{
 assert.deepEqual(preference(['manager'],'manager','personal'),{role:'teacher',roles:['teacher'],team:true});
 assert.deepEqual(preference(['student','teacher','manager'],'student','both').roles,['student','teacher']);
 assert.throws(()=>preference(['admin']));
});
const item=asCourse({id:'X',subject:'Math',lesson_start:'2026-12-17T16:30:00Z',lesson_end:'2026-12-17T18:00:00Z',notes:'private',amount_cents:55},'student');
test('team sessions use Taipei time and exclude sensitive fields',()=>{
 assert.equal(item.lesson_date,'2026-12-18');
 assert.equal(item.start_time,'00:30');
 assert.equal(item.notes,undefined);
 assert.equal(item.amount_cents,undefined);
 assert.equal(item.id,'team:X');
});
test('overlap checks permit adjoining, cancelled and self-edited lessons',()=>{
 const rows=[item,{...item,type:'leave'},{...item,type:'moved'}];
 assert.equal(overlaps(rows,{...item,start_time:'02:00',end_time:'03:00'}).length,0);
 assert.equal(overlaps(rows,item).length,1);
 assert.equal(overlaps(rows,item,item.id).length,0);
 assert.equal(overlaps(rows,{...item,lesson_date:'2026-12-17',start_time:'23:50',end_time:'00:40'}).length,1);
});
