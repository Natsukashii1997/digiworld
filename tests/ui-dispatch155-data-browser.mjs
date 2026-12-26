// 首页四块与既有协同留痕；资产历史里超长正文、超长包文件的比较全文一字不截、行数准确。
// 全部来源为合成主库与本次fixture，原生宿主适配器隔离。待处理抽屉（5361d68）、模型连接设置（#115）已撤；项目接力阶段由 ui-v14-projects-browser 核对。
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {fixture} from './fixture.mjs';
import {seed,revise,current,makeAsset} from '../src/store.js';
import {diffLineCounts} from '../src/version-diff.js';
import {geometry,axe,motion} from './ui-v14-checks.mjs';
import {installCapabilityRequestGuard} from './ui-capability-browser-guards.mjs';
const stamp='2026-10-04T02:00:00.000Z',state=seed();
state.notes=[];state.connections={roots:[],agents:[],projects:[],errors:[],truncated:false,agentScannedAt:stamp,projectScannedAt:stamp,github:{status:'not_connected',login:'',message:'合成未连接',at:stamp}};
state.connections.roots=['/synthetic'];
state.connections.projects=[0,1].map(i=>({id:'synthetic-project-'+i,name:'合成项目'+i,kind:'Git',repoKey:'',localPaths:['/synthetic/project'+i],branch:'main',active:true}));
let asset=state.assets.find(a=>a.type==='Prompt');
asset={...asset,versions:[{...current(asset),content:'甲'.repeat(100001)}]};
asset=revise(asset,{...current(asset),title:'合成长正文版本',content:'乙'.repeat(100001)});
// 首页列表只放 5 份，都没用过时按版本时间排：其余几份写成更早的时间，否则同一毫秒造出来的会把长包挤出列表。
state.assets=state.assets.map(a=>a.id===asset.id?asset:{...a,createdAt:stamp,versions:a.versions.map(v=>({...v,at:stamp}))});
let packaged=makeAsset({type:'Skill',title:'合成长包文件版本',files:[{path:'SKILL.md',text:true,data:'甲'.repeat(100001),mode:0o644}]});packaged=revise(packaged,{...current(packaged),files:[{path:'SKILL.md',text:true,data:'乙'.repeat(150001),mode:0o644}]});state.assets.push(packaged);
const app=await fixture(),browser=await chromium.launch(),errors=[];let collabCount=0;
const connections=state.connections;await app.repository.write({...state,connections:undefined},{initialize:true});await app.repository.updateConnections(()=>connections);
try {
 for(const width of [320,390,1440])for(const route of ['home','history']){
  const context=await browser.newContext({viewport:{width,height:1000},reducedMotion:'reduce'}),p=await context.newPage();p.setDefaultTimeout(30000);
  await p.clock.setFixedTime(new Date(stamp)); // 首页有走字的时钟，固定时刻，免得跨分钟时被当成动效没停。
  p.on('pageerror',e=>errors.push(e.message));const guard=await installCapabilityRequestGuard(p,app.url);
  await p.goto(app.url+'/#'+(route==='history'?'prompts':route));await p.locator('main h1').first().waitFor({state:'attached'});
  if(route==='home'){
   await p.locator('.hx').waitFor();
   assert.equal(await p.locator('.hx-mod').count(),4);
   if(!collabCount){await app.repository.updateCollab(rows=>[...rows,{schema:1,id:'synthetic-copy-155',kind:'dispatch',projectId:'synthetic-project-0',projectName:'合成项目0',agent:'codex',stage:'implement',stateId:'P-20261004-155',promptSha256:'a'.repeat(64),at:stamp}]);collabCount=1;await p.reload();await p.locator('.hx').waitFor();}
   assert.equal((await app.repository.read()).collabLog.length,1,'首页迁移不删除既有协同留痕');
   assert.doesNotMatch(await p.locator('main').innerText(),/体检、夜间结果等来源尚未接入/);
  }
  if(route==='history'){
   await p.getByRole('button',{name:'查看 合成长正文版本',exact:true}).click();
   let d=p.getByRole('dialog',{name:'资产详情',exact:true});
   await d.getByRole('button',{name:/^历史 \d+$/}).click();
   assert.deepEqual(diffLineCounts(asset.versions[0].content,asset.versions[1].content),{available:true,added:1,removed:1,reason:""});
   const row=d.locator('.version-comparison');
   await row.getByText('比较起点全文',{exact:true}).click();await row.getByText('比较终点全文',{exact:true}).click();
   const full=row.locator('.text-difference pre.history-text');assert.equal(await full.count(),2);
   assert.equal(await full.nth(0).textContent(),asset.versions[0].content,'前全文没有截断');
   assert.equal(await full.nth(1).textContent(),asset.versions[1].content,'后全文没有截断');
   assert.deepEqual(diffLineCounts(await full.nth(0).textContent(),await full.nth(1).textContent()),{available:true,added:1,removed:1,reason:""},'同份DOM全文仍精确计算行数；默认UI没有摘要');
   await geometry(p,'[role=dialog]','长正文全文'+width);await axe(p,'长正文全文'+width);
   await p.keyboard.press('Escape');
   // Skill 不在资产网格里（数据保留），从首页「资产仓库」列表打开。
   await d.waitFor({state:'detached'});await p.goto(app.url+'/#home');await p.getByRole('button',{name:'打开资产：合成长包文件版本',exact:true}).click();
   d=p.getByRole('dialog',{name:'资产详情',exact:true});await d.getByRole('button',{name:/^历史 \d+$/}).click();
   assert.deepEqual(diffLineCounts('甲'.repeat(100001),'乙'.repeat(150001)),{available:true,added:1,removed:1,reason:""});
   const fileRow=d.locator('.version-comparison .file-change');
   await fileRow.locator('summary').click();
   await fileRow.getByText('比较起点全文',{exact:true}).click();await fileRow.getByText('比较终点全文',{exact:true}).click();
   const fileFull=fileRow.locator('pre.history-text');
   assert.equal(await fileFull.nth(0).textContent(),'甲'.repeat(100001));
   assert.equal(await fileFull.nth(1).textContent(),'乙'.repeat(150001));
   assert.deepEqual(diffLineCounts(await fileFull.nth(0).textContent(),await fileFull.nth(1).textContent()),{available:true,added:1,removed:1,reason:""});
   await geometry(p,'[role=dialog]','长包文件全文'+width);await axe(p,'长包文件全文'+width);
   await p.keyboard.press('Escape');
  }
  await geometry(p,'main',route+' '+width);await axe(p,route+' '+width);await motion(p,'main');
  guard.assertNoExternal(['/api/workspace']);await context.close();
 }
 assert.deepEqual(errors,[]);assert.deepEqual(app.calls,{projects:0,agents:0});
 console.log('PASS 首页四块与资产历史×320/390/1440：长正文、长包文件行数准确且全文无损，既有协同留痕不删，44/逐元素/axe/动态reduce/精确origin。');
}finally{await browser.close();await app.close();}
