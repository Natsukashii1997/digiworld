import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fixture} from './fixture.mjs';
import {seed} from '../src/store.js';
const app=await fixture(),browser=await chromium.launch(),output=process.env.NOTES_RECONNECT_RESULTS;
const state=seed(),note={id:'reconnect-note',at:'2026-10-22T00:00:00Z',text:'已有便签正文保持',format:'md1',title:'连接恢复合成验证'};state.notes=[note];await app.repository.write(state,{initialize:true});
if(output)await mkdir(output,{recursive:true});const results=[];
async function open(records=[]){
 const context=await browser.newContext({viewport:{width:368,height:600},reducedMotion:'reduce'}),page=await context.newPage();
 await page.addInitScript(records=>{
  window.fixtureRecovery={version:1,rootIdentity:'a'.repeat(64),records};window.fixtureSaves=0;window.fixtureWrites=[];
  window.webkit={messageHandlers:{floatingNotes:{postMessage:async({action,value})=>{
   if(action==='loadDrafts')return structuredClone(window.fixtureRecovery);
   if(action==='saveDrafts'){window.fixtureSaves++;window.fixtureWrites.push(structuredClone(value));window.fixtureRecovery=structuredClone(value);return true;}
   if(action==='activateNote')return false;return true;
  }}}};
 },records);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));return {context,page,errors};
}
try{
 for(const delayed of [false,true,'identity']){
  const {context,page,errors}=await open(),writes=[];page.on('request',r=>{if(r.url().includes('/api/')&&!['GET','HEAD'].includes(r.method()))writes.push(r.method());});
  if(delayed==='identity'){const response=await fetch(app.url+'/api/session',{headers:{'X-Workbench-Client':'1'}});const value=await response.json();await page.route('**/api/session',r=>r.fulfill({json:{...value,dataRootIdentity:null}}));}else if(delayed)await page.route('**/api/session',r=>r.abort('failed'));
  await page.goto(app.url+'/?floatingNotes=1#/float');
  if(delayed==='identity')await page.getByRole('alert').waitFor();
  if(delayed){await page.getByRole('button',{name:'重试',exact:true}).waitFor();await page.unroute('**/api/session');await page.getByRole('button',{name:'重试',exact:true}).click();}
  await page.locator('[data-note-id="reconnect-note"]').waitFor();assert.equal(await page.getByRole('button',{name:'新建普通便签',exact:true}).isEnabled(),true);
  assert.match(await page.locator('.sn-body').innerText(),/已有便签正文保持/);assert.equal(await page.getByRole('button',{name:'重试',exact:true}).count(),0);
  assert.deepEqual(writes,[]);assert.equal(await page.evaluate(()=>window.fixtureSaves),0);assert.equal(await page.evaluate(()=>window.fixtureRecovery.rootIdentity),'a'.repeat(64));assert.deepEqual(errors,[]);
  if(output)await page.screenshot({path:join(output,delayed?'retry.png':'initial.png')});results.push({scenario:delayed==='identity'?'最初没有资料标识，重试后重新取得':delayed?'首次连接失败，重试后恢复':'旧的空草稿直接打开',pass:true,noWrites:true});await context.close();
 }
 const record={...note,text:'未保存草稿不能串库',base:{text:note.text,format:'md1',title:note.title},dirty:true};
 const {context,page,errors}=await open([record]);const notesCalls=[];page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/notes'))notesCalls.push(r.method());});
 const create=page.getByRole('button',{name:/^新建(普通便签|待办事项|时间轴)$/}),refusal=page.locator('.fn-empty [role=alert]');
 await page.goto(app.url+'/?floatingNotes=1#/float');await page.getByRole('button',{name:'重试',exact:true}).waitFor();assert.match(await refusal.innerText(),/本机资料位置已变化，草稿已保留/);
 const text=page.getByRole('textbox',{name:'随手记内容'});await text.waitFor();assert.match(await text.innerText(),/未保存草稿不能串库/);
 assert.deepEqual(await page.evaluate(()=>window.fixtureRecovery.records),[record]);assert.equal(await page.evaluate(()=>window.fixtureSaves),0);
 // 点重试等于点到卡片外（2026-10-28 起点外面就保存退出，0d3c248）。原断言是重试后写入 0 次、记录逐字不变；现在退出时立刻写一次本机草稿区，
 // 300 毫秒后的延时保存把同样内容再写一次。这里等 1 秒后的自动保存也过去，再逐次核对：每次写的都是原草稿、仍归原来的资料位置，只多出 phase:'draft'。
 // 两次是现在的实际行为，12-25 常浩同意按现状登记，已知未达标（DECIDED.md）；变了要先弄清原因，不能直接改数字。
 await page.getByRole('button',{name:'重试',exact:true}).click();await text.waitFor({state:'detached'});
 await page.waitForTimeout(1500);/* 等过 1 秒后的自动保存；它在资料位置不符时不发请求，没有别的信号可等 */
 await page.evaluate(()=>fetch('/api/session',{headers:{'X-Workbench-Client':'1'}}).then(r=>r.json()));/* 补一次往返，前面若读写过便签，这时一定已经记到 */
 assert.match(await refusal.innerText(),/本机资料位置已变化，草稿已保留/);assert.equal(await page.getByRole('button',{name:'重试',exact:true}).count(),1);
 // 连上之前不显示新建入口（2026-10-28 改为三个常驻入口，连上后才出现；原来是一个禁用的按钮），快捷键也不能新建。
 assert.equal(await create.count(),0);await page.keyboard.press('Meta+n');assert.equal(await text.count(),0);assert.match(await page.locator('[data-note-id="reconnect-note"]').innerText(),/未保存草稿不能串库/);
 assert.deepEqual(notesCalls,[],'不读也不写另一个位置的便签');
 const kept={version:1,rootIdentity:'a'.repeat(64),records:[{...record,phase:'draft'}]};assert.deepEqual(await page.evaluate(()=>window.fixtureRecovery),kept);assert.deepEqual(await page.evaluate(()=>window.fixtureWrites),[kept,kept],'重试后每次写本机草稿区都原样保留草稿和资料位置');assert.deepEqual(errors,[]);await context.close();results.push({scenario:'有未保存草稿时拒绝连到另一个资料位置，草稿原样保留',pass:true});
 assert.deepEqual((await app.repository.read()).notes,[note]);if(output)await writeFile(join(output,'results.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results));
}finally{await browser.close();await app.close();}
