// Run manually as the existing operator. Never log bearer values or enable delivery here.
function tutorPrepareVerifiers(){
 const lock=LockService.getScriptLock();
 if(!lock.tryLock(5000))throw Error('設定忙碌中');
 try{
  const p=PropertiesService.getScriptProperties();
  const owner=p.getProperty('TUTOR_OPERATOR');
  if(!owner||owner!==Session.getEffectiveUser().getEmail())throw Error('操作人不符');
  const values={};
  for(const name of ['RENEWAL_QA','TUTOR_DIGEST']){
   const field=name+'_KEY';
   let key=p.getProperty(field);
   if(key===null){
    key=(Utilities.getUuid()+Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,'');
    p.setProperty(field,key);
   }
   if(!/^[A-Za-z0-9_-]{43,128}$/.test(key))throw Error('設定格式異常');
   values[name+'_SHA256']=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,key,Utilities.Charset.UTF_8)
     .map(b=>(b&255).toString(16).padStart(2,'0')).join('');
  }
  if(values.RENEWAL_QA_SHA256===values.TUTOR_DIGEST_SHA256)throw Error('用途需分離');
  console.log(JSON.stringify(values));
 }finally{lock.releaseLock()}
}
