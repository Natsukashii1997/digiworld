import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {collectionFixture,syntheticNote} from './collection-fixture.mjs';
const app=await collectionFixture(),browser=await chromium.launch(),page=await browser.newPage({reducedMotion:'reduce'});page.setDefaultTimeout(8000);
let posts=0,failRead=false;const ids=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.route('**/api/collection/notes/import',async route=>{posts++;ids.push(route.request().postDataJSON().operationId);await route.fetch();failRead=true;await route.fulfill({status:503,json:{error:'合成丢回包'}});});
await page.route('**/api/collection/desk-workspace',route=>failRead?route.fulfill({status:503,json:{error:'合成回读中断'}}):route.continue());
const note=syntheticNote(602),check=page.getByRole('button',{name:'核对上次收藏',exact:true}),reread=page.getByRole('button',{name:'重新读取分组',exact:true});
// 分组读完「新建分组」才可点；拖入前要等到它，否则收藏结果会因为分组还没读到而不被采用。
const deskReady=()=>page.locator('button[aria-label="新建分组"]:enabled').waitFor();
try{
 await page.goto(app.url+'/#learning');await page.getByText('暂无收藏',{exact:true}).waitFor();await deskReady();
 const transfer=await page.evaluateHandle(value=>{const t=new DataTransfer();t.setData('application/x-kankan-note','KANKAN_NOTE:'+JSON.stringify(value));return t;},note);
 await page.locator('.collection-desk').dispatchEvent('drop',{dataTransfer:transfer});await page.getByText('收藏已保存，内容回读尚未完成。请恢复连接后核对上次收藏。',{exact:false}).waitFor();
 assert.equal(posts,1);assert.equal((await app.readCollection()).notes.length,1);assert.ok(!await page.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.includes('collection-import')).some(([,v])=>v.includes('signature='))));
 // 刷新后分组仍读不到（failRead 一直开着，直到页面确实报出读取失败）：恢复入口在，核对不会拿没读到的分组去覆盖。
 await page.reload();await check.waitFor();await reread.waitFor();await page.locator('.collection-loading').waitFor({state:'detached'});
 failRead=false;await check.click();await page.getByText('收藏已保存，请先处理分组草稿，再核对上次收藏；当前分组未被覆盖。',{exact:false}).waitFor();
 // 这次核对结束后页面自己重读分组；分组读到了再核对同一个操作：收藏出现，没有重复导入。
 await reread.waitFor({state:'detached'});await deskReady();
 await check.click();await check.waitFor({state:'detached'});await page.locator(`[data-note-id="${note.id}"]`).waitFor();
 assert.equal(posts,1);assert.equal(new Set(ids).size,1);assert.equal((await app.readCollection()).notes.length,1);
 assert.deepEqual(errors,[]);console.log('PASS F05 lost response/saved readback failure/reload same operation/no replay');
}finally{await browser.close();await app.close();}
