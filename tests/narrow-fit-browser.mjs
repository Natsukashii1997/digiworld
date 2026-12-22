// 窄屏放不下的三处，现在都不通过，等产品处理后再进基线（拆自 collection-redesign、ui-v14-batch2 与 ui-refine351，其余宽度仍在原脚本核对）：
// 1. 收藏阅读面板：320、1024 宽点「删除」出现「取消 / 确认删除」后，各按钮应留在操作条内、关闭按钮在右上角（10-23 加「孵化」按钮后放不下）。
// 2. 随手记：320 宽时标题右侧「普通便签」「待办事项」两个新建按钮的文字应完整放在按钮里。
// 3. 项目空间、规则两页：390 宽时整页不应横向溢出（10-29、11-08 起只按电脑宽度重做，侧栏已隐藏）；Agent 页见 cockpit-narrow-browser.mjs。
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {collectionFixture,syntheticNote} from './collection-fixture.mjs';
const app=await collectionFixture({}),browser=await chromium.launch(),results=[];
const bar=page=>page.locator('.collection-reader-bar').evaluate(n=>{const box=e=>{const b=e.getBoundingClientRect();return{left:b.left,right:b.right,top:b.top};};return{screen:innerWidth,bar:box(n),close:box(n.querySelector('[aria-label="关闭"]')),keys:[...n.querySelectorAll('.collection-key')].map(k=>({name:k.getAttribute('aria-label')||k.textContent,...box(k)}))};});
function check(m){
 const note=JSON.stringify(m);
 assert.ok(m.keys.every(k=>k.right<=m.screen),'按钮都在屏幕内 '+note);
 assert.ok(m.keys.every(k=>k.left>=m.bar.left-.1&&k.right<=m.bar.right+.1),'按钮都在操作条内 '+note);
 assert.ok(Math.abs(m.close.right-m.bar.right)<=1&&Math.abs(m.close.top-m.bar.top)<=1,'关闭按钮在右上角 '+note);
}
try{
 const note=syntheticNote(1);await app.importNote(note);
 const desk=await app.api('/desk-workspace');await app.api('/desk-workspace',{workspace:{...desk,groups:[{id:'long',name:'长中文分组名称：用于验证单行省略与完整可访问名',kind:'custom'}],noteGroupMap:{[note.id]:'long'}},expectedRevision:desk.revision},'PUT');
 for(const width of [320,1024]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});page.setDefaultTimeout(10000);await page.goto(app.url+'/#learning');
  await page.locator('.collection-filter button').filter({hasText:'长中文分组名称'}).click();await page.locator('.collection-group[aria-expanded="true"]').waitFor();
  await page.locator(`[data-note-id="${note.id}"]`).click();const dialog=page.getByRole('dialog');await dialog.waitFor();check(await bar(page));
  await dialog.getByRole('button',{name:'删除',exact:true}).click();await dialog.getByRole('button',{name:'确认删除',exact:true}).waitFor();
  try{check(await bar(page));results.push({case:'收藏操作条',width,pass:true});}catch(error){results.push({case:'收藏操作条',width,pass:false,error:error.message});}
  await page.close();
 }
 const notes=await browser.newPage({viewport:{width:320,height:900},reducedMotion:'reduce'});await notes.goto(app.url+'/#notes');await notes.locator('.page-heading-action .sn-type-tile').first().waitFor();
 const tiles=await notes.locator('.page-heading-action .sn-type-tile').evaluateAll(es=>es.map(e=>({name:e.innerText,content:e.scrollWidth,box:e.clientWidth})));
 results.push({case:'新建便签按钮',width:320,pass:tiles.length===3&&tiles.every(t=>t.content<=t.box+1),tiles});
 for(const route of ['projects','rules']){
  const page=await browser.newPage({viewport:{width:390,height:900},reducedMotion:'reduce'});await page.goto(app.url+'/#'+route);await page.locator(`main.page-${route} h1`).first().waitFor();await page.waitForFunction(()=>!document.querySelector('main .reading'));
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);results.push({case:'整页溢出 '+route,width:390,pass:overflow<=0,overflow});await page.close();
 }
}finally{await browser.close();await app.close();}
console.log(JSON.stringify(results,null,1));if(results.some(r=>!r.pass))process.exitCode=1;
