import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcile} from '../v2/ops-finance.js';
import checkout from '../api/ecpay-checkout.js';
import notify from '../api/ecpay-notify.js';
test('公開金流入口禁止付款及回傳，無網路操作',async()=>{
 for(const api of [checkout,notify]){
  const res={setHeader(){},end(body){this.body=body}};
  await api({method:'POST'},res);
  assert.equal(res.statusCode,503);
  assert.doesNotMatch(res.body,/1\|OK|gateway/);
 }
});
test('模擬訂閱逐筆對帳、重送與退款額度',()=>{
 const first={type:'paid',id:'1',amount:399};
 const refund={type:'refund',id:'2',source:'1',amount:100};
 assert.equal(reconcile([first,first,refund,refund]).net,299);
 assert.throws(()=>reconcile([first,refund,{...refund,id:'3',amount:300}]));
 assert.throws(()=>reconcile([first,{...first,amount:99}]));
 assert.throws(()=>reconcile([{...first,type:'renew'}]));
});
