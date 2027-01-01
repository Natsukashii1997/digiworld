import assert from 'node:assert/strict';
// 旧项目页交出口令前的新鲜度：换卡带、窗口聚焦、重新进页都重读；屏上内容与重读不一致时不复制、不留痕；迟到的旧响应不覆盖新结果。
// 旧项目页（接力口令、收件、装备）只在地址带 ?projects-v16 时挂上；项目空间 12-17 起不在侧栏，用地址进入。
import {chromium} from 'playwright';
import {fixture183,routes183} from './projects-v16-fixture.mjs';
const app=await fixture183(),browser=await chromium.launch(),page=await browser.newPage({permissions:['clipboard-read','clipboard-write'],reducedMotion:'reduce'});
page.setDefaultTimeout(30000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
await routes183(page,app);let calls=0,hold=false,release,held=false;
await page.route('**/api/project-status/inspect',async route=>{calls++;const payload=structuredClone({items:app.data.items});if(hold){hold=false;held=true;await new Promise(r=>release=r);}await route.fulfill({json:payload});});
// 站内换地址（不重新加载），等目标页挂上。
const go=async id=>{await page.evaluate(hash=>{location.hash=hash;},id);await page.locator(`main.page-${id} h1`).waitFor({state:'attached'});};
const writes=()=>page.evaluate(()=>window.writes),logs=async()=>((await app.repository.read()).collabLog||[]).length;
const blocked=()=>card.getByRole('alert').filter({hasText:'项目内容或目录已变化，口令没有复制'});
const card=page.getByRole('article',{name:'项目状态卡：个人 AI 工作台',exact:true});
try{
 await page.goto(app.url+'/?projects-v16#home');await page.locator('main.page-home h1').waitFor({state:'attached'});assert.equal(calls,0,'项目空间隐藏后，首页不读项目状态');
 await go('projects');await page.getByRole('tab',{name:/个人 AI 工作台/}).click();await card.locator('.pj-give').waitFor();
 // 换卡带即重读：回到这盘时屏上是新下一步。
 const first=calls;app.data.items[0].current.fields.next='继续之前的新下一步';await page.getByRole('tab',{name:/银饰作品集/}).click();await page.getByRole('tab',{name:/个人 AI 工作台/}).click();await card.getByText('继续之前的新下一步',{exact:true}).waitFor();assert.ok(calls>first);
 await page.evaluate(()=>{window.writes=0;navigator.clipboard.writeText=async()=>{window.writes++;};});await card.getByLabel('复制后打开',{exact:false}).uncheck();
 // 同编号的新决定、CURRENT 路径变化：复制前重读发现不一致，不复制、不留痕。两次之间先重选伙伴清掉上一次的提示。
 app.data.items[0].current.fields.next='同编号的新决定';await card.locator('.pj-give:enabled').click();await blocked().waitFor();await card.getByText('同编号的新决定',{exact:true}).waitFor();assert.equal(await writes(),0);assert.equal(await logs(),0);
 await card.getByRole('radio',{name:'Codex',exact:true}).click();await blocked().waitFor({state:'detached'});
 app.data.items[0].current.path='docs/CURRENT.md';await card.locator('.pj-give:enabled').click();await blocked().waitFor();assert.equal(await writes(),0);assert.equal(await logs(),0);
 app.data.items[0].current.fields.next='窗口重新聚焦的新决定';await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await card.getByText('窗口重新聚焦的新决定',{exact:true}).waitFor();
 hold=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));for(let i=0;i<500&&!held;i++)await new Promise(r=>setTimeout(r,20));assert.ok(held);app.data.items[0].current.fields.next='后发新请求';await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await card.getByText('后发新请求',{exact:true}).waitFor();const late=page.waitForResponse(r=>r.url().endsWith('/api/project-status/inspect'));release();await (await late).finished();await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));assert.equal(await card.getByText('后发新请求',{exact:true}).count(),1,'迟到的旧响应不覆盖');
 await go('home');app.data.items[0].current.fields.next='重进项目页的新决定';await go('projects');await card.getByText('重进项目页的新决定',{exact:true}).waitFor();
 assert.deepEqual(errors,[]);console.log('PASS 换卡带、聚焦、重进都重读；同编号改内容或改路径时不复制不留痕；迟到响应不覆盖；首页不读项目状态');
}finally{release?.();await browser.close();await app.close();}
