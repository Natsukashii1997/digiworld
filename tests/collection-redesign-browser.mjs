// 个人收藏：各宽度下的工具栏、分组铭牌、阅读面板、搜索空状态，进场与收录动效只播一次；图片来自隔离的合成素材。
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {collectionFixture,syntheticNote} from './collection-fixture.mjs';
const out=process.env.GUIJI_TEST_RESULTS || 'test-results/collection-redesign';await mkdir(out,{recursive:true});
const bytes=await readFile(new URL('./collection-assets/upstream-reference.jpg',import.meta.url));
const app=await collectionFixture({fetchImpl:async url=>{if(String(url).includes('partial'))throw new Error('合成图片保存失败');return new Response(bytes,{headers:{'content-type':'image/jpeg'}});}}),browser=await chromium.launch();
const widths=[320,375,390,430,1024,1280,1440],errors=[],records=[];
async function until(check){for(let i=0;i<300;i++){if(await check())return;await new Promise(r=>setTimeout(r,50));}throw new Error('界面没有到达预期状态：'+check);}
// dropOnArrive：第一张卡片开始进场的同一刻，把这条收藏拖进画布。
async function open(width,motion='reduce',workspaceDelay=0,dropOnArrive=null){
 const context=await browser.newContext({viewport:{width,height:900},reducedMotion:motion,permissions:['clipboard-read','clipboard-write']});const page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{window.collectionAnimations=[];document.addEventListener('animationstart',event=>{if(event.animationName.startsWith('collection-'))window.collectionAnimations.push({name:event.animationName,id:event.target.closest('[data-note-id]')?.dataset.noteId,at:performance.now()});},true);});
 if(dropOnArrive)await page.addInitScript(note=>{const drop=event=>{if(event.animationName!=='collection-arrive')return;document.removeEventListener('animationstart',drop,true);const t=new DataTransfer();t.setData('application/x-kankan-note','KANKAN_NOTE:'+JSON.stringify(note));document.querySelector('.collection-desk').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:t}));window.droppedEarly=true;};document.addEventListener('animationstart',drop,true);},dropOnArrive);
 await page.route('**/*',async route=>{const url=new URL(route.request().url());assert.equal(url.origin,app.url);if(workspaceDelay && url.pathname.endsWith('/desk-workspace') && route.request().method()==='GET')await new Promise(r=>setTimeout(r,workspaceDelay));return route.continue();});await page.goto(app.url+'/#learning');await page.locator('.collection-canvas').waitFor();return page;
}
// 分组读完、位移过渡都停下再量位置；持续呼吸的装饰动画不算。
async function still(page){await page.waitForFunction(()=>document.getAnimations().every(a=>a.playState!=='running'||a.effect?.getComputedTiming().iterations===Infinity));}
// 「不应发生」的断言要给够时间：延后触发的重播在这段时间里会露出来，不能只看动画停下的那一刻。
const watch=(page,ms)=>page.waitForTimeout(ms);
async function axe(page,state){const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();assert.deepEqual(result.violations.map(v=>({state,id:v.id,targets:v.nodes.map(n=>n.target)})),[]);}
async function geometry(page,state){
 const result=await page.locator('.collection-module').evaluate((root,state)=>{
  const badControls=[...root.querySelectorAll('button,input,a[href],[role="button"]')].filter(n=>n.getClientRects().length && !n.closest('[inert]')).flatMap(n=>{const b=n.getBoundingClientRect();return b.width<43.9||b.height<43.9?[{name:n.getAttribute('aria-label')||n.textContent.trim(),width:b.width,height:b.height}]:[];});
  // Explicitly horizontal chips and thumbnail strips are scrollports, not page overflow.
  const badElements=[...root.querySelectorAll('*')].filter(n=>n.getClientRects().length && !n.closest('.filter-tabs-row,.collection-thumbnails,[aria-hidden="true"]')).flatMap(n=>{const b=n.getBoundingClientRect();return b.left<-.5||b.right>innerWidth+.5?[{tag:n.tagName,class:n.className,left:b.left,right:b.right}]:[];});
  const desk=root.querySelector('.collection-desk'),canvas=root.querySelector('.collection-canvas'),d=desk.getBoundingClientRect(),c=canvas.getBoundingClientRect();
  const cutCards=[...root.querySelectorAll('.collection-card-position,.collection-group-controls')].filter(n=>n.getBoundingClientRect().bottom>c.bottom+.5).map(n=>n.className);
  return {state,width:innerWidth,pageOverflow:document.documentElement.scrollWidth-innerWidth,badControls,badElements,cutCards,deskScroll:getComputedStyle(desk).overflowY,deskBottom:d.bottom,canvasBottom:c.bottom};
 },state);
 assert.equal(result.pageOverflow,0,state+' page overflow');assert.deepEqual(result.badControls,[],state+' 44px');assert.deepEqual(result.badElements,[],state+' element overflow');assert.deepEqual(result.cutCards,[],state+' canvas bottom');assert.equal(result.deskScroll,'visible',state+' page should own vertical scrolling');assert.ok(result.canvasBottom<=result.deskBottom+.5);records.push(result);
}
async function readerBarChecks(page,width,confirm=false){
 const r=await page.locator('.collection-reader-bar').evaluate(bar=>{
  const rect=n=>{const b=n.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,height:b.height,cy:b.top+b.height/2};};
  const category=bar.querySelector('.collection-reader-category'),cs=getComputedStyle(category),close=bar.querySelector('[aria-label="关闭"]');
  return {width:innerWidth,confirm:!!bar.querySelector('.collection-delete-confirm'),bar:rect(bar),category:{...rect(category),text:category.textContent,title:category.title,client:category.clientWidth,scroll:category.scrollWidth,nowrap:cs.whiteSpace,overflow:cs.overflow,textOverflow:cs.textOverflow,lineHeight:parseFloat(cs.lineHeight),padding:parseFloat(cs.paddingTop)+parseFloat(cs.paddingBottom)+2},close:rect(close),keys:[...bar.querySelectorAll('.collection-key')].map(rect)};
 });
 assert.equal(r.category.title,r.category.text,'R1 full category title');assert.match(r.category.text,/长中文分组名称/);
 assert.equal(r.category.nowrap,'nowrap');assert.equal(r.category.overflow,'hidden');assert.equal(r.category.textOverflow,'ellipsis');assert.ok(r.category.scroll>r.category.client,'R1 long category is actually truncated');
 assert.ok(r.category.height<=r.category.lineHeight+r.category.padding+.1,'R1 category stays on one line');
 assert.ok(Math.max(...r.keys.map(k=>k.cy))-Math.min(...r.keys.map(k=>k.cy))<=1,'R1 reader actions remain on one line');
 // 320 和 1024 宽时，「确认删除」展开后这两条放不下（10-23 加「孵化」之后），断言在 narrow-fit-browser.mjs；上面几条仍在这里核对。
 if(!(confirm&&(width===320||width===1024))){
 assert.ok(Math.abs(r.close.right-r.bar.right)<=1 && Math.abs(r.close.top-r.bar.top)<=1,'R1 close remains at top right');
 assert.ok(r.keys.every(k=>k.left>=r.bar.left-.1&&k.right<=r.bar.right+.1),'R1 actions fit the bar');
 }
 assert.equal(r.confirm,confirm,'确认删除是否展开');records.push({state:'reader-bar',...r});
 if(!confirm){await page.getByRole('dialog').getByRole('button',{name:'删除',exact:true}).click();await readerBarChecks(page,width,true);await page.getByRole('dialog').getByRole('button',{name:'取消',exact:true}).click();}
}
async function railSnapshot(page){return page.locator('.collection-toolbar').evaluate(rail=>{
 const rect=n=>{const b=n.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height,cy:b.top+b.height/2};};
 return {width:innerWidth,rail:rect(rail),input:rect(rail.querySelector('.collection-search input')),keys:[...rail.querySelectorAll('.collection-toolbar-tools button')].map(rect)};
});}
async function searchRailChecks(page,before){
 const r=await railSnapshot(page);assert.equal(await page.locator('.collection-search-count[role="status"]').count(),1);
 if(r.width>=781){assert.ok(Math.max(r.input.cy,...r.keys.map(k=>k.cy))-Math.min(r.input.cy,...r.keys.map(k=>k.cy))<=1,'R2 search and keycap centers align within 1px');assert.ok(Math.abs(r.rail.height-before.rail.height)<=.1,'R2 search must not change rail height');}
 assert.ok(r.keys.every(k=>k.width>=43.9&&k.height>=43.9&&k.left>=r.rail.left&&k.right<=r.rail.right),'R2 mobile icon keys retain their size and room');records.push({state:'search-rail',before,...r});
}
async function groupLabelChecks(page,state='default'){
 const result=await page.locator('.collection-canvas').evaluate((canvas,state)=>[...canvas.querySelectorAll('.collection-group')].map(group=>{
  const bar=group.closest('.collection-group-controls').getBoundingClientRect(),name=group.querySelector('.collection-group-name');
  const cards=[...canvas.querySelectorAll('.collection-card-position')].filter(n=>n.dataset.noteId);
  // The isolated fixture assigns notes 1-8 to group 0, 9-13 to groups 1-5.
  const index=Number(group.dataset.groupId.split('-').at(-1)),ids=index===0?Array.from({length:8},(_,i)=>String(i+1).padStart(24,'0')):index<=5?[String(index+8).padStart(24,'0')]:[];
  const bottoms=cards.filter(n=>ids.includes(n.dataset.noteId)).map(n=>n.getBoundingClientRect().bottom);
  return {name:name.textContent,title:name.title,client:name.clientWidth,scroll:name.scrollWidth,barTop:bar.top,lastCardBottom:bottoms.length?Math.max(...bottoms):null,overlaps:state==='default'?cards.filter(n=>{const b=n.getBoundingClientRect();return b.left<bar.right && b.right>bar.left && b.top<bar.bottom && b.bottom>bar.top;}).map(n=>n.dataset.noteId):[]};
 }),state);
 assert.ok(result.every(r=>r.title===r.name),'R3 full group name is available');assert.ok(result.every(r=>r.lastCardBottom===null||r.barTop>=r.lastCardBottom+4),'375 bottom plates leave clear space below post contents');
 assert.ok(result.every(r=>r.overlaps.length===0),'R3 default labels do not cover another row or loose posts');
 if(state==='default')assert.ok(result.every(r=>r.lastCardBottom===null||r.barTop-r.lastCardBottom<=12),'375 bottom plates follow their own stack');
 const regular=result.find(r=>r.name==='分组 2');assert.ok(regular.scroll<=regular.client,'R3 ordinary group names are fully visible');records.push({state:'group-labels-'+state,width:await page.evaluate(()=>innerWidth),groups:result});
}
async function shot(page,state,width){await page.screenshot({path:join(out,`${state}-${width}.png`),fullPage:!['reader','extension','help'].includes(state)});}
async function dialogChecks(page,state,width){
 const dialog=page.getByRole('dialog');await dialog.waitFor();await still(page);assert.ok(await dialog.evaluate(n=>n.contains(document.activeElement)));await geometry(page,state);await axe(page,state);await shot(page,state,width);
 const controls=dialog.locator('button:visible,a[href]:visible,input:visible,[tabindex="0"]:visible');await controls.first().focus();await page.keyboard.press('Shift+Tab');assert.ok(await controls.last().evaluate(n=>n===document.activeElement));await page.keyboard.press('Tab');assert.ok(await controls.first().evaluate(n=>n===document.activeElement));await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
}
try{
 for(const width of [1440,390]){const page=await open(width);await page.getByText('暂无收藏',{exact:true}).waitFor();await geometry(page,'empty');await axe(page,'empty');await shot(page,'empty',width);await page.getByRole('button',{name:'配置插件',exact:true}).click();await dialogChecks(page,'extension',width);await page.context().close();}
 for(let i=1;i<=14;i++)await app.importNote(syntheticNote(i,{title:i===1?'长中文标题：收藏条目保留两行，正文和分组的名字很长也能在窄屏清楚阅读':`工作流收藏 ${i}`,imageUrls:Array.from({length:11},(_,j)=>`https://image.xhscdn.com/ui-${i}-${j}.jpg`)}));
 const d=await app.api('/desk-workspace'),groups=Array.from({length:12},(_,i)=>({id:`ui-group-${i}`,name:i===0?'长中文分组名称：用于验证单行省略与完整可访问名':`分组 ${i+1}`,kind:'custom'}));
 await app.api('/desk-workspace',{workspace:{...d,groups,noteGroupMap:Object.fromEntries([1,2,3,4,5,6,7,8,9,10,11,12,13,14].map(i=>[syntheticNote(i).id,i===14?'loose':i<=8?groups[0].id:groups[i-8].id]))},expectedRevision:d.revision},'PUT');
 for(const width of widths){
  const page=await open(width);await until(async()=>await page.locator('.collection-paper').count()===14&&await page.locator('.collection-group').count()===12);await still(page);await geometry(page,'default');await groupLabelChecks(page);await axe(page,'default');await shot(page,'default',width);
  assert.equal(await page.getByRole('heading',{name:'收藏',level:1}).count(),1);assert.equal(await page.getByRole('button',{name:'插件',exact:true}).count(),1);assert.ok(await page.getByRole('button',{name:'新建分组',exact:true}).evaluate(n=>!!n.closest('.collection-toolbar')));
  const lateGroup=page.locator(`.collection-group[data-group-id="${groups.at(-1).id}"]`);
  await lateGroup.click();
  await until(async()=>await lateGroup.getAttribute('aria-expanded')==='true');
  const selectedVisible=await page.locator('.collection-filter').evaluate(rail=>{
   const chip=rail.querySelector('[aria-pressed="true"]'),b=chip.getBoundingClientRect(),r=rail.getBoundingClientRect();
   return b.left>=r.left-1&&b.right<=r.right+1;
  });
  assert.ok(selectedVisible,'从画布展开靠后的分组后，选中筹码完整可见');
  await lateGroup.click();
  const chip=page.locator('.collection-filter button').filter({hasText:groups[0].name});await chip.click();await until(async()=>await page.locator('.collection-group').first().getAttribute('aria-expanded')==='true');assert.equal(await chip.getAttribute('aria-pressed'),'true');
  await until(async()=>await page.locator('.collection-group').first().evaluate(n=>{const b=n.getBoundingClientRect(),rail=document.querySelector('.collection-toolbar').getBoundingClientRect();return b.top>=rail.bottom;}));await still(page);
  assert.ok(await page.locator('.collection-group').first().evaluate(n=>{const b=n.getBoundingClientRect(),rail=document.querySelector('.collection-toolbar').getBoundingClientRect();return b.top>=rail.bottom;}),'点筹码滚动后，目标分组不会被工具栏挡住');
  await geometry(page,'expanded');await groupLabelChecks(page,'expanded');await axe(page,'expanded');await shot(page,'expanded',width);
  await page.locator('.collection-group').first().click();assert.equal(await chip.getAttribute('aria-pressed'),'false');await chip.click();
  const card=page.locator(`[data-note-id="${syntheticNote(1).id}"]`);await card.click();const dialog=page.getByRole('dialog');await dialog.waitFor();await still(page);await readerBarChecks(page,width);
  const thumbStrip=dialog.locator('.collection-thumbnails');assert.ok(await thumbStrip.evaluate(n=>{const b=n.getBoundingClientRect(),d=n.closest('[role="dialog"]').getBoundingClientRect();return b.left>=d.left&&b.right<=d.right&&b.top>=d.top&&b.bottom<=d.bottom;}));
  for(const index of [0,10,5]){const thumb=dialog.getByRole('button',{name:`查看第 ${index+1} 张图片`,exact:true});await thumb.click();assert.equal(await thumb.getAttribute('aria-pressed'),'true');assert.ok(await thumb.evaluate(n=>{const b=n.getBoundingClientRect(),d=n.closest('[role="dialog"]').getBoundingClientRect();return b.left>=d.left&&b.right<=d.right&&b.top>=d.top&&b.bottom<=d.bottom;}));}
  const skip=page.locator('.skip-link');assert.ok(await skip.evaluate(n=>n!==document.activeElement&&n.getBoundingClientRect().bottom<0),'skip link remains outside viewport');
  assert.equal(await dialog.getByRole('radio',{name:'内容文稿',exact:true}).getAttribute('aria-checked'),'true');assert.equal(await dialog.getByRole('radio',{name:/^(正文|图片文字)$/}).count(),0);await dialog.locator('.collection-reader-body').getByText('图片识别：独有关键词像素收藏',{exact:false}).first().waitFor();assert.equal(await dialog.locator('.collection-content-page-label').first().innerText(),'P2');await dialog.getByRole('button',{name:'P3：在左侧查看这张图片'}).click();assert.equal((await dialog.locator('.collection-image-page').innerText()).replace(/\s/g,''),'03/11','点页码切到对应图片');await dialogChecks(page,'reader',width);assert.ok(await card.evaluate(n=>n===document.activeElement));
  for(const [name,state] of [['插件','extension'],['这页怎么用','help']]){const trigger=page.getByRole('button',{name,exact:true});await trigger.click();await dialogChecks(page,state,width);assert.ok(await trigger.evaluate(n=>n===document.activeElement));}
  const railBefore=await railSnapshot(page);await page.getByLabel('搜索收藏').fill('NO_MATCH_'+width);await page.getByRole('heading',{name:`没找到「NO_MATCH_${width}」`}).waitFor();await geometry(page,'search-empty');await searchRailChecks(page,railBefore);await axe(page,'search-empty');await shot(page,'search-empty',width);await page.getByRole('button',{name:'清除搜索',exact:true}).click();assert.equal(await page.getByLabel('搜索收藏').inputValue(),'');
  if(width===390){await page.evaluate(()=>scrollTo(0,0));const native=page.locator(`[data-note-id="${syntheticNote(14).id}"] .desk-native-drag`),drag=await page.evaluateHandle(()=>new DataTransfer());await native.dispatchEvent('dragstart',{dataTransfer:drag});const before=await page.evaluate(()=>scrollY);await page.locator('.collection-desk').dispatchEvent('dragover',{dataTransfer:drag,clientY:895});await until(()=>page.evaluate(y=>scrollY>y,before));assert.equal(await page.locator('.collection-desk').evaluate(n=>n.scrollTop),0,'edge drag cannot scroll desk internally');await native.dispatchEvent('dragend',{dataTransfer:drag});}
  await page.context().close();console.log(`PASS ${width} 宽：默认、展开分组、阅读面板、插件与说明弹窗、搜索空状态`);
 }
 // OCR-only content selects its available radio at mount.
 await app.importNote(syntheticNote(86,{title:'OCR-only UI fixture',content:''}));let ocrPage=await open(390);await ocrPage.getByLabel('搜索收藏').fill('OCR-only UI fixture');await ocrPage.locator('[data-note-id=\"'+syntheticNote(86).id+'\"]').click();assert.equal(await ocrPage.getByRole('radio',{name:'内容文稿',exact:true}).getAttribute('aria-checked'),'true');await ocrPage.locator('.collection-reader-body').getByText('图片识别：独有关键词像素收藏',{exact:false}).first().waitFor();await axe(ocrPage,'ocr-only');await ocrPage.keyboard.press('Escape');await ocrPage.context().close();
 // A new save inside the first 600ms cannot join the frozen entry pool.
 const early=syntheticNote(85),earlyPage=await open(1440,'no-preference',350,early);await earlyPage.waitForFunction(()=>window.droppedEarly);await until(async()=>await earlyPage.locator('[data-note-id=\"'+early.id+'\"]').count()===1);await until(()=>earlyPage.evaluate(id=>window.collectionAnimations.some(a=>a.name==='collection-land'&&a.id===id),early.id));await still(earlyPage);await watch(earlyPage,800);assert.equal(await earlyPage.locator('.collection-card-arrival[data-arriving]').count(),0,'early import loading cannot strand initial entry or pause breathing forever');assert.equal(await earlyPage.evaluate(id=>window.collectionAnimations.filter(a=>a.name==='collection-arrive'&&a.id===id).length,early.id),0,'early data cannot replay entrance');assert.equal(await earlyPage.evaluate(id=>window.collectionAnimations.filter(a=>a.name==='collection-land'&&a.id===id).length,early.id),1,'early successful save still glows once');await earlyPage.context().close();
 // 用户 2026-10-29：收藏工具栏不要 Agent 按钮。
 let page=await open(390);assert.equal(await page.getByRole('button',{name:'Agent',exact:true}).count(),0);await page.context().close();
 // Initial entrance must run once; search/expansion/polling must not replay it.
 page=await open(1440,'no-preference');await page.locator('.collection-paper').first().waitFor();
 const arrivals=()=>page.evaluate(()=>window.collectionAnimations.filter(a=>a.name==='collection-arrive'));
 await until(async()=>(await arrivals()).length>0);await still(page);await watch(page,900);
 const initial=await arrivals();assert.ok(initial.length>0);assert.ok(new Set(initial.map(a=>a.id)).size===initial.length,'one entry per card');
 await page.getByLabel('搜索收藏').fill('NO_MATCH');await page.getByRole('heading',{name:'没找到「NO_MATCH」'}).waitFor();await page.getByLabel('搜索收藏').fill('');await page.locator('.collection-group').first().click();await page.waitForTimeout(2600);/* 轮询间隔内不应重播，只能等满这段时间 */assert.equal((await arrivals()).length,initial.length,'search, expansion and polling cannot replay entry');
 await page.emulateMedia({reducedMotion:'reduce'});await still(page);assert.equal(await page.locator('.collection-card-arrival').first().evaluate(n=>getComputedStyle(n).animationName),'none');await page.emulateMedia({reducedMotion:'no-preference'});await still(page);await watch(page,200);assert.equal((await arrivals()).length,initial.length,'runtime restore cannot replay entry');
 const landed=async id=>{await until(()=>page.evaluate(id=>window.collectionAnimations.some(a=>a.name==='collection-land'&&a.id===id),id));await still(page);await watch(page,800);};
 const hovering=page.locator('.collection-card-position:not([inert])').first();await hovering.hover();const breathe=hovering.locator('.collection-card-breathe');await page.waitForTimeout(120);const heldY=await breathe.evaluate(n=>new DOMMatrix(getComputedStyle(n).transform).f);await page.waitForTimeout(500);assert.equal(await breathe.evaluate(n=>new DOMMatrix(getComputedStyle(n).transform).f),heldY,'hover pauses breathing');await page.mouse.move(0,0);
 const added=syntheticNote(77);const transfer=await page.evaluateHandle(note=>{const t=new DataTransfer();t.setData('application/x-kankan-note','KANKAN_NOTE:'+JSON.stringify(note));return t;},added);
 await page.locator('.collection-desk').dispatchEvent('drop',{dataTransfer:transfer});await until(async()=>await page.locator(`[data-note-id="${added.id}"]`).count()===1);await landed(added.id);assert.equal(await page.evaluate(id=>window.collectionAnimations.filter(a=>a.name==='collection-land'&&a.id===id).length,added.id),1,'new successful import lands once');
 await page.waitForTimeout(2200);/* 同上，等满轮询间隔 */assert.equal(await page.evaluate(id=>window.collectionAnimations.filter(a=>a.name==='collection-land'&&a.id===id).length,added.id),1,'polling cannot replay success');
 const polled=syntheticNote(82);await app.importNote(polled);await until(async()=>await page.locator(`[data-note-id="${polled.id}"]`).count()===1);await landed(polled.id);assert.equal(await page.evaluate(id=>window.collectionAnimations.filter(a=>a.name==='collection-land'&&a.id===id).length,polled.id),1,'new saved note arriving by poll glows once');
 const switching=syntheticNote(83);/* 高亮标记只挂 600 毫秒，隔着进程去问会错过：先在页面里盯着，再收录。 */await page.evaluate(id=>{window.newMarkSeen=false;new MutationObserver(()=>{if(document.querySelector(`[data-note-id="${id}"] .is-new`))window.newMarkSeen=true;}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});},switching.id);await app.importNote(switching);await until(()=>page.evaluate(()=>window.newMarkSeen));await page.emulateMedia({reducedMotion:'reduce'});await watch(page,80);await page.emulateMedia({reducedMotion:'no-preference'});await still(page);await watch(page,800);assert.ok(await page.evaluate(id=>window.collectionAnimations.filter(a=>a.name==='collection-land'&&a.id===id).length<=1,switching.id),'runtime reduce cancels success without replay');
 const key=page.locator('.collection-toolbar-tools .collection-key').first();await key.scrollIntoViewIfNeeded();const keyBox=await key.boundingBox();await page.mouse.move(keyBox.x+keyBox.width/2,keyBox.y+keyBox.height/2);await page.mouse.down();await until(async()=>await key.evaluate(n=>new DOMMatrix(getComputedStyle(n).transform).f)===3);assert.equal(await key.evaluate(n=>new DOMMatrix(getComputedStyle(n).transform).f),3,'pixel key sinks 3px');await page.mouse.move(0,0);await page.mouse.up();/* 移开再松手，不触发按钮 */await page.emulateMedia({reducedMotion:'reduce'});await page.mouse.move(keyBox.x+keyBox.width/2,keyBox.y+keyBox.height/2);await page.mouse.down();await still(page);await watch(page,100);assert.equal(await key.evaluate(n=>new DOMMatrix(getComputedStyle(n).transform).f),0,'reduced key has no displacement');await page.mouse.move(0,0);await page.mouse.up();await page.emulateMedia({reducedMotion:'no-preference'});
 const partial=syntheticNote(78,{imageUrls:['https://image.xhscdn.com/partial.jpg']});const partialTransfer=await page.evaluateHandle(note=>{const t=new DataTransfer();t.setData('application/x-kankan-note','KANKAN_NOTE:'+JSON.stringify(note));return t;},partial);await page.locator('.collection-desk').dispatchEvent('drop',{dataTransfer:partialTransfer});await page.locator('.collection-import-warning').waitFor();await still(page);await watch(page,800);assert.equal(await page.evaluate(id=>window.collectionAnimations.filter(a=>a.name==='collection-land'&&a.id===id).length,partial.id),0,'partial import cannot glow');assert.ok(await page.locator('.collection-import-warning').isVisible());
 await page.route('**/api/collection/notes/import',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'合成收录失败'})}));const beforeFailure=await page.evaluate(()=>window.collectionAnimations.filter(a=>a.name==='collection-land').length);await page.locator('.collection-desk').dispatchEvent('drop',{dataTransfer:transfer});await page.locator('.collection-error[role=status]').filter({has:page.getByRole('button',{name:'核对上次收藏',exact:true})}).getByText('收藏结果待核对，原操作编号已保留。',{exact:false}).waitFor();assert.equal(await page.evaluate(()=>window.collectionAnimations.filter(a=>a.name==='collection-land').length),beforeFailure,'failed/unknown import cannot glow');await page.context().close();
 // Reduction at mount never queues an entry for later; successful new cards stay still.
 page=await open(1440,'reduce');await page.locator('.collection-paper').first().waitFor();await still(page);await watch(page,700);assert.equal((await arrivals()).length,0);const quiet=syntheticNote(84);await app.importNote(quiet);await until(async()=>await page.locator(`[data-note-id="${quiet.id}"]`).count()===1);assert.equal(await page.locator(`[data-note-id="${quiet.id}"] .collection-paper`).evaluate(n=>getComputedStyle(n).animationName),'none');await page.emulateMedia({reducedMotion:'no-preference'});await still(page);await watch(page,500);assert.equal((await arrivals()).length,0);assert.equal(await page.evaluate(id=>window.collectionAnimations.filter(a=>a.name==='collection-land'&&a.id===id).length,quiet.id),0,'success during reduction does not play on restore');await page.context().close();
 assert.deepEqual(errors,[]);await writeFile(join(out,'geometry.json'),JSON.stringify(records,null,2)+'\n');console.log('PASS 个人收藏：分组铭牌、整页滚动、阅读操作条、弹窗焦点与 Esc、44px、axe；进场与收录动效只播一次，减少动态效果时不播、恢复后不补播');
}finally{await browser.close();await app.close();}
