import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createV5TeamUI} from '../v2/v5-team.js';

// Run the real shell and Team refresh paths, with local fixtures in place of Supabase.
const app=readFileSync(new URL('../v2/app.js',import.meta.url),'utf8');
const shell=app.slice(app.indexOf('const TEAM_SECTIONS='),app.indexOf('function normalizeView('));
function fixture(t){
 const nodes=new Map();
 const $=id=>{
  if(!nodes.has(id))nodes.set(id,{classList:{toggle(){}},append(b){this.button=b},setAttribute(){}});
  return nodes.get(id);
 };
 const old=globalThis.document;
 globalThis.document={body:{dataset:{},classList:{toggle(){}}},querySelectorAll:()=>[],createElement:()=>({}),getElementById:()=>null};
 t.after(()=>{if(old)globalThis.document=old;else delete globalThis.document});
 const user={id:'teacher-one',email:'teacher@example.test'};
 const state={role:'teacher',mode:'live',workspaceMode:'team',teamSection:'projects',view:'settings'};
 const rows={v5_team_invitations:[{recipient_email:'TEACHER@example.test',status:'pending'}]};
 let checks=0,fail=false,studioReload,api;
 const client={
  rpc(name){
   if(name==='v5_my_plan'){
    checks++;
    if(fail)return {error:{code:'PGRST000'}};
   }
   if(name==='v5_accept_team_invitation'){
    rows.v5_team_invitations=[];
    rows.v5_team_roster=[{user_id:user.id}];
   }
   return {data:rows[name]||[]};
  },
  from(name){
   const result={data:rows[name]||[],order:()=>result};
   return {select:()=>result};
  }
 };
 const team=createV5TeamUI({getClient:()=>client,getUser:()=>user,getRole:()=>state.role,isReady:()=>true,
  notify:()=>{},createStudio:({refresh})=>{studioReload=refresh},recheckAccess:()=>api.check()});
 api=new Function('state','activeUser','v5TeamUI','$',`
  const authPhase='ready',localStorage={setItem(){}},WORKSPACE_MODE_STORAGE='test';
  const v5LearningUI={clear(){}},v5BillingUI={clear(){}},v56FamilyUI={clear(){}},v5PlanUI={refresh(){}};
  const toast=()=>{},setView=view=>{state.view=view},render=()=>renderWorkspaceModeSettings();
  ${shell}
  return {check:refreshTeamAccess,panels:refreshWorkspacePanels,allowed:canOpenTeamSection,go:setTeamSection,
   cached:()=>teamAccessLoadedFor,role:teamRoleLabel};
 `)(state,user,team,$);
 return {team,api,rows,user,state,$,studioReload,checks:()=>checks,fail:value=>{fail=value}};
}

test('invitation only → accepting immediately updates the shell and opens learning, never billing',async t=>{
 const {api,$,team,state,checks}=fixture(t);
 await api.check();
 assert.equal($('#settings-page-eyebrow').textContent,'團隊邀請');
 assert.equal(api.allowed('learning'),false);
 api.go('learning');
 assert.equal(state.teamSection,'projects');
 await team.handleClick({closest:()=>({dataset:{v5TeamAction:'accept-invite',id:'fixture'}})});
 assert.equal($('#settings-page-eyebrow').textContent,'團隊老師 · 授課');
 assert.equal(api.allowed('learning'),true);
 assert.equal(api.allowed('billing'),false);
 assert.equal(checks(),2);
});
test('manual studio reload rechecks management and drops a revoked section without reloading again',async t=>{
 const {rows,api,user,state,studioReload,checks,$}=fixture(t);
 rows.v5_my_managed_teams=[{manager_user_id:user.id}];
 await api.check();
 assert.equal(api.role(),'團隊主管');
 api.go('billing');
 assert.equal(state.teamSection,'billing');
 rows.v5_my_managed_teams=[];
 rows.v5_team_roster=[{user_id:user.id}];
 await studioReload();
 assert.equal(state.teamSection,'projects');
 assert.equal($('#settings-page-eyebrow').textContent,'團隊老師 · 授課');
 assert.equal(checks(),2);
});
test('transient failure hides permissions and allows retry without discarding the preferred workspace',async t=>{
 const {fail,api,state,checks,rows,$}=fixture(t);
 fail(true);
 await api.check();
 assert.equal(api.cached(),'');
 assert.equal(api.allowed('learning'),false);
 assert.equal(state.workspaceMode,'team');
 assert.equal(checks(),1);
 fail(false);
 $('#workspace-mode-message').button.onclick();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(api.role(),'團隊邀請');
 assert.equal(checks(),2);
 rows.v5_team_invitations=[];
 await api.check();
 assert.equal(state.workspaceMode,'personal');
});
test('a personal lookup can recover on next visit, a previous account cannot grant access',async t=>{
 const {api,user,state,team,fail,checks}=fixture(t);
 state.workspaceMode='personal';
 fail(true);
 await api.check();
 fail(false);
 api.panels();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(team.hasAccess(),true);
 assert.equal(checks(),2);
 user.id='other';
 assert.equal(team.hasAccess(),false);
 user.email='';
 assert.equal(team.hasAccess(),false);
});
