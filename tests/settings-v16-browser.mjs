// 设置页：7 行自检、2 个开关（工作台常驻、AI HOT 网络访问）。模型请求、Agent 配置写入、Vault 写入与资产交付目标已下线（#111、#115），不再有对应行。
import assert from 'node:assert/strict';import {chromium} from 'playwright';import {mkdir} from 'node:fs/promises';
import {settingsFixture,settingsRoutes} from './settings-v16-fixture.mjs';import {settingsGeometry,axe} from './ui-v14-checks.mjs';
const app=await settingsFixture(),browser=await chromium.launch(),errors=[],out=process.env.GUIJI_TEST_RESULTS||'test-results/settings-v16';await mkdir(out,{recursive:true});
const LINES=['ai','aihot','backup','calendar','daemon','knowledge','scan'];
const line=(p,id)=>p.locator(`[data-line=${id}]`),sw=(p,id)=>line(p,id).getByRole('switch');
const settled=p=>p.locator('.st-post-head').getByText(`自检完成 · ${LINES.length} 项`,{exact:true}).waitFor();
async function open(width,reducedMotion='reduce'){const c=await browser.newContext({viewport:{width,height:1000},reducedMotion,timezoneId:'Asia/Shanghai'}),p=await c.newPage();p.setDefaultTimeout(30000);p.on('pageerror',e=>errors.push(e.message));await p.route('**/*',r=>{assert.equal(new URL(r.request().url()).origin,app.url);return r.continue();});await settingsRoutes(p);await p.goto(app.url+'/#settings');await settled(p);await line(p,'daemon').getByText('关闭 · 从未使用',{exact:true}).waitFor();return p;}
// 授权抽屉读历史期间会拦 Esc：等「历史」读完、预览按钮可点后再关。
async function shut(p){const dialog=p.getByRole('dialog');await p.waitForFunction(()=>{const b=[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent==='预览工作台常驻授权');return !b||!b.disabled;});for(let i=0;i<100&&await dialog.count();i++){await p.keyboard.press('Escape');await dialog.waitFor({state:'detached',timeout:300}).catch(()=>{});}assert.equal(await dialog.count(),0,'抽屉应能关闭');}
const openCapability=async p=>{const d=p.getByRole('dialog',{name:'配置授权能力'});await d.getByRole('button',{name:'将关闭工作台常驻'}).waitFor();return d;};
try{for(const width of [320,375,390,393,430,1440]){const p=await open(width);
 assert.deepEqual((await p.locator('[data-line]').evaluateAll(ns=>ns.map(n=>n.dataset.line))).sort(),LINES);
 assert.deepEqual((await p.getByRole('switch').evaluateAll(ns=>ns.map(n=>n.closest('[data-line]').dataset.line))).sort(),['aihot','daemon']);
 await settingsGeometry(p,'main','设置'+width);await axe(p,'设置'+width);await p.screenshot({path:`${out}/设置-${width}.png`,fullPage:true});
 // 键盘：开关可聚焦，Enter 打开预览抽屉，Esc 关闭回到开关
 await sw(p,'daemon').focus();await p.keyboard.press('Enter');await openCapability(p);await shut(p);await p.waitForFunction(()=>document.activeElement?.closest('[data-line]')?.dataset.line==='daemon'&&document.activeElement.getAttribute('role')==='switch');
 assert.equal(await p.getByText('模型连接意向草稿',{exact:true}).count(),0);await p.context().close();}
// 计数含 AI HOT（夹具里网络访问开着）；测试服务没有配桌面应用探测，AI 接入如实报「安装状态未知」、算要看一眼。结论与计数一致
let p=await open(1440);assert.equal(await line(p,'aihot').getAttribute('class'),'st-line net done');
assert.equal(await p.locator('.st-tally.bad svg').getAttribute('aria-label'),'要处理 1');assert.equal(await p.locator('.st-tally.warn svg').getAttribute('aria-label'),'要看一眼 1');assert.match(await line(p,'ai').getAttribute('class'),/\bunknown\b/);assert.match(await line(p,'ai').innerText(),/安装状态未知/);assert.equal(await p.locator('.st-verdict').innerText(),'还有 1 项要处理，1 项要看一眼');
// 开关只打开预览抽屉；不确认就关掉，状态与存储都不变
await sw(p,'daemon').click();await openCapability(p);await shut(p);assert.equal(await sw(p,'daemon').getAttribute('aria-checked'),'false');
assert.deepEqual((await app.repository.read()).model,{provider:'合成提供商',model:'保留旧草稿',endpoint:'https://example.test/v1'},'取消草稿UI不删除旧数据');
await sw(p,'daemon').click();const cap=await openCapability(p);await p.waitForFunction(()=>[...document.querySelectorAll('[role=dialog] button')].some(b=>b.textContent==='预览工作台常驻授权'&&!b.disabled));await cap.getByRole('button',{name:'查看服务状态…'}).click();await p.getByRole('dialog',{name:'配置常驻服务'}).waitFor();await shut(p);
await sw(p,'aihot').click();await p.getByRole('dialog',{name:'配置网络访问'}).waitFor();await shut(p);assert.equal(await sw(p,'aihot').getAttribute('aria-checked'),'true');
// AI 接入抽屉（#199）：写明在线 AI 由谁来做；切到 Codex 后重开页面仍是 Codex，文件整理器跟着变；再切回来。
for(const [id,name]of [['codex','Codex'],['claude','Claude Code']]){
 await line(p,'ai').getByRole('button',{name:'查看',exact:true}).click();const d=p.getByRole('dialog',{name:'AI 接入'}),pick=d.getByRole('group',{name:'在线 AI 由谁来做'}).getByRole('radio',{name:new RegExp('^'+name)});assert.equal(await pick.isChecked(),false,name+' 切换前没有选中');
 await pick.click();await d.getByLabel('AI 文件整理器（改名、归档方案）',{exact:true}).getByText(`在用（在线 AI） · ${name} 已安装（登录与额度未检查）`,{exact:true}).waitFor();assert.equal(await pick.isChecked(),true);
 await shut(p);await p.reload();await settled(p);await line(p,'ai').getByText(new RegExp(`^在线 AI 由 ${name} 来做`)).waitFor();
}
await p.getByRole('button',{name:'导入备份'}).click();await p.getByRole('dialog',{name:'数据与备份'}).waitFor();await shut(p);
// 下载恢复包：调用同一个完整备份请求，成功后重读存储状态
const calls=[];p.on('request',r=>{const u=new URL(r.url()).pathname;if(['/api/full-backup/download','/api/storage/status'].includes(u))calls.push(r.method()+' '+u);});
const [download]=await Promise.all([p.waitForEvent('download'),line(p,'backup').getByRole('button',{name:'下载恢复包'}).click()]);await download.path();
await line(p,'backup').getByText('刚刚下载过恢复包 · 请确认已存到磁盘',{exact:true}).waitFor();await line(p,'backup').getByRole('button',{name:'下载恢复包'}).waitFor();assert.deepEqual(calls.slice(0,2),['POST /api/full-backup/download','GET /api/storage/status']);assert.match(await line(p,'backup').getAttribute('class'),/\bok\b/,'下载成功后按真实结果翻 ✓');
await p.context().close();
// 「知道了」按记录编号记住；同编号刷新后仍记住，新记录再亮
let usageId='u-1';const usage=r=>r.fulfill({json:{capabilities:{daemon:{id:usageId,at:'2026-10-20T01:00:00.000Z',outcome:'unknown'}}}});
p=await open(1440);await p.route('**/api/capability-usage',usage);await p.reload();
await line(p,'daemon').getByRole('button',{name:'知道了'}).click();await line(p,'daemon').getByText('已看过',{exact:true}).waitFor();assert.match(await line(p,'daemon').getAttribute('class'),/\bok\b/);
await p.reload();await line(p,'daemon').getByText('已看过',{exact:true}).waitFor();
usageId='u-2';await p.reload();await line(p,'daemon').getByRole('button',{name:'知道了'}).waitFor();assert.match(await line(p,'daemon').getAttribute('class'),/\bwarn\b/);
await p.context().close();
// 动效：开页逐行跑出（点点点），结束后全部到位；重新自检重放。这里把桌面应用当作已装，备份也已下载过，应报全部正常
p=await open(1440,'no-preference');await p.route('**/api/ai-access',async r=>{const response=await r.fetch(),body=await response.json();await r.fulfill({response,json:{...body,features:body.features.map(f=>'installed' in f?{...f,installed:true}:f)}});});await p.getByRole('button',{name:'重新自检'}).click();await p.locator('.st-line.typing').first().waitFor();await settled(p);
assert.equal(await p.locator('.st-line.done').count(),LINES.length);assert.equal(await p.locator('.st-verdict').innerText(),'全部正常');await p.context().close();
// 项目扫描：设置与项目空间两处入口同源，阈值持久化
p=await open(1440);const scan=()=>line(p,'scan').getByRole('button',{name:'调整',exact:true});await scan().click();let d=p.getByRole('dialog');await d.getByLabel('黄色提醒（天）').fill('2');await d.getByLabel('红色提醒（天）').fill('5');await d.getByRole('button',{name:'保存未存档提醒'}).click();await p.getByText('未存档提醒阈值已保存',{exact:true}).waitFor();await p.keyboard.press('Escape');
await line(p,'scan').getByText(/未存档 黄 2 \/ 红 5 天/).waitFor();
await p.goto(app.url+'/?projects-v16#projects');await p.getByRole('button',{name:'项目空间设置',exact:true}).click();d=p.getByRole('dialog');assert.equal(await d.getByLabel('黄色提醒（天）').inputValue(),'2');assert.equal(await d.getByLabel('红色提醒（天）').inputValue(),'5');await d.getByLabel('停滞阈值（天）').fill('12');await d.getByRole('button',{name:'保存阈值',exact:true}).click();await p.getByText('停滞阈值已保存为 12 天',{exact:true}).waitFor();await p.keyboard.press('Escape');
await p.goto(app.url+'/#settings');await line(p,'scan').getByText(/停滞 12 天/).waitFor();await p.reload();await line(p,'scan').getByText(/停滞 12 天 · 未存档 黄 2 \/ 红 5 天/).waitFor();
// 项目名册只读（#71）：抽屉里只剩两项阈值和只读说明，没有扫描目录与手工登记。
await scan().click();d=p.getByRole('dialog');await d.getByText(/项目名册以 digital-twin\/projects\.json 为准，在数码世界只读/).waitFor();assert.equal(await d.getByRole('button',{name:'保存并扫描'}).count(),0);assert.equal(await d.getByLabel('本地项目目录（每行一个绝对路径）').count(),0);assert.equal(await d.getByRole('button',{name:'登记目录'}).count(),0);
// 已改草稿不能静默重基线：外部更新后保存被拒，保持草稿、锁定、显式回读。
await d.getByLabel('停滞阈值（天）').fill('9');await app.repository.updateConnections(c=>({...c,projectStallDays:50}));await d.getByRole('button',{name:'保存阈值',exact:true}).click();await d.getByText(/已更新主库/).waitFor();assert.equal(await d.getByLabel('停滞阈值（天）').inputValue(),'9');assert(await d.getByRole('button',{name:'保存阈值',exact:true}).isDisabled());await d.getByRole('button',{name:'重新读取设置',exact:true}).click();await p.waitForFunction(()=>document.querySelector('input[type=number]')?.value==='50');
// 同一事件双击、Esc：只保存一次且抽屉保留。
let release,requests=0;const gate=new Promise(r=>release=r);await p.route('**/api/project-status/settings',async route=>{requests++;await gate;await route.continue();});const observed=p.waitForRequest(r=>r.url().endsWith('/api/project-status/settings'));await d.getByRole('button',{name:'保存未存档提醒',exact:true}).evaluate(e=>{e.click();e.click();document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});await observed;assert.equal(await d.count(),1);assert.equal(requests,1);release();await p.waitForFunction(()=>[...document.querySelectorAll('[role=dialog] button')].some(b=>b.textContent==='保存未存档提醒'&&!b.disabled));assert.equal(requests,1);await p.unroute('**/api/project-status/settings');await p.keyboard.press('Escape');
await p.context().close();assert.deepEqual(errors,[]);console.log('PASS 设置自检7行/2个开关/键盘/6宽/44px/axe/开关只开预览/下载同源重读/知道了按编号/逐行动效/双入口同源/阈值持久化/名册只读');}finally{await browser.close();await app.close();}
