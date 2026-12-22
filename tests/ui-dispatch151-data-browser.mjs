// 未知不当零：项目近 30 天活动部分读不到时写「未知」；设置「数据与备份」里访达只调桩、备份后重读大小与回执。
// 只使用 fixture 随机端口。路由数据全合成；宿主 Git/访达/知识读取均显式注入。知识仓库页已撤（10-23 起），三区统计不在这里核对。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { seed } from "../src/store.js";
import { geometry, settingsGeometry,axe,motion } from "./ui-v14-checks.mjs";
import { batch3Routes } from "./ui-v14-batch3-fixture.mjs";
import { openSettingsDrawer } from "./settings-entry.mjs";
const NOW = "2026-10-04T02:00:00.000Z";
const errors = [],requests = [],forbidden = [],finder = [];
const deny = async () => { forbidden.push("宿主适配器"); throw new Error("合成测试未授权宿主操作"); };
const browser = await chromium.launch();
let app;

function data(long) {
  const state = seed(), title = long ? "合成项目长中文EnglishWithoutSpaces".repeat(20) : "合成活动项目";
  state.connections = { roots:["/synthetic/projects"],
    projects:[{id:"project-151",name:title,localPaths:["/synthetic/projects/活动"],active:true,kind:"Git",repoKey:"",branch:"main"}],
    agents:[],github:{status:"not_connected",login:"",message:"",at:NOW},projectScannedAt:NOW,agentScannedAt:NOW,
    errors:[],truncated:false,knowledgeSources:[] };
  const dayRows = Array.from({length:30},(_,i)=>({date:new Date(Date.UTC(2026,8,5+i)).toISOString().slice(0,10),git:i===28?2:0,current:i===28?1:0,total:i===28?3:0}));
  const safety = {issues:[],checks:{git:{state:"repo"},remote:{state:"none"},dirty:{state:"ok",count:0},
    sensitive:{state:"ok",total:0,files:[]},visibility:{state:"private"}}};
  const project = {projectId:"project-151",name:title,root:long ? "/synthetic/长中英文NoSpace".repeat(10) : "/synthetic/projects/活动",
    current:{state:"ok",path:"CURRENT.md",modifiedAt:NOW,fields:{stateId:"P-SYNTHETIC-151",writer:"无",
      next:long ? "下一步长中文EnglishWithoutSpaces".repeat(15) : "确认合成活动",handoff:{text:"合成交接",href:"docs/synthetic.md"}}},
    activity:{state:"active",idleDays:0},safety};
  return {state,project,dayRows,long};
}

async function open(width,route,input) {
  const context = await browser.newContext({viewport:{width,height:1000},timezoneId:"Asia/Shanghai",reducedMotion:"reduce",acceptDownloads:true});
  const page = await context.newPage(); page.setDefaultTimeout(30000);
  page.on("pageerror",e=>errors.push(e.message)); page.on("request",r=>requests.push(r.url()));
  await batch3Routes(page);
  // 只改合成会话展示文案，保留服务端随机会话令牌及真实临时目录绑定。
  if(input.long) await page.route("**/api/session",async r=>{
    const response=await r.fetch(),body=await response.json();
    await r.fulfill({response,json:{...body,directory:"/synthetic/长中文EnglishWithoutSpaces".repeat(16)}});
  });
  let partial = false,inspects = 0,statusReads = 0;
  await page.route("**/api/project-status/inspect",r=>r.fulfill({json:{at:new Date(Date.parse(NOW)+ ++inspects *1000).toISOString(),
    stallDays:7,activeCount:1,softLimit:7,items:[input.project]}}));
  await page.route("**/api/project-github/panel",r=>r.fulfill({json:{at:NOW,items:[{projectId:"project-151",github:{state:"none"}}]}}));
  await page.route("**/api/project-status/activity",r=>r.fulfill({json:{at:NOW,items:[{projectId:"project-151",state:partial?"partial":"ok",
    days:input.dayRows.map(row=>partial?{...row,git:null,total:null}:row),
    note:"当前 HEAD 可达提交；CURRENT 只计最后一次修改，不能还原过去修改次数。"}]}}));
  await page.route("**/api/storage/status",r=>{statusReads++;return r.fulfill({json:{directory:"/synthetic/data",
    size:partial?{state:"unknown",reason:"合成读取失败，目录大小未知"}:{state:"ok",bytes:1234567,files:12,skipped:[{path:"link",reason:"符号链接不跟随"}]},
    lastBackup:partial?{state:"unknown",reason:"合成备份记录不可读取"}:{state:"ok",at:NOW,pending:1},finderAvailable:true}});});
  await page.goto(app.url+"/?projects-v16#"+route);
  await page.locator(`main.page-${route} h1`).waitFor();
  return {page,partial:()=>{partial=true;},statusReads:()=>statusReads};
}

try {
  for(const long of [false,true]) {
    const input = data(long);
    app = await fixture({discovery:{
      projectActivity:{resolveRoot:deny,runGit:()=>deny},
      knowledgeTrends:{journal:{list:async()=>[]}},
      knowledgeFiles:{inspectRoot:deny,scan:deny,read:deny,current:deny},
      storageStatus:{platform:"darwin",runOpen:async path=>finder.push(path)},
      calendarHelper:{platform:"linux",run:deny},aihotFetch:deny,
    }});
    await app.repository.write({...input.state,connections:undefined},{initialize:true});
    await app.repository.updateConnections(()=>input.state.connections);
    for(const width of [320,390,1440]) for(const route of ["projects","settings"]) {
      const {page,partial,statusReads} = await open(width,route,input);
      if(route === "projects") {
        const lanes = page.locator(".pj-lanes"),spoken = lanes.locator(".sr-only"),git = lanes.locator(".pj-lane.git .c30 i"),current = lanes.locator(".pj-lane.cur .c30 i");
        await spoken.filter({hasText:"2026-10-03：Git 2，CURRENT 1"}).waitFor({state:"attached"});
        assert.equal((await spoken.textContent()).split("；").filter(Boolean).length,30);
        assert.equal(await git.count(),30);assert.equal(await current.count(),30);
        assert.equal(await lanes.locator("i.unk").count(),0,"有记录的日子不标未知");
        await lanes.getByText("Git 1 天 · 2 次提交",{exact:true}).waitFor();
        partial(); await page.getByRole("button",{name:"刷新",exact:true}).click();
        await spoken.filter({hasText:"2026-10-03：Git 未知，CURRENT 1"}).waitFor({state:"attached"});
        assert.equal((await spoken.textContent()).match(/Git 未知/g).length,30);
        assert.equal(await lanes.locator('.pj-lane.git .c30 i.unk[title*="未知"]').count(),30,"Git 读不到时每天都标未知，不画成零");
        assert.equal(await current.and(page.locator(".unk")).count(),0,"读得到的 CURRENT 不受影响");
        await lanes.locator(".pj-unknown").getByText("当前 HEAD 可达提交",{exact:false}).waitFor();
      }
      if(route === "settings") {
        await openSettingsDrawer(page,"数据与备份");
        await page.getByText(/1,234,567 字节/).waitFor();
        await page.getByText(/另有 1 条未完成/).waitFor();
        const beforeFinder = finder.length;
        await page.getByRole("button",{name:"在访达中显示数据目录",exact:true}).click();
        await page.getByText("已请求访达显示数据目录",{exact:true}).waitFor();
        assert.equal(finder.length,beforeFinder+1,"只调用访达桩");
        assert.equal(finder.at(-1),app.repository.directory,"固定数据目录，无任意路径");
        const beforeReads = statusReads(); partial();
        const downloaded = page.waitForEvent("download");
        const drawer = page.getByRole("dialog",{name:"数据与备份",exact:true});
        await drawer.getByRole("button",{name:"下载恢复包 ZIP",exact:true}).click(); await downloaded;
        await page.getByText("合成读取失败，目录大小未知",{exact:false}).waitFor();
        assert(statusReads()>beforeReads,"备份成功后重读目录与生成回执");
        await drawer.getByText("合成备份记录不可读取",{exact:false}).waitFor();
      }
      const check = route === "settings" ? settingsGeometry : geometry;
      try { await check(page,"main",`${route} ${width} long=${long}`); } catch (e) { console.log(await page.locator("main *").evaluateAll(es=>es.filter(e=>["hidden","clip"].includes(getComputedStyle(e).overflowX)&&e.scrollWidth>e.clientWidth+1).map(e=>({text:e.textContent,html:e.outerHTML,ancestor:e.parentElement.outerHTML.slice(0,1200)})))); throw e; }
      await axe(page,`${route} ${width} long=${long}`);
      await motion(page,"main",check); await axe(page,`${route} reduce切换`);
      await page.context().close();
    }
    await app.close();app=null;
  }
  assert.deepEqual(errors,[]); assert.deepEqual(forbidden,[]);
  assert(requests.every(url=>/^http:\/\/127\.0\.0\.1:\d+\//.test(url)),"零外部请求");
  console.log("PASS 项目活动与数据备份：2页×320/390/1440×普通/长文本，44px逐元素/axe/运行中reduce；未知不当零，访达桩与备份回读。");
} finally { await browser.close();await app?.close(); }
