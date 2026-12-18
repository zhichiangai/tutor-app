export function level(w) {
 const rates=(w.plan==='team'?['student','teacher']:['student']).map(k=>{
  const used=w[k+'_used'],limit=w[k+'_limit'];
  return Number.isInteger(used)&&used>=0&&Number.isInteger(limit)&&limit>0?used/limit:NaN;
 });
 if(rates.some(x=>x>=1))return 'full';
 if(rates.some(isNaN))return 'unknown';
 return Math.max(...rates)>=0.8?'near':'ok';
}
export const labels={full:'已額滿或超額',near:'使用達八成',unknown:'用量待核對',ok:'尚有餘裕'};
export function matches(w,q,plan,usage){
 return (!plan||w.plan===plan)&&(!usage||(usage==='due'?w.expires&&Date.parse(w.expires)>=Date.now()&&Date.parse(w.expires)<=Date.now()+604800000:usage==='qa'?w.qa_deleted_eligible>0:level(w)===usage))&&
 [w.workspace_name||'未命名',w.workspace_id].some(v=>v.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()));
}
