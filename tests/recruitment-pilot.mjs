import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src = readFileSync('v2/recruitment-pilot.js');
const {canRecruitPilot, matchPilotCards, openRecruitPilot} =
  await import('data:text/javascript;base64,' + src.toString('base64'));

const loopback = 'http://127.0.0.1:54321';
const production = 'https://tutor.rapid4grad.com';
const app = 'http://localhost:3125/v2/index.html';
function localPage(t) {
  const prev = Object.getOwnPropertyDescriptor(globalThis,'location');
  t.after(() => {
    if (prev) Object.defineProperty(globalThis,'location',prev);
    else delete globalThis.location;
  });
  globalThis.location={href:app};
}

test('隔離試用僅限頁面與資料來源都是本機，正式站、遠端資料庫及無設定時一律拒絕', async t => {
  localPage(t);
  const client = {supabaseUrl:loopback, rest:{url:loopback+'/rest/v1'}};
  assert.equal(canRecruitPilot(client,'teacher'),true);
  for (const addr of [production,'http://localhost.example.invalid','https://127.0.0.1.invalid',
                      'https://localhost@remote.invalid','https://db.supabase.co','file:///var/tmp',undefined]) {
    globalThis.location.href=addr;
    assert.equal(canRecruitPilot(client,'teacher'),false);
    globalThis.location.href=app;
    assert.equal(canRecruitPilot({supabaseUrl:addr},'student'),false);
  }
  assert.equal(canRecruitPilot({...client,rest:{url:production}},'teacher'),false);
  assert.equal(canRecruitPilot(null,'parent'),false);
  let calls=0;
  await openRecruitPilot({client:{supabaseUrl:production,rpc:()=>calls++},role:'parent',valid:()=>true});
  assert.equal(calls,0);
});

test('只允許個人身分進入，登出或團隊工作區不呼叫招生 API', async t => {
  localPage(t);
  const client = {supabaseUrl:loopback,rpc:()=>assert.fail('不應發出請求')};
  for (const role of ['teacher','student','parent']) {
    assert.equal(canRecruitPilot(client,role,false),true);
    assert.equal(canRecruitPilot(client,role,true),false);
    await openRecruitPilot({client,role,valid:()=>false});
    await openRecruitPilot({client,role,team:true,valid:()=>true});
  }
  for (const role of ['admin','team','',null]) assert.equal(canRecruitPilot(client,role),false);
});

test('科目、地區、時段可交叉篩選，孩子提供的名片編號可清除其他條件',()=>{
  const a={code:'1A9DD54B',subject:'國中數學',time:'週三晚上',area:'臺北市大安區'};
  const b={code:'D3D710CA',subject:'國中數學',time:'週五晚上',area:'臺北市信義區'};
  const c={code:'C33945AE',subject:'國中英文',time:'週三晚上',area:'臺北市大安區'};
  const cards=[a,b,c];
  assert.deepEqual(matchPilotCards(cards,{}),cards);
  assert.deepEqual(matchPilotCards(cards,{subject:a.subject}),[a,b]);
  assert.deepEqual(matchPilotCards(cards,{subject:a.subject,area:a.area,time:a.time}),[a]);
  assert.deepEqual(matchPilotCards(cards,{area:'新竹市東區'}),[]);
  assert.deepEqual(matchPilotCards(cards,{subject:a.subject,code:'  c33945ae '}),[c]);
  assert.deepEqual(matchPilotCards(cards,{code:'c339'}),[]);
});
