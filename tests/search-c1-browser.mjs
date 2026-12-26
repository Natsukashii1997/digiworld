// 搜索结果的精确定位与异常处理：随手记、提示词、收藏各有两条同名内容时打开的是命中的那一条；
// 重复打开、部分来源读取失败后重试、迟到响应不覆盖、点击超时后重试、打开前目标已删除、键盘与三种宽度，全程不访问外部、不触发扫描。
// 焚决和逆向任务包随页面隐藏，不进搜索（DECIDED 2026-12-17）；它们的匹配规则由 search-expanded.test.mjs 核对。
import {mkdir,writeFile} from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {collectionFixture,syntheticNote} from './collection-fixture.mjs';
import {makeAsset} from '../src/store.js';
import {createScroll,addEntry} from '../src/scrolls.js';
import {createSpecimen} from '../src/reverse-recipe.js';
const out=process.env.C1_OUTPUT||'test-results/search-c1';await mkdir(out,{recursive:true});
const app=await collectionFixture(),browser=await chromium.launch();
const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'}),page=await context.newPage();
page.setDefaultTimeout(30000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
const s=await app.repository.read(),made=createScroll([],'访谈方法卷');
s.scrolls=addEntry(made.scrolls,made.scroll.id,'焚决定位620',[],undefined,'焚决条目').scrolls;
s.reverseRecords=[createSpecimen({title:'逆向参照',text:'逆向定位620完整任务内容'})];
const wantedPrompt=makeAsset({type:'Prompt',title:'同名提示词',content:'提问定位620'});
s.assets=[makeAsset({type:'Prompt',title:'同名提示词',content:'第一条基准内容'}),wantedPrompt];
s.notes=[{id:'note-base',title:'同名便签',text:'第一条基准便签',at:'2026-10-22T00:00:00.000Z'},{id:'note-wanted',title:'同名便签',text:'便签定位620',at:'2026-10-21T00:00:00.000Z'}];
const remote=[];page.on('request',r=>{if(!r.url().startsWith(app.url)&&!r.url().startsWith('data:')&&!r.url().startsWith('blob:'))remote.push(r.url());});
const note=syntheticNote(620,{title:'收藏定位620',content:'预算材料完整正文'});
const palette=()=>page.getByRole('dialog',{name:'搜索工作台'}),detail=()=>page.getByRole('dialog',{name:'资产详情',exact:true}),reader=()=>page.locator('.collection-reader');
const result=text=>palette().getByRole('button').filter({hasText:text});
const headings=()=>palette().locator('.nav-heading').allInnerTexts();
async function search(q){if(!await palette().count())await page.keyboard.press('Meta+k');await page.getByLabel('全局搜索').fill(q);await page.locator('.search-results[aria-busy="false"]').waitFor();}
// 浮层关上才算打开成功，再核对详情里是命中的那一条。
async function promptOpened(){await palette().waitFor({state:'detached'});await detail().getByRole('heading',{name:'同名提示词'}).waitFor();assert.equal(await detail().locator('.content-preview').innerText(),'提问定位620');}
async function closeDetail(){await page.keyboard.press('Escape');await detail().waitFor({state:'detached'});}
try{
 await app.repository.write(s);await app.importNote(note);
 await page.goto(app.url+'/#home');await page.getByRole('button',{name:'搜索',exact:true}).waitFor();
 // 三种结果各打开命中的那一条。
 await search('提问定位620');assert.deepEqual(await headings(),['提示词 · 1']);await result('同名提示词').click();await promptOpened();assert.match(page.url(),/#prompts$/);await closeDetail();
 await search('便签定位620');assert.deepEqual(await headings(),['随手记 · 1']);await result('同名便签').click();
 await palette().waitFor({state:'detached'});assert.match(page.url(),/#notes$/);
 await page.waitForFunction(()=>document.activeElement?.closest('[data-note-id]')?.dataset.noteId==='note-wanted');
 await search('收藏定位620');assert.deepEqual(await headings(),['收藏 · 1']);await result('收藏定位620').click();await reader().waitFor();
 await page.screenshot({path:out+'/collection.png',fullPage:true});
 // 隐藏页面的内容搜不到。
 await page.getByRole('dialog',{name:note.title,exact:true}).getByRole('button',{name:'关闭',exact:true}).click();await reader().waitFor({state:'detached'});
 for(const q of ['焚决定位620','逆向定位620']){await search(q);await palette().locator('.search-empty').waitFor();}
 await page.keyboard.press('Escape');console.log('PASS 三种结果精确定位；焚决与逆向任务包搜不到');
 // 收藏页会轮询新内容，之后的轮询不能把关掉的阅读器再打开。
 let polls=0;const countPoll=r=>{if(new URL(r.url()).pathname.startsWith('/api/collection/notes'))polls++;};page.on('requestfinished',countPoll);
 while(polls<2)await page.waitForEvent('requestfinished',{predicate:r=>new URL(r.url()).pathname.startsWith('/api/collection/notes')});page.off('requestfinished',countPoll);
 assert.equal(await reader().count(),0,'轮询不重新打开阅读器');
 await search('收藏定位620');await result('收藏定位620').click();await reader().waitFor();await page.keyboard.press('Escape');await reader().waitFor({state:'detached'});console.log('PASS 同页重复打开与关闭');
 // 一个来源读取失败时明确说失败，不当成没有结果；重试后恢复。
 await page.route('**/api/collection/search?*',r=>r.fulfill({status:503,json:{error:'合成离线'}}));
 await search('不存在620');await palette().getByRole('alert').filter({hasText:'收藏读取失败'}).waitFor();assert.equal(await palette().locator('.search-empty').count(),0);
 await page.unroute('**/api/collection/search?*');await palette().getByRole('button',{name:'重新读取搜索内容'}).click();await page.locator('.search-results[aria-busy="false"]').waitFor();await palette().locator('.search-empty').waitFor();console.log('PASS 来源失败、重试、无结果');
 // 上一次查询的迟到响应不能替换当前结果。
 let release,arrived,answered;const gate=new Promise(resolve=>release=resolve),started=new Promise(resolve=>arrived=resolve),late=new Promise(resolve=>answered=resolve);
 await page.route('**/api/collection/search?*',async r=>{if(new URL(r.request().url()).searchParams.get('q')==='旧查询620'){arrived();await gate;try{await r.fulfill({json:{total:1,hits:[{id:'stale',title:'过期结果620',source:'旧',groupName:'旧',where:'标题'}]}});}catch{}answered();return;}await r.continue();});
 await page.getByLabel('全局搜索').fill('旧查询620');await started;
 // 从放行迟到响应起一直盯着画面：过期结果闪一下也算失败。
 await page.evaluate(()=>{window.__stale=0;new MutationObserver(()=>{if(document.body.textContent.includes('过期结果620'))window.__stale++;}).observe(document.body,{childList:true,subtree:true,characterData:true});});
 await search('收藏定位620');release();await late;await result(note.title).waitFor();
 // 迟到响应送达后再走一次完整查询，给它留出上屏的时间。
 await search('收藏定位');await result(note.title).waitFor();assert.equal(await palette().getByText('过期结果620').count(),0);assert.equal(await page.evaluate(()=>window.__stale),0,'迟到的结果出现过');await page.unroute('**/api/collection/search?*');console.log('PASS 迟到的查询响应被忽略');
 // 点击后读取卡住会在限定时间内提示；取消后的迟到响应不能再跳转。
 await search('提问定位620');let releaseOpen,openDone;const openGate=new Promise(resolve=>releaseOpen=resolve),openLate=new Promise(resolve=>openDone=resolve);
 await page.route('**/api/workspace',async r=>{await openGate;try{await r.continue();}catch{}openDone();});
 await result('同名提示词').click();
 // 12-23 连跑时在这里失败过 1 次，原样循环 225 次没有复现；再失败时把当时的页面一起报出来。
 await palette().getByRole('alert').filter({hasText:'打开前读取超时'}).waitFor({timeout:10000}).catch(async error=>{throw new Error(`${error.message}\n当时的页面：${page.url()}\n${(await palette().allInnerTexts()).join('')||'搜索浮层已关闭'}\n禁用的结果 ${await palette().locator('.search-results button:disabled').count()} 个`);});
 assert.equal(await result('同名提示词').isEnabled(),true);releaseOpen();await openLate;await page.unroute('**/api/workspace');
 await search('提问定位');assert.equal(await palette().count(),1);assert.equal(await detail().count(),0,'迟到响应不打开详情');
 await result('同名提示词').click();await promptOpened();await closeDetail();console.log('PASS 点击超时后可重试');
 // 三种宽度：三组结果都在，不横向裁切，axe 无违规。
 for(const width of [1440,768,390]){
   await page.setViewportSize({width,height:1000});await search('620');
   assert.deepEqual(await headings(),['提示词 · 1','随手记 · 1','收藏 · 1'],String(width));
   const sizes=await palette().evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,doc:document.documentElement.scrollWidth,view:innerWidth}));assert.ok(sizes.scroll<=sizes.width+1&&sizes.doc<=sizes.view+1,JSON.stringify(sizes));
   const axe=await new AxeBuilder({page}).include('[role="dialog"]').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();assert.deepEqual(axe.violations,[]);
   await page.screenshot({path:out+'/search-'+width+'.png',fullPage:true});
 }
 await result('同名提示词').focus();await page.keyboard.press('Enter');await promptOpened();await closeDetail();console.log('PASS 三种宽度、axe、键盘打开');
 // 结果列出后目标才被删除：打开前重新读取，提示已删除，不跳转。
 await page.setViewportSize({width:1440,height:1000});
 const refused=async()=>{await palette().getByRole('alert').filter({hasText:'已删除'}).waitFor();assert.equal(await palette().count(),1);};
 await search('提问定位620');let latest=await app.repository.read();latest.assets.find(a=>a.id===wantedPrompt.id).archived=true;await app.repository.write(latest);
 await result('同名提示词').click();await refused();assert.equal(await detail().count(),0);await page.keyboard.press('Escape');
 await search('便签定位620');latest=await app.repository.read();latest.notes=latest.notes.filter(n=>n.id!=='note-wanted');await app.repository.write(latest);
 await result('同名便签').click();await refused();assert.doesNotMatch(page.url(),/#notes$/);await page.keyboard.press('Escape');
 await search('收藏定位620');await app.api('/notes/'+note.id,undefined,'DELETE');await result(note.title).click();await refused();assert.equal(await reader().count(),0);console.log('PASS 已删除的目标不打开');
 assert.equal(app.calls.projects,0,'搜索不扫描项目');assert.equal(app.calls.agents,0,'搜索不扫描 Agent');assert.deepEqual(remote,[]);assert.deepEqual(errors,[]);
 await writeFile(out+'/checks.json',JSON.stringify({status:'PASS',widths:[1440,768,390],pageErrors:errors,externalRequests:remote,scanCalls:app.calls},null,2));
}catch(e){await page.screenshot({path:out+'/failure.png',fullPage:true});throw e;}finally{await browser.close();await app.close();}
