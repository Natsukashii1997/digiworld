// 随手记保存失败后（#215）：没保存成的输入留在本机、页面能正常离开；同一条在别处改过时，冲突提示里的两个按钮鼠标点一次就生效；另存不动没写完的新草稿（#219）。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fixture} from './fixture.mjs';
import {editor175,enterNew175,replace175,visible175} from './notes-editor-helpers175.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch();
const button=(p,name)=>p.getByRole('button',{name,exact:true}),card=(p,text)=>p.locator('.sn[data-note-id]').filter({hasText:text});
const texts=async app=>(await app.repository.read()).notes.map(n=>n.text).sort();
async function run(name,fn){
 const app=await fixture(),context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];
 page.setDefaultTimeout(7000);page.on('pageerror',e=>errors.push(e.message));
 try{await page.goto(app.url+'/#notes');await fn(page,app);assert.deepEqual(errors,[]);console.log('PASS '+name);}finally{await context.close();await app.close();}
}
async function edit(p,from,to){await enterNew175(p);await replace175(p,from);await button(p,'贴上').click();await card(p,from).locator('.sn-body').click();await replace175(p,to);}
async function changeElsewhere(app,text){const s=await app.repository.read();await app.repository.write({...s,notes:s.notes.map(n=>({...n,text}))},{expectedRevision:s.revision});}
const failWrites=p=>p.route('**/api/workspace',r=>r.request().method()==='PUT'?r.fulfill({status:503,json:{error:'合成写入失败'}}):r.continue());
const kept=p=>p.getByRole('alert').filter({hasText:'保存结果待核对，输入仍保留'});
// 提示里只有给人看的中文说明；侧栏切得走，回来后失败说明和输入都还在。
async function leaveAndReturn(p,input){
 await kept(p).waitFor();await button(p,'返回失败输入').click({trial:true});// 能点了才说明这次保存已经有结果
 const alerts=await p.getByRole('alert').allInnerTexts();
 assert.ok(!alerts.some(t=>/JSON|structuredClone|HTML\w*Element|cloned/.test(t)),'提示里不能出现内部错误：'+alerts.join(' ¦ '));
 await p.locator('.nav-item',{hasText:'提示词'}).click();await p.waitForURL(/#prompts/);
 await p.locator('.nav-item',{hasText:'随手记'}).click();await p.waitForURL(/#notes/);
 await kept(p).waitFor();
 await button(p,'返回失败输入').click();await editor175(p).waitFor();
 assert.equal(await visible175(p),input);
}
async function conflict(p,app){
 await edit(p,'甲：原文','甲：我的改写');await changeElsewhere(app,'甲：别处已改');
 await button(p,'保存修改').click();await button(p,'返回失败输入').click();
 await p.getByRole('alert').filter({hasText:'这条记录已被其他页面修改或删除，当前输入已保留'}).waitFor();
}
// 读取本机数据比松开鼠标慢时最容易丢点击，这里固定成慢的，不靠机器快慢碰运气。
const slowReads=p=>p.route('**/api/workspace',async r=>{if(r.request().method()==='GET')await new Promise(done=>setTimeout(done,400));await r.continue();});
try{
 await run('新建时写入失败：能离开、能找回、恢复后只存一条',async(p,app)=>{
  await enterNew175(p);await replace175(p,'乙：新便签');await failWrites(p);await button(p,'贴上').click();
  await leaveAndReturn(p,'乙：新便签');
  await p.unroute('**/api/workspace');await button(p,'核对并重试').click();await kept(p).waitFor({state:'detached'});
  await card(p,'乙：新便签').waitFor();assert.deepEqual(await texts(app),['乙：新便签']);
 });
 await run('修改时写入失败：能离开、能找回、恢复后写入',async(p,app)=>{
  await edit(p,'甲：原文','甲：改后');await failWrites(p);await button(p,'保存修改').click();
  await leaveAndReturn(p,'甲：改后');assert.deepEqual(await texts(app),['甲：原文']);
  await p.unroute('**/api/workspace');await button(p,'保存修改').click();await editor175(p).waitFor({state:'detached'});
  assert.deepEqual(await texts(app),['甲：改后']);
 });
 await run('同一条在别处改过：能离开、能找回，不覆盖别处内容',async(p,app)=>{
  await edit(p,'甲：原文','甲：我的改写');await changeElsewhere(app,'甲：别处已改');await button(p,'保存修改').click();
  await leaveAndReturn(p,'甲：我的改写');assert.deepEqual(await texts(app),['甲：别处已改']);
 });
 for(const slow of [false,true])for(const delay of [0,120]){
  const how=`${slow?'读取慢、':''}按住 ${delay} 毫秒`;
  await run('鼠标点一次「用别处的」：'+how,async(p,app)=>{
   await conflict(p,app);if(slow)await slowReads(p);
   await button(p,'用别处的').click({delay});await editor175(p).waitFor({state:'detached'});
   await card(p,'甲：别处已改').waitFor();assert.equal(await kept(p).count(),0);assert.deepEqual(await texts(app),['甲：别处已改']);
   await p.reload();await card(p,'甲：别处已改').waitFor();assert.equal(await editor175(p).count(),0);assert.equal(await kept(p).count(),0);
  });
  await run('鼠标点一次「另存为新便签」：'+how,async(p,app)=>{
   await conflict(p,app);if(slow)await slowReads(p);
   await button(p,'另存为新便签').click({delay});await editor175(p).waitFor({state:'detached'});
   await card(p,'甲：别处已改').waitFor();await card(p,'甲：我的改写').waitFor();assert.equal(await kept(p).count(),0);
   assert.deepEqual(await texts(app),['甲：别处已改','甲：我的改写'].sort());
  });
 }
 await run('冲突时点便签外面仍提示先核对，输入和别处内容都不动',async(p,app)=>{
  await conflict(p,app);await p.locator('.sn-page').click({position:{x:5,y:5}});
  await p.getByText('这条记录已被其他页面修改；失败输入仍保留，请核对后重新编辑。').first().waitFor();
  assert.equal(await visible175(p),'甲：我的改写');assert.deepEqual(await texts(app),['甲：别处已改']);
 });
 // #219：没贴上的新便签草稿，不能被冲突后的“另存为新便签”清掉或盖掉。
 async function conflictWithDraft(p,app){
  await enterNew175(p);await replace175(p,'甲：原文');await button(p,'贴上').click();await card(p,'甲：原文').waitFor();
  await enterNew175(p);assert.equal(await visible175(p),'','正常贴上后，新建是空白的');
  await replace175(p,'丙：没写完的新草稿');await card(p,'甲：原文').locator('.sn-body').click();
  await p.locator('.sn.editing[data-note-id]').waitFor();await replace175(p,'甲：我的改写');await changeElsewhere(app,'甲：别处已改');
  await button(p,'保存修改').click();await button(p,'返回失败输入').click();await button(p,'另存为新便签').waitFor();
 }
 async function draftKept(p,app,saved){
  await kept(p).waitFor({state:'detached'});await editor175(p).waitFor({state:'detached'});
  await enterNew175(p);assert.equal(await visible175(p),'丙：没写完的新草稿');
  await p.reload();await editor175(p).waitFor();assert.equal(await visible175(p),'丙：没写完的新草稿');
  assert.deepEqual(await texts(app),['甲：别处已改',saved].sort());
  await button(p,'贴上').click();await card(p,'丙：没写完的新草稿').waitFor();await enterNew175(p);assert.equal(await visible175(p),'','草稿贴上后照旧清空');
 }
 await run('另存为新便签：没写完的新草稿还在',async(p,app)=>{
  await conflictWithDraft(p,app);await button(p,'另存为新便签').click();await draftKept(p,app,'甲：我的改写');
 });
 await run('另存时写入失败，返回再改后保存：没写完的新草稿还在',async(p,app)=>{
  await conflictWithDraft(p,app);await failWrites(p);await button(p,'另存为新便签').click();await editor175(p).waitFor({state:'detached'});
  await button(p,'返回失败输入').click();assert.equal(await visible175(p),'甲：我的改写');await replace175(p,'甲：另存前再改');
  await p.unroute('**/api/workspace');await button(p,'贴上').click();await draftKept(p,app,'甲：另存前再改');
 });
 await run('另存时写入失败，刷新后核对并重试：没写完的新草稿还在',async(p,app)=>{
  await conflictWithDraft(p,app);await failWrites(p);await button(p,'另存为新便签').click();await editor175(p).waitFor({state:'detached'});
  await p.unroute('**/api/workspace');await p.reload();await button(p,'核对并重试').click();await draftKept(p,app,'甲：我的改写');
 });
 await run('另存时写入失败，返回后取消：没写完的新草稿还在，失败输入仍可找回',async(p,app)=>{
  await conflictWithDraft(p,app);await failWrites(p);await button(p,'另存为新便签').click();await editor175(p).waitFor({state:'detached'});
  await button(p,'返回失败输入').click();await editor175(p).press('Escape');await editor175(p).waitFor({state:'detached'});await kept(p).waitFor();
  await p.unroute('**/api/workspace');await button(p,'核对并重试').click();await draftKept(p,app,'甲：我的改写');
 });
 await run('另存其实已写入但报失败，点开那张卡片：没写完的新草稿还在',async(p,app)=>{
  await conflictWithDraft(p,app);
  await p.route('**/api/workspace',async r=>{if(r.request().method()!=='PUT')return r.continue();await r.fetch();await r.fulfill({status:503,json:{error:'合成未知结果'}});});
  await button(p,'另存为新便签').click();await editor175(p).waitFor({state:'detached'});await button(p,'返回失败输入').click();await editor175(p).waitFor();
  await p.evaluate(()=>window.dispatchEvent(new Event('focus')));await card(p,'甲：我的改写').and(p.locator(':not(.editing)')).locator('.sn-body').click();
  await p.locator('.sn.editing[data-note-id]').waitFor();await editor175(p).press('Escape');await editor175(p).waitFor({state:'detached'});
  await p.unroute('**/api/workspace');await button(p,'核对并重试').click();await draftKept(p,app,'甲：我的改写');
 });
 await run('另存为新便签：普通和待办两份没写完的草稿都还在',async(p,app)=>{
  const create=async type=>{await button(p,type).click();await editor175(p).waitFor();};
  await create('新建普通便签');await replace175(p,'甲：原文');await button(p,'贴上').click();await card(p,'甲：原文').waitFor();
  await create('新建普通便签');await replace175(p,'丙：普通草稿');await create('新建待办事项');await replace175(p,'丁：待办草稿');
  await card(p,'甲：原文').locator('.sn-body').click();await p.locator('.sn.editing[data-note-id]').waitFor();await replace175(p,'甲：我的改写');await changeElsewhere(app,'甲：别处已改');
  await button(p,'保存修改').click();await button(p,'返回失败输入').click();await button(p,'另存为新便签').click();await editor175(p).waitFor({state:'detached'});
  await create('新建待办事项');assert.equal(await visible175(p),'丁：待办草稿');await create('新建普通便签');assert.equal(await visible175(p),'丙：普通草稿');
  assert.deepEqual(await texts(app),['甲：别处已改','甲：我的改写'].sort());
 });
}finally{await browser.close();}
