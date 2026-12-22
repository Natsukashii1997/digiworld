// 网页草稿：随手记三种便签与首页输入在切页、刷新、关页后原样恢复；保存结果未知时先核对再写，不重复、不丢后来的输入；
// 中文输入未完成、图片未存完、浏览器存不下时不离开当前页；另一个窗口正在编辑时锁住入口。
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {fixture} from './fixture.mjs';
import {seed} from '../src/store.js';
import {createNoteDoc,storedEditorContent} from '../src/note-document.js';
const browser=await chromium.launch(),results=[];
const editor=p=>p.getByRole('textbox',{name:'随手记内容',exact:true}),title=p=>p.getByRole('textbox',{name:'便签标题',exact:true});
// 首页从左上角标志进入，随手记从侧栏进入。
const goHome=p=>p.getByRole('button',{name:'数码世界 · 世界总览',exact:true}).click();
const goNotes=p=>p.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:/^随手记/}).click();
// 拦下一次请求：started() 在请求到达时完成，release 放行。
function gate(){let release,arrive;const open=new Promise(resolve=>release=resolve),reached=new Promise(resolve=>arrive=resolve);return {release,started:()=>Promise.race([reached,new Promise((_,reject)=>setTimeout(()=>reject(Error('等待的请求没有到达')),30000).unref())]),hold:async()=>{arrive();await open;}};}
async function run(name,fn){
 const app=await fixture(),context=await browser.newContext({reducedMotion:'reduce'}),page=await context.newPage(),errors=[];
 page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
 const state=seed();state.notes=['plain','todo','timeline'].map(type=>({id:type,at:'2026-10-22T00:00:00Z',...storedEditorContent(createNoteDoc(type)),title:'原'+type,text:type==='plain'?'原正文':type==='todo'?'- [ ] 原正文':storedEditorContent(createNoteDoc(type)).text}));await app.repository.write(state,{initialize:true});
 try{await fn(page,app,context).catch(async error=>{console.log('失败时页面提示：',await page.getByRole('alert').allInnerTexts().catch(()=>[]),page.url());throw error;});assert.deepEqual(errors,[]);results.push(name);console.log('PASS '+name);}finally{await context.close();await app.close();}
}
async function at(p,route){await p.waitForFunction(id=>location.hash==='#'+id,route);}
async function roundtrip(p){await goHome(p);await at(p,'home');await p.getByRole('textbox',{name:'记一笔'}).waitFor();await goNotes(p);await title(p).waitFor();await p.reload();await title(p).waitFor();}
try{
 for(const type of ['plain','todo','timeline'])await run(({plain:'普通便签',todo:'待办',timeline:'时间轴'})[type]+'草稿：切页、刷新、关页后原样恢复',async(p,app,c)=>{
  await p.goto(app.url+'/#notes');await p.getByRole('button',{name:{plain:'新建普通便签',todo:'新建待办事项',timeline:'新建时间轴'}[type],exact:true}).click();await title(p).fill(type+'草稿');await editor(p).evaluate(el=>{el.focus();const r=document.createRange();r.selectNodeContents(el.querySelector('[data-note-text]'));r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);});await p.keyboard.insertText(type+'正文');
  if(type==='todo')await editor(p).getByRole('checkbox').check();if(type==='timeline')await p.getByLabel('事件时间',{exact:true}).fill('2026-10-25T10:30');
  await roundtrip(p);assert.equal(await title(p).inputValue(),type+'草稿');assert.match(await editor(p).innerText(),new RegExp(type+'正文'));
  if(type==='todo')assert.equal(await editor(p).getByRole('checkbox').isChecked(),true);if(type==='timeline')assert.equal(await p.getByLabel('事件时间').inputValue(),'2026-10-25T10:30');
  await p.close();const next=await c.newPage();next.setDefaultTimeout(30000);await next.goto(app.url+'/#notes');await title(next).waitFor();assert.equal(await title(next).inputValue(),type+'草稿');assert.equal((await app.repository.read()).notes.length,3);
 });
 for(const committed of [false,true])await run('保存结果未知（'+(committed?'其实已存':'其实没存')+'）：保留新输入，沿用原 ID，不重复',async(p,app)=>{
  await p.goto(app.url+'/#notes');await p.getByRole('button',{name:'新建普通便签',exact:true}).click();await title(p).fill('原保存');await editor(p).fill('第一版');
  const ids=[];let fail=true;
  await p.route('**/api/workspace',async r=>{if(r.request().method()==='PUT'){ids.push(r.request().postDataJSON().state.notes[0].id);if(fail){if(committed)await r.fetch();return r.fulfill({status:503,json:{error:'合成未知结果'}});}}await r.continue();});
  await p.getByRole('button',{name:'贴上',exact:true}).click();await p.getByRole('button',{name:'返回失败输入',exact:true}).click();await editor(p).fill('第二版待保存');
  await roundtrip(p);assert.match(await editor(p).innerText(),/第二版待保存/);assert.equal(ids.length,1,'恢复只能查询');
  fail=false;await p.getByRole('button',{name:'贴上',exact:true}).click();await editor(p).waitFor({state:'detached'});assert.equal(ids.length,2);assert.equal(ids[0],ids[1]);assert.equal((await app.repository.read()).notes.filter(n=>n.id===ids[0]).length,1);assert.equal((await app.repository.read()).notes.find(n=>n.id===ids[0]).text,'第二版待保存');
 });
 await run('输入法未完成不离开；另一窗口锁住入口，原窗口关掉后接手草稿',async(p,app,c)=>{
  await p.goto(app.url+'/#notes');await p.getByRole('button',{name:'新建普通便签',exact:true}).click();await title(p).fill('原窗草稿');await title(p).dispatchEvent('compositionstart',{data:''});await goHome(p);assert.match(p.url(),/#notes/);await title(p).dispatchEvent('compositionend',{data:'草稿'});
  const second=await c.newPage();await second.goto(app.url+'/#notes');await second.getByText(/这个入口正在另一窗口编辑/).waitFor();assert.equal(await second.getByRole('button',{name:'新建普通便签',exact:true}).isDisabled(),true);
  await p.close();await second.reload();await title(second).waitFor();assert.equal(await title(second).inputValue(),'原窗草稿');
 });
 await run('浏览器存不下时保留输入并留在当前页，恢复后可离开',async(p,app)=>{
  await p.goto(app.url+'/#home');const input=p.getByRole('textbox',{name:'记一笔'});await input.fill('原草稿');await p.evaluate(()=>{window.saveStorage=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.includes('web-draft'))throw Error('quota');return window.saveStorage.call(this,k,v);};});await input.fill('容量不足的新草稿');await goNotes(p);assert.match(p.url(),/#home/);assert.equal(await input.inputValue(),'容量不足的新草稿');await p.evaluate(()=>Storage.prototype.setItem=window.saveStorage);await input.fill('容量恢复后的草稿');await goNotes(p);await goHome(p);await p.waitForFunction(()=>document.querySelector('[aria-label="记一笔"]')?.value==='容量恢复后的草稿');
 });
 await run('图片未存完不离开；存完后随草稿恢复',async(p,app)=>{
  await p.goto(app.url+'/#notes');await p.getByRole('button',{name:'新建普通便签',exact:true}).click();await title(p).fill('图片草稿');await editor(p).fill('图片旁正文');
  const upload=gate();
  await p.route('**/api/note-images',async r=>{await upload.hold();await r.continue();});
  await editor(p).evaluate(el=>{el.focus();const r=document.createRange();r.selectNodeContents(el.querySelector('[data-note-text]'));r.collapse(false);getSelection().removeAllRanges();getSelection().addRange(r);const canvas=document.createElement('canvas');canvas.width=8;canvas.height=8;canvas.getContext('2d').fillRect(0,0,8,8);const bytes=Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0));const data=new DataTransfer();data.items.add(new File([bytes],'synthetic.png',{type:'image/png'}));el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));});
  await upload.started();await goHome(p);assert.match(p.url(),/#notes/);upload.release();await editor(p).locator('img').waitFor();await roundtrip(p);await editor(p).locator('img').waitFor();assert.equal(await editor(p).locator('img').count(),1);assert.equal((await app.repository.read()).notes.length,3);
 });
 await run('失败提示出来后离开再回来：核对原结果期间锁住失败输入',async(p,app)=>{
  await p.goto(app.url+'/#notes');await p.getByRole('button',{name:'新建普通便签',exact:true}).click();await title(p).fill('恢复锁');await editor(p).fill('待核对');let hold=false;const query=gate(),back=p.getByRole('button',{name:'返回失败输入',exact:true});
  await p.route('**/api/workspace',async r=>{if(r.request().method()==='PUT'){await r.fetch();return r.fulfill({status:503,json:{error:'lost'}});}if(r.request().method()==='GET'&&hold){hold=false;await query.hold();}await r.continue();});
  await p.getByRole('button',{name:'贴上',exact:true}).click();await back.click({trial:true});await goHome(p);await at(p,'home');hold=true;await goNotes(p);await query.started();assert.equal(await back.isDisabled(),true);query.release();await back.waitFor({state:'detached'});assert.equal((await app.repository.read()).notes.filter(n=>n.title==='恢复锁').length,1);
 });
 await run('回应没到就离开再回来：核对原结果期间锁住失败输入',async(p,app)=>{
  await p.goto(app.url+'/#notes');await p.getByRole('button',{name:'新建普通便签',exact:true}).click();await title(p).fill('恢复锁');await editor(p).fill('待核对');let hold=false;const reply=gate(),query=gate();
  // 已经写入，但回应还没到就离开页面；回来时先核对原结果。
  await p.route('**/api/workspace',async r=>{if(r.request().method()==='PUT'){await r.fetch();await reply.hold();return r.fulfill({status:503,json:{error:'lost'}}).catch(()=>{});}if(r.request().method()==='GET'&&hold){hold=false;await query.hold();}await r.continue();});
  await p.getByRole('button',{name:'贴上',exact:true}).click();await reply.started();await goHome(p);await at(p,'home');hold=true;await goNotes(p);await query.started();assert.equal(await p.getByRole('button',{name:'返回失败输入',exact:true}).isDisabled(),true);query.release();await p.getByRole('button',{name:'返回失败输入',exact:true}).waitFor({state:'detached'});reply.release();assert.equal((await app.repository.read()).notes.filter(n=>n.title==='恢复锁').length,1);
 });
 await run('首页待核对的输入只核对一次，不清掉后来的草稿',async(p,app)=>{
  await p.goto(app.url+'/#home');await p.getByRole('textbox',{name:'记一笔'}).fill('上次首页输入');let saved=false,failRead=false,hold=false;const query=gate();
  await p.route('**/api/workspace',async r=>{
   if(r.request().method()==='PUT'){await r.fetch();saved=true;failRead=true;return r.fulfill({status:503,json:{error:'lost'}});}
   if(r.request().method()==='GET'&&saved){if(failRead)return r.fulfill({status:503,json:{error:'offline'}});if(hold){hold=false;await query.hold();}}
   await r.continue();
  });
  await p.getByRole('button',{name:'保存随手记',exact:true}).click();await p.getByRole('alert').filter({hasText:'保存结果暂时无法核实'}).waitFor();await goNotes(p);await at(p,'notes');failRead=false;hold=true;await goHome(p);await query.started();assert.equal(await p.getByRole('button',{name:'核对并重试随手记',exact:true}).isDisabled(),true);query.release();await p.getByRole('button',{name:'保存随手记',exact:true}).waitFor();await p.getByRole('textbox',{name:'记一笔'}).fill('之后的新草稿');await goNotes(p);await at(p,'notes');await goHome(p);await p.waitForFunction(()=>document.querySelector('[aria-label="记一笔"]')?.value==='之后的新草稿');assert.equal(await p.getByRole('textbox',{name:'记一笔'}).inputValue(),'之后的新草稿');assert.equal((await app.repository.read()).notes.filter(n=>n.text==='上次首页输入').length,1);
 });
 console.log('PASS 网页草稿 '+results.length+' 个场景');
}finally{await browser.close();}
