// 1280 以下放不下的几处，现在都不通过。产品只做电脑版，不修，12-25 已登记（DECIDED.md）；断言保留，说明不达标的是哪几处。
// 从原有断言拆出来的：
// 1. 收藏阅读面板（collection-redesign）：320、1024 宽点「删除」出现「取消 / 确认删除」后，关闭按钮应在操作条右上角、各按钮应留在操作条内（10-23 加「孵化」按钮后放不下）。同一状态下分类名、按钮同行等断言能过，仍在原脚本。
// 2. 随手记（ui-v14-batch2）：320 宽时标题右侧「普通便签」「待办事项」两个新建按钮的文字应完整放在按钮里。
// 3. 项目空间（ui-refine351）：名册读不到、且文件路径是一长串没有连字符或中文的字（如系统临时目录）时，提示里的路径不换行，会把整页撑宽。溢出多少随路径变，这里固定用一条合成路径；带连字符的短目录名会换行，不溢出。名册正常时 320 / 375 / 390 / 393 / 430 宽都不溢出，仍在原脚本。
// 新增的，原脚本没有核对过：
// 4. 规则页：390 宽整页横向溢出（11-08 起只按电脑宽度重做）。Agent 页同类问题见 cockpit-narrow-browser.mjs。
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {collectionFixture,syntheticNote} from './collection-fixture.mjs';
import {fixture} from './fixture.mjs';
import {seed} from '../src/store.js';
const ROSTER='/fixture/private/var/folders/19/41dqp8kj55x991m3vjqpxthc0000gn/T/projects.json';
const app=await collectionFixture({}),noRoster=await fixture({discovery:{projectsSpace:{rosterPath:ROSTER}}}),browser=await chromium.launch(),results=[];
const bar=page=>page.locator('.collection-reader-bar').evaluate(n=>{const box=e=>{const b=e.getBoundingClientRect();return{left:b.left,right:b.right,top:b.top};};return{screen:innerWidth,bar:box(n),close:box(n.querySelector('[aria-label="关闭"]')),keys:[...n.querySelectorAll('.collection-key')].map(k=>({name:k.getAttribute('aria-label')||k.textContent,...box(k)}))};});
const fits={
 '关闭按钮在操作条右上角':m=>Math.abs(m.close.right-m.bar.right)<=1&&Math.abs(m.close.top-m.bar.top)<=1,
 '各按钮留在操作条内':m=>m.keys.every(k=>k.left>=m.bar.left-.1&&k.right<=m.bar.right+.1),
};
const overflow=page=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
try{
 const note=syntheticNote(1);await app.importNote(note);
 const desk=await app.api('/desk-workspace');await app.api('/desk-workspace',{workspace:{...desk,groups:[{id:'long',name:'长中文分组名称：用于验证单行省略与完整可访问名',kind:'custom'}],noteGroupMap:{[note.id]:'long'}},expectedRevision:desk.revision},'PUT');
 for(const width of [320,1024]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});page.setDefaultTimeout(10000);await page.goto(app.url+'/#learning');
  await page.locator('.collection-filter button').filter({hasText:'长中文分组名称'}).click();await page.locator('.collection-group[aria-expanded="true"]').waitFor();
  await page.locator(`[data-note-id="${note.id}"]`).click();const dialog=page.getByRole('dialog');await dialog.waitFor();
  const before=await bar(page);for(const [name,ok] of Object.entries(fits))assert.ok(ok(before),`展开确认前 ${width}：${name} `+JSON.stringify(before));
  await dialog.getByRole('button',{name:'删除',exact:true}).click();await dialog.getByRole('button',{name:'确认删除',exact:true}).waitFor();
  const m=await bar(page);for(const [name,ok] of Object.entries(fits))results.push({case:'收藏操作条：'+name,width,pass:ok(m),bar:m.bar,close:m.close});
  await page.close();
 }
 const notes=await browser.newPage({viewport:{width:320,height:900},reducedMotion:'reduce'});await notes.goto(app.url+'/#notes');await notes.locator('.page-heading-action .sn-type-tile').first().waitFor();
 const tiles=await notes.locator('.page-heading-action .sn-type-tile').evaluateAll(es=>es.map(e=>({name:e.innerText,content:e.scrollWidth,box:e.clientWidth})));
 results.push({case:'新建便签按钮',width:320,pass:tiles.length===3&&tiles.every(t=>t.content<=t.box+1),tiles});
 await noRoster.repository.write(seed(),{initialize:true});
 for(const width of [320,375,390,393,430]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});await page.goto(noRoster.url+'/#projects');
  await page.locator('.ps-roster-error').filter({hasText:ROSTER}).waitFor();await page.evaluate(()=>document.fonts.ready);
  const over=await overflow(page);results.push({case:'项目空间名册读不到，整页溢出',width,pass:over<=0,overflow:over});await page.close();
 }
 const rules=await browser.newPage({viewport:{width:390,height:900},reducedMotion:'reduce'});await rules.goto(app.url+'/#rules');await rules.locator('main.page-rules h2').first().waitFor();await rules.waitForFunction(()=>!document.querySelector('main .reading')&&document.fonts.status==='loaded');
 const over=await overflow(rules);results.push({case:'规则页整页溢出（新增）',width:390,pass:over<=0,overflow:over});
}finally{await browser.close();await app.close();await noRoster.close();}
console.log(JSON.stringify(results,null,1));if(results.some(r=>!r.pass))process.exitCode=1;
