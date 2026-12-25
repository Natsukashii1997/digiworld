// 随手记：普通、超长标题两组便签在四种宽度下的边界、裁切、点击区与 axe；编辑不改动不写库；保存失败保留输入，恢复后只存一条、只提示一次。
// 原脚本还核对 AI HOT 与学习成长书架，两页都已删除（5361d68，2026-10-23），这里只留随手记。
import {editor175,enterNew175,replace175,visible175,expandLong175} from "./notes-editor-helpers175.mjs";
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {plainText} from "../src/rich-note.js";
import {seed} from "../src/store.js";
import {fixture} from "./fixture.mjs";
import {geometry,axe,motion} from "./ui-v14-checks.mjs";
const browser=await chromium.launch(),errors=[],root=".notes-v16",AT="2026-10-03T08:00:00.000Z";
const button=(p,name)=>p.getByRole("button",{name,exact:true});
// 小于 44px 的控件逐项写明，其余仍要至少 44px。勾选框是 2026-11-20 定的；其他几项 12-25 常浩同意按现状登记，已知未达标（DECIDED.md），数值是 src/notes-types.css 现有样式的值：这里只防继续变小，44px 的要求留在 small-controls-browser.mjs。
const registered=[
 [".sn-task-hit input",44,28], // 勾选点击区：DECIDED 2026-11-20
 [".sn-corner-actions .sn-ico",28,28], // 复制、删除：现有样式，0f03467（2026-10-23）
 [".page-heading-action .sn-type-tile",44,40], // 标题右侧新建按钮：现有样式，7fd2048（2026-10-28）
 [".sn-tools > .sn-bold",32,44], // 加粗：现有样式，5085bf8（2026-10-28）
 [".sn-title-input",44,32], // 主标题输入行：现有样式，0f03467（2026-10-23）
];
// 320 宽时「普通便签」「待办事项」两个新建按钮的文字放不下，断言在 narrow-fit-browser.mjs；这里只免去这两个按钮的裁切判断，它们的位置、大小和页头其他内容照常核对。
const TIGHT=".page-heading-action .sn-type-tile:is(.t-plain,.t-todo)";
const notesGeometry=(p,selector,label)=>geometry(p,selector,label,registered);
function data(long) {
 const state=seed(),title=long?"合成超长标题EnglishWithoutSpaces".repeat(5):"如何把设计落到最后一公里";
 state.notes=["yellow","blue","red","green","gray"].map((ink,i)=>({id:`b2-note-${i}`,text:`[${i+1}. ${title}]{${ink}}\n- [ ] ${long?title:"核对验收标准"}\n- 把复杂问题拆成可验证的下一步`,format:"md1",at:AT}));
 return state;
}
async function open(app,width) {
 const c=await browser.newContext({viewport:{width,height:1000},reducedMotion:"reduce"}),p=await c.newPage();p.setDefaultTimeout(15000);p.on("pageerror",e=>errors.push(String(e)));
 await p.goto(app.url+"/#notes");await p.locator(root+" .sn[data-note-id]").first().waitFor();return p;
}
async function withApp(state,fn){const app=await fixture();try{await app.repository.write(state,{initialize:true});await fn(app);}finally{await app.close();}}
try {
 for(const long of [false,true]) {
  const state=data(long);
  await withApp(state,async app=>{
   for(const width of [320,390,1280,1440]) {
    const p=await open(app,width),label=`随手记@${width}${long?" 超长":""}`;
    if(width===320){const box=()=>p.locator(TIGHT).evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return[r.x,r.y,r.width,r.height]})),before=await box();assert.equal(before.length,2);await p.addStyleTag({content:TIGHT+'{overflow:visible;min-width:0}'});assert.deepEqual(await box(),before,'免去裁切判断不改变排版');}
    await expandLong175(p);await notesGeometry(p,root,label);await axe(p,label);
    assert.equal(await p.locator(".sn[data-note-id]").count(),5);
    const names=await p.locator('.sn[data-note-id] footer button').evaluateAll(es=>es.map(e=>e.getAttribute('aria-label')));
    assert.ok(names.length>0);assert.equal(new Set(names).size,names.length,"逐条动作可访问名唯一");
    const note=state.notes[0];await p.locator(`[data-note-id="${note.id}"] .sn-body`).click();await editor175(p).waitFor();
    assert.equal(await p.locator(".sn-editable .ink-yellow").count(),1);
    assert.equal(await visible175(p),plainText(note.text).replaceAll("\n- [ ] ","\n").replaceAll("\n- ","\n"));
    await notesGeometry(p,root,label+" 编辑");await p.keyboard.press("Escape");await editor175(p).waitFor({state:"detached"});
    assert.equal((await app.repository.read()).notes.find(n=>n.id===note.id).text,note.text);
    if(!long&&width===390)await motion(p,root,notesGeometry);
    await p.context().close();
   }
  });
 }
 // 保存失败后当场重试（#215 修好），以及先刷新页面、找回同一条输入再重试。
 for(const reload of [false,true])await withApp(data(false),async app=>{
  const p=await open(app,390),text="失败保留的合成草稿";await enterNew175(p);await replace175(p,text);const before=(await app.repository.read()).notes;
  await p.route("**/api/workspace",r=>r.request().method()==="PUT"?r.fulfill({status:503,json:{error:"合成保存失败"}}):r.continue());
  await button(p,"贴上").click();await p.locator(".toast").getByText("合成保存失败").waitFor();
  await button(p,"返回失败输入").click();assert.equal(await visible175(p),text);await p.keyboard.press("Escape");assert.deepEqual((await app.repository.read()).notes,before);
  await p.unroute("**/api/workspace");
  if(reload){await p.reload();await p.locator(root+" .sn-save-failure").waitFor();}
  await p.evaluate(()=>{window.receipts=[];new MutationObserver(es=>{for(const e of es)for(const n of e.addedNodes)if(n.nodeType===1&&n.matches(".toast.tone-success"))window.receipts.push(n.textContent)}).observe(document.body,{childList:true,subtree:true})});
  await button(p,"核对并重试").click();await p.waitForFunction(()=>window.receipts.length>0);await p.locator(".toast.tone-success").waitFor({state:"detached"});await p.waitForTimeout(200);// 留一段时间，确认不会再提示第二次
  assert.deepEqual(await p.evaluate(()=>window.receipts),["完成已保存本地随手记"]);
  await enterNew175(p);assert.equal(await visible175(p),"");
  const saved=(await app.repository.read()).notes;assert.equal(saved.filter(n=>n.text===text).length,1);assert.equal(saved.length,before.length+1);await p.context().close();
 });
 assert.deepEqual(errors,[]);console.log("PASS 随手记：320/390/1280/1440 普通与超长便签的边界、裁切、点击区、axe；编辑不改动不写库；减少动态效果；失败保留输入，恢复后存一条、提示一次");
}finally{await browser.close();}
