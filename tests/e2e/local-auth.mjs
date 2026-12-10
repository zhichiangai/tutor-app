import {expect} from '@playwright/test';

export async function signInLocalApp(page,{apiUrl,anonKey,email,password,role}){
 await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.76.1/dist/umd/supabase.js',
  route=>route.fulfill({
   path:'node_modules/@supabase/supabase-js/dist/umd/supabase.js',
   contentType:'text/javascript',headers:{'access-control-allow-origin':'*'}
  }));
 await page.addInitScript(({url,key})=>{
  window.V4_LOCAL_BACKEND={
   environment:'local',isolated:true,projectRef:'local',url,publishableKey:key
  };
 },{url:apiUrl,key:anonKey});
 await page.goto('/v2/index.html');
 await page.waitForFunction(()=>Boolean(window.supabase?.createClient),{timeout:20_000});
 await expect(page.locator('#email-login-form')).toBeVisible({timeout:20_000});
 await page.locator('#email-login-email').fill(email);
 await page.locator('#email-login-password').fill(password);
 await page.locator('#email-login-submit').click();
 await expect(page.locator('#account-current')).toHaveText(email,{timeout:90_000});
 await expect(page.locator('#connection-status')).toContainText('已登入',{timeout:90_000});
 if(role){
  const label={teacher:'老師模式',parent:'家長模式',student:'學生模式'}[role];
  // API-only actors such as `stranger` do not have a selectable UI role.
  if(!label)return;
  const indicator=page.locator('#role-indicator-text');
  if(!(await indicator.innerText()).includes(label)){
   await page.locator('#role-indicator').click();
   const choice=page.locator('#role-menu [data-role-choice="'+role+'"]');
   await expect(choice).toBeVisible();
   await choice.click();
   await expect(indicator).toContainText(label);
  }
 }
}

export async function openSettings(page){
 const choices=[
  page.locator('.mobile-nav .nav-standard[data-view="settings"]').first(),
  page.locator('.mobile-nav .nav-team[data-team-section="settings"]').first(),
  page.locator('.side-nav .nav-standard[data-view="settings"]').first(),
  page.locator('.side-nav .nav-team[data-team-section="settings"]').first()
 ];
 for(const choice of choices){
  if(!await choice.isVisible())continue;
  await choice.click();
  try{
   await expect(page.locator('#view-settings')).toBeVisible({timeout:2000});
   return;
  }catch{}
 }
 await expect(page.locator('#view-settings')).toBeVisible();
}
