// 扫描线与传送动效（时长与曲线见 docs/design/motion.md「已定专属时长」）：切页、悬停、面板、读取完成、保存成功五个时刻；减少动态效果时不播；失败不报成功。
// 读取用收藏页「插件」面板与收藏列表的真实组件，接口回应由脚本控制；浏览器禁止外连，全程录像。
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {collectionFixture,syntheticNote} from './collection-fixture.mjs';
import {enterNew175,replace175,post175} from './notes-editor-helpers175.mjs';
const out=process.env.GUIJI_TEST_RESULTS||'test-results/continuous362-motion';await mkdir(out,{recursive:true});
const app=await collectionFixture(),browser=await chromium.launch(),errors=[],report=[];
await app.importNote(syntheticNote(1));
let context,page;
// 扫描区出现的那一刻就在页面里记下时长、曲线、尺寸，不靠脚本赶在动画结束前去量。
function record(){
 window.scans=[];window.frames=0;window.bits=0;window.bitsEnd=0;window.caught=0;
 addEventListener('guiji:data-caught',()=>window.caught++);
 const measure=el=>{const line=getComputedStyle(el.querySelector('.scan-line')),tail=getComputedStyle(el.querySelector('.scan-tail'));return{kind:el.dataset.scanKind,line:parseFloat(line.height),tail:parseFloat(tail.height),color:getComputedStyle(el).getPropertyValue('--scan-color').trim(),
  timings:el.getAnimations({subtree:true}).map(a=>{const t=a.effect.getTiming();return{duration:t.duration,delay:t.delay,easing:t.easing,properties:Object.keys(a.effect.getKeyframes()[0]).filter(k=>!['offset','easing','composite','computedOffset'].includes(k))};})};};
 new MutationObserver(records=>{for(const r of records)for(const el of r.addedNodes){if(el.nodeType!==1)continue;if(el.dataset.scanKind)window.scans.push(measure(el));if(el.classList.contains('scan-frame')){window.frames++;window.panelText=document.querySelector('[role=dialog]')?.innerText||'';}if(el.classList.contains('data-bit')){window.bits++;for(const a of el.getAnimations())window.bitsEnd=Math.max(window.bitsEnd,performance.now()+a.effect.getComputedTiming().endTime);}}}).observe(document,{childList:true,subtree:true});
}
const DECOR='.scan-surface,.scan-frame,.data-bit';
const count=kind=>page.evaluate(kind=>window.scans.filter(s=>s.kind===kind).length,kind);
const idle=()=>page.waitForFunction(sel=>!document.querySelector(sel),DECOR);
// 「不应发生」的断言要给够时间：延后触发的重播在这段时间里会露出来，不能只看装饰消失的那一刻。
const watch=ms=>page.waitForTimeout(ms);
async function open(name,route,reduced='no-preference',width=1440){
 context=await browser.newContext({viewport:{width,height:900},reducedMotion:reduced,permissions:['clipboard-read','clipboard-write'],recordVideo:{dir:join(out,'raw-video'),size:{width:1440,height:900}}});
 page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(record);
 await page.route('**/*',r=>{assert.equal(new URL(r.request().url()).origin,new URL(app.url).origin,'禁止外连');return r.continue();});
 await page.goto(app.url+'/#'+route);await page.locator('main h1').waitFor();await watch(700);await idle();page.videoName=name;
}
async function close(){const video=page.video(),name=page.videoName;await context.close();await video.saveAs(join(out,name+'.webm'));context=null;}
// 等第 n 道（从 1 数）某类扫描出现，核对时长、延迟、曲线、只动 transform / opacity / clip-path、线宽和拖尾。
async function scanned(kind,n,duration,delay=0){
 await page.waitForFunction(([kind,n])=>window.scans.filter(s=>s.kind===kind).length>=n,[kind,n]);
 const s=await page.evaluate(([kind,n])=>window.scans.filter(s=>s.kind===kind)[n-1],[kind,n]);
 assert.ok(s.timings.length>=2,kind+' 有扫描动画');
 for(const t of s.timings){assert.deepEqual([t.duration,t.delay,t.easing],[duration,delay,'cubic-bezier(0.4, 0, 0.6, 1)'],kind);assert.ok(t.properties.every(k=>['transform','opacity','clipPath'].includes(k)),kind+' 只动 transform / opacity / clip-path');}
 if(kind!=='hover')assert.deepEqual([s.line,s.tail],[2,60],kind+' 线宽与拖尾');
 report.push(s);return s;
}
// 设置页开机自检：正在逐行出结果 / 已出结论。
const verdict=running=>page.waitForFunction(running=>(document.querySelector('.st-verdict')?.textContent==='自检中…')===running,running);
const nav=name=>page.locator('.nav').getByRole('button',{name}).first();
const prompt=()=>page.getByRole('button',{name:/查看 把模糊想法/});
const copy=()=>page.getByRole('button',{name:'复制全文',exact:true}).click();
// 复制后还在记一次使用时，抽屉按 Esc 不关；等「复制全文」重新可点再关。
const closeDrawer=async()=>{await page.getByRole('button',{name:'复制全文',exact:true}).click({trial:true});await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'detached'});};
const release=()=>{let open;const gate=new Promise(done=>{open=done;});return{gate,open};};
try{
 await open('01-route','notes');let before=await count('route');
 await nav(/^提示词/).click();await scanned('route',before+1,440);await idle();
 await nav(/^设置/).click();await page.getByRole('button',{name:'重新自检',exact:true}).waitFor();await scanned('route',before+2,440);await idle();await verdict(false);
 await page.getByRole('button',{name:'重新自检',exact:true}).click();await verdict(true);await verdict(false);await idle();await watch(250);
 assert.equal(await count('route'),before+2,'页内重新自检不触发切页扫描');
 assert.equal(await page.locator('.save-dot').evaluate(el=>getComputedStyle(el).animationName),'none','保存状态灯空闲时不动');
 assert.equal(await page.locator('.topbar-search').evaluate(el=>getComputedStyle(el,'::after').animationName),'none');await close();

 // 资产卡上的液晶封面 2026-11-19 改版时去掉（9acb852），详情抽屉里的封面仍在。
 await open('02-hover','prompts');await prompt().click();await scanned('panel',1,380,300);await idle();const cover=page.locator('[role=dialog] .cover.lcd');
 await cover.hover();await scanned('hover',1,520,60);await idle();
 // 在封面里再移动、停留都不重放；移开再进来才放第二次。
 const box=await cover.boundingBox();await page.mouse.move(box.x+box.width/2+8,box.y+box.height/2);await page.mouse.move(box.x+box.width/2,box.y+box.height/2+8);
 await watch(1350);assert.equal(await count('hover'),1,'停留不重放');
 await page.mouse.move(500,300);await cover.hover();await scanned('hover',2,520,60);await idle();await close();

 await open('03-panel','prompts');
 await prompt().click();await page.getByRole('dialog').waitFor();await scanned('panel',1,380,300);
 assert.equal(await page.evaluate(()=>window.frames),1,'描边从触发按钮飞来');assert.match(await page.evaluate(()=>window.panelText),/把模糊想法/,'描边飞行时内容已渲染');
 await idle();await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'detached'});
 await page.locator('.topbar-search').click();await page.getByRole('dialog').waitFor();await scanned('panel',2,380,300);await idle();await close();

 // 读取：切页后的首次读取只显示内容；之后亲手触发的读取完成才扫一次；读取失败不扫。
 await open('04-read','prompts');const first=release();
 const slowDesk=async r=>{await first.gate;await r.continue();};await page.route('**/api/collection/desk-workspace',slowDesk);
 await nav(/^个人收藏/).click();const reading=page.locator('main .reading:not(.reading-mini)');await reading.waitFor();
 assert.equal(await reading.locator('.reading-dot').count(),200);assert.equal(await reading.locator('.reading-label').innerText(),'READING · 读取中');assert.equal(await reading.locator('.reading-col').first().evaluate(el=>getComputedStyle(el).animationDuration),'0.9s');
 await watch(1100);await idle();first.open();await page.locator('.collection-canvas [data-note-id]').first().waitFor();await page.unroute('**/api/collection/desk-workspace',slowDesk);
 await watch(550);assert.equal(await count('read'),0,'切页后的慢首读只显示内容，不补第二道线');
 const setup=page.getByRole('dialog',{name:'浏览器插件',exact:true});
 for(const ok of [false,true]){
  const reply=release(),handler=async r=>{await reply.gate;return ok?r.continue():r.fulfill({status:503,json:{error:'合成插件状态读取失败'}});};
  await page.route('**/api/collection/setup',handler);
  await page.getByRole('button',{name:'插件',exact:true}).click();await setup.locator('.reading').waitFor();await idle();reply.open();
  if(ok){await scanned('read',1,420);await setup.getByText('插件状态未读取').waitFor({state:'detached'});}
  else{await setup.getByText('合成插件状态读取失败').waitFor();await watch(500);assert.equal(await count('read'),0,'读取失败不扫描');}
  await idle();await page.unroute('**/api/collection/setup',handler);await setup.getByRole('button',{name:'关闭',exact:true}).click();await setup.waitFor({state:'detached'});
 }
 await watch(550);assert.equal(await count('read'),1,'读取完成只扫一次');await close();

 await open('05-success','prompts');await prompt().click();await page.getByRole('dialog').waitFor();await scanned('panel',1,380,300);await idle();
 await copy();const success=await scanned('success',1,260);assert.equal(success.color,'#a6e36e');assert.ok(await page.evaluate(()=>window.bits)>0,'复制后数据像素飞向伙伴');await page.waitForFunction(()=>window.caught===1);await idle();await closeDrawer();
 await nav(/^随手记/).click();await page.locator('.notes-v16').waitFor();await enterNew175(page);await replace175(page,'合成扫描线保存验证');await post175(page);
 await page.waitForFunction(()=>window.caught>=2);await watch(1300);await idle();assert.equal(await page.evaluate(()=>window.caught),2,'一次确认保存只飞一次');assert.ok((await app.repository.read()).notes.some(n=>n.text==='合成扫描线保存验证'));await close();

 await open('06-reduced-390','prompts','reduce',390);await prompt().click();await copy();await page.waitForFunction(()=>window.caught===1);
 assert.deepEqual(await page.evaluate(()=>[window.scans.length,window.frames,window.bits]),[0,0,0],'390 宽减少动态效果时也没有任何装饰');await close();
 await open('06-reduced','prompts','reduce');await prompt().click();await copy();await page.waitForFunction(()=>window.caught===1);
 assert.deepEqual(await page.evaluate(()=>[window.scans.length,window.frames,window.bits]),[0,0,0],'减少动态效果时没有任何扫描线、描边、像素');
 await page.screenshot({path:join(out,'reduced-1440.png'),fullPage:true});await closeDrawer();
 // 运行中切换：已经在播的装饰立刻清掉。
 await page.emulateMedia({reducedMotion:'no-preference'});await prompt().click();await scanned('panel',1,380,300);await idle();
 // 装饰约 1 秒会自己播完，所以在页面里、系统设置变化的那一刻起量：80 毫秒后装饰本来还没播完，却必须一个不剩。机器太忙、量的时候已经到了自己播完的时间，这次不算，再来一次。
 let switched,copies=1;
 for(let i=0;i<8&&!switched?.early;i++){
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.evaluate(sel=>{window.switched=null;matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',()=>{
   setTimeout(()=>{window.switched={early:performance.now()<window.bitsEnd-50,remaining:document.querySelectorAll(sel).length};},80);
  },{once:true});},DECOR);
  await copy();copies++;await page.locator('.data-bit').first().waitFor({state:'attached'});await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>window.switched);switched=await page.evaluate(()=>window.switched);await page.waitForFunction(n=>window.caught===n,copies);
 }
 assert.deepEqual(switched,{early:true,remaining:0},'运行中切到减少动态效果，正在播的装饰 80 毫秒内清掉');
 await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('合成剪贴板拒绝');}}}));
 await copy();await page.getByText(/无法访问剪贴板/).first().waitFor();await watch(250);assert.equal(await page.evaluate(()=>window.caught),copies,'复制失败不报成功');await close();
 assert.deepEqual(errors,[]);await writeFile(join(out,'report.json'),JSON.stringify({report,errors},null,2));console.log('PASS 扫描线：切页 440、悬停 520、面板 300+380、读取完成 420、复制成功 260；首读与失败不扫；保存只飞一次；减少动态效果不播、运行中切换立刻清掉；复制失败不报成功');
}finally{await context?.close();await browser.close();await app.close();}
