// 随手记保存被服务端明确拒绝后，当场点「核对并重试」应当用原来的 ID 和时间存上，不用刷新页面。
// 从 notes-v16-browser.mjs 拆出：现在的页面做不到（重试时草稿写不进本机，直接放弃发送），修好 src/NotesV16.jsx 的 send 之后应当通过。
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {fixture} from './fixture.mjs';
import {seed} from '../src/store.js';
import {enterNew175,replace175} from './notes-editor-helpers175.mjs';
const app=await fixture(),browser=await chromium.launch(),results=[];
const AT='2026-10-05T10:00:00.000Z',initial=seed();initial.notes=[{id:'task175',at:AT,format:'md1',text:'- [ ] 合成任务\n- [x] 合成已办'}];await app.repository.write(initial,{initialize:true});
const read=()=>app.repository.read(),button=(p,name)=>p.getByRole('button',{name,exact:true});
async function run(name,fn){
 const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'}),p=await context.newPage();p.setDefaultTimeout(7000);
 try{await p.goto(app.url+'/#notes');await p.locator('[data-note-id="task175"]').waitFor();await fn(p);results.push({name,pass:true});}
 catch(error){results.push({name,pass:false,error:error.message.split('\n')[0],alerts:await p.locator('[role=alert]').allInnerTexts()});}
 finally{await context.close();}
}
const refuse=p=>p.route('**/api/workspace',r=>r.request().method()==='PUT'?r.fulfill({status:503,json:{error:'合成明确失败'}}):r.continue());
// 保存有了结果（按钮恢复可点）再放行，然后重试一次。
async function retry(p){
 await p.waitForFunction(()=>[...document.querySelectorAll('.sn-save-failure button')].some(b=>b.textContent==='核对并重试'&&!b.disabled));
 await p.unroute('**/api/workspace');await button(p,'核对并重试').click();await p.waitForFunction(()=>!document.querySelector('.sn-save-failure'));
}
try{
 await run('勾选任务保存失败后重试',async p=>{
  const task=p.locator('[data-note-id="task175"]').getByRole('checkbox',{name:'合成任务',exact:true}),before=await read();
  await refuse(p);await task.click();await retry(p);
  assert.equal(await task.isChecked(),true);const changed=(await read()).notes.find(n=>n.id==='task175');
  assert.equal(changed.at,AT);assert.equal(changed.text,'- [x] 合成任务\n- [x] 合成已办');assert.equal((await read()).notes.length,before.notes.length);
 });
 await run('新便签保存失败后重试',async p=>{
  const before=await read();await refuse(p);await enterNew175(p);await replace175(p,'失败后重试的新便签');await button(p,'贴上').click();await retry(p);
  const added=(await read()).notes.filter(n=>n.text==='失败后重试的新便签');assert.equal(added.length,1);assert.equal((await read()).notes.length,before.notes.length+1);
 });
}finally{await browser.close();await app.close();}
console.log(JSON.stringify(results,null,1));if(results.some(r=>!r.pass))process.exitCode=1;
