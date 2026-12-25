// Only use rows from the active role. Never fall back to teachers' internal remarks.
export function milestones(rows,people){
 const names=new Map(people.map(p=>[p.id,p.name]));
 return rows.filter(l=>l.type==='lesson'&&(l.source==='team'||names.has(l.student_id)))
 .map(l=>({day:l.lesson_date,clock:l.start_time||'',subject:l.subject||'課程',
  name:l.source==='team'?'團隊課程':names.get(l.student_id),content:l.lesson_content||''}))
 .sort((a,b)=>(b.day+b.clock).localeCompare(a.day+a.clock));
}
export function showPath(scope,rows=[],people=[]){
 for(const id of ['study','family']){
  const root=document.getElementById(id+'-timeline');
  if(!root)continue;
  root.hidden=true;root.replaceChildren();
  if(scope!==id)continue;
  const list=milestones(rows,people);
  if(!list.length)continue;
  const add=(parent,tag,text)=>{const e=document.createElement(tag);e.textContent=text;parent.append(e);return e};
  root.hidden=false;
  add(root,'small',id==='family'?'家庭學習紀錄':'我的學習紀錄');
  const heading=add(root,'h2','學習足跡');
  add(heading,'span','已載入 '+list.length+' 堂');
  const filter=add(root,'select','');filter.setAttribute('aria-label','篩選學習科目');
  filter.add(new Option('所有科目',''));
  for(const subject of new Set(list.map(l=>l.subject)))filter.add(new Option(subject,subject));
  const body=add(root,'ol',''),more=add(root,'button','顯示更多紀錄');more.type='button';
  body.setAttribute('aria-live','polite');
  let count=3;
  function draw(){
   body.replaceChildren();
   const visible=filter.value?list.filter(l=>l.subject===filter.value):list;
   for(const l of visible.slice(0,count)){
    const line=add(body,'li','');
    add(line,'small',l.day+'　'+l.name);
    add(line,'strong',l.subject);
    add(line,'p',l.content||'已完成課程，尚未提供學習內容。');
   }
   more.hidden=count>=visible.length;
  }
  more.onclick=()=>{count+=8;draw()};filter.onchange=()=>{count=3;draw()};draw();
 }
}
