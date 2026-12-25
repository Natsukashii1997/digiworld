// #240 便签条：工具轮盘弹出的单独一张。假外壳里走一遍（合成内容、隔离服务）；真机上的浮窗位置、拖动、键盘由外壳那边验。
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { seed } from "../src/store.js";

const out = join(import.meta.dirname, "../test-results/note-slip"); await mkdir(out, { recursive: true });
const app = await fixture(), browser = await chromium.launch(), KEY = "floating-notes-recovery-v1-note:new";
const state = seed(); state.notes = [{ id: "n-old", at: "2026-12-24T13:17:00Z", text: "便签栏里的合成便签", format: "md1" }]; await app.repository.write(state, { initialize: true });
const notes = async () => (await app.repository.read()).notes.filter(note => note.id !== "n-old");
const until = async (what, done) => { for (let i = 0; i < 80; i++) { if (await done()) return; await new Promise(next => setTimeout(next, 50)); } assert.fail(`没等到：${what}`); };
async function start(context) {
  const page = await context.newPage(), errors = []; page.setDefaultTimeout(5000);
  page.on("pageerror", error => errors.push(error.message)); page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.addInitScript(() => { window.__sent = []; window.webkit = { messageHandlers: { dwSlip: { postMessage: message => { window.__sent.push(message); } } } }; });
  await page.goto(app.url + "/?noteId=new&nav=4#/float"); await page.locator("[contenteditable]").waitFor();
  return { page, errors, editor: page.locator("[contenteditable]"), tell: what => page.evaluate(detail => window.dispatchEvent(new CustomEvent("dw-slip", { detail })), what),
    sent: action => page.evaluate(action => window.__sent.filter(one => one.action === action).map(one => one.value ?? null), action), clear: () => page.evaluate(() => { window.__sent.length = 0; }) };
}
const context = await browser.newContext({ viewport: { width: 368, height: 700 }, deviceScaleFactor: 2 });
const step = async (name, run) => { await run(); console.log(`PASS ${name}`); };
try {
  let w = await start(context);
  await step("打开就是一张空白的、光标在里面；只有一张卡，没有便签栏；空着不存", async () => {
    assert.deepEqual(await w.sent("ready"), [4]); assert.equal(await w.page.locator(".sn").count(), 1); assert.equal(await w.page.getByText("便签栏里的合成便签").count(), 0); assert.equal(await w.page.locator(".app-shell").count(), 0);
    assert.equal(await w.editor.evaluate(node => node === document.activeElement || node.contains(document.activeElement)), true); await w.page.waitForTimeout(500); assert.equal((await notes()).length, 0);
    const under = await w.page.evaluate(() => [["html"], ["body"], ["body", "::before"], ["body", "::after"], ["#root"], [".fn-panel"], [".fn-scroll"], [".fn-stack"]].map(([name, part]) => [name + (part || ""), getComputedStyle(document.querySelector(name), part)]).filter(([, css]) => css.display !== "none" && (css.backgroundColor !== "rgba(0, 0, 0, 0)" || css.backgroundImage !== "none" || css.boxShadow !== "none")).map(([name, css]) => `${name} ${css.backgroundColor} ${css.backgroundImage} ${css.boxShadow}`.slice(0, 160)));
    assert.deepEqual(under, [], "窗口里除了卡片都是透明的");
  });
  await step("写了就自动存；⌘ 回车收成便签栏里那种卡片，高度报给外壳；再点正文接着改同一张", async () => {
    await w.page.keyboard.type("合成便签条第一句"); await until("自动存", async () => (await notes()).some(note => note.text === "合成便签条第一句"));
    await w.page.keyboard.press("Meta+Enter"); await w.editor.waitFor({ state: "detached" }); assert.equal(await w.page.locator(".sn").count(), 1); assert.equal(await w.page.locator(".sn-tape").count(), 1);
    const height = await w.page.locator(".fn-stack").evaluate(node => Math.ceil(node.offsetHeight)); await until("报高度", async () => (await w.sent("size")).at(-1) === height);
    await w.page.locator(".sn-body").click(); await w.editor.waitFor(); await w.page.keyboard.press("Meta+ArrowDown"); await w.page.keyboard.type("，补一句"); await w.page.keyboard.press("Meta+Enter"); await w.editor.waitFor({ state: "detached" });
    await until("改的是同一张", async () => (await notes()).map(note => note.text).join("|") === "合成便签条第一句，补一句");
  });
  await step("样子和便签栏里的同一张一模一样：纸色、回形针、字号、圆角、倾斜", async () => {
    const bar = await browser.newContext({ viewport: { width: 368, height: 700 }, deviceScaleFactor: 2 }), page = await bar.newPage(), id = (await notes())[0].id; await page.goto(app.url + "/#/float"); await page.locator(`[data-note-id="${id}"]`).waitFor();
    const look = (page, id) => page.locator(`[data-note-id="${id}"]`).evaluate(node => { const pick = (one, names) => { const css = getComputedStyle(one); return names.map(name => css[name]); }, tape = node.querySelector(".sn-tape"), body = node.querySelector(".sn-body"); return { card: pick(node, ["backgroundColor", "backgroundImage", "borderRadius", "borderTopWidth", "borderTopColor", "boxShadow", "paddingTop", "paddingLeft", "transform", "rotate", "color"]), middle: Math.abs(tape.offsetLeft * 2 - node.clientWidth) <= 2, tape: pick(tape, ["position", "top", "width", "height", "transform", "filter"]), body: pick(body, ["fontSize", "lineHeight", "color", "fontFamily"]), head: node.querySelector(".sn-head")?.textContent }; });
    for (const one of [w.page, page]) await one.mouse.move(1, 690); await w.page.waitForTimeout(400); assert.deepEqual(await look(w.page, id), await look(page, id)); await bar.close();
  });
  await step("长便签：先收着，点「展开全文」才变高，高度跟着报", async () => {
    await w.page.locator(".sn-body").click(); await w.editor.waitFor(); await w.page.keyboard.press("Meta+ArrowDown"); for (let i = 0; i < 12; i++) { await w.page.keyboard.press("Enter"); await w.page.keyboard.type(`合成的第 ${i + 1} 行，写得长一点看怎么收起来`); }
    await w.page.keyboard.press("Meta+Enter"); await w.editor.waitFor({ state: "detached" }); const more = w.page.getByRole("button", { name: "展开全文" }); await more.waitFor(); await w.page.waitForTimeout(300); const low = (await w.sent("size")).at(-1);
    await w.page.screenshot({ path: join(out, "card.png"), omitBackground: true }); await more.click(); await until("变高", async () => (await w.sent("size")).at(-1) > low + 60);
  });
  await step("窗口有上限时整页能滚到底；卡片外面不套滚动层（WebKit 里窗口变高后它的裁剪框停在旧高度，下半张画不出来）", async () => {
    assert.equal(await w.page.locator(".fn-scroll").evaluate(node => getComputedStyle(node).overflowY), "visible");
    await w.page.setViewportSize({ width: 368, height: 260 }); await w.page.mouse.move(180, 130); await w.page.mouse.wheel(0, 5000);
    await until("滚到底", () => w.page.locator(".sn").evaluate(node => node.getBoundingClientRect().bottom <= innerHeight)); await w.page.setViewportSize({ width: 368, height: 700 });
  });
  await step("轮盘再点一次：写过的换一张新的；空白的接着用，不多出一张", async () => {
    const many = (await notes()).length; await w.tell("open"); await w.editor.waitFor(); assert.equal(await w.page.locator(".sn").count(), 1); assert.equal((await w.editor.innerText()).trim(), "");
    const id = await w.page.locator(".sn").getAttribute("data-note-id"); await w.tell("open"); await w.page.waitForTimeout(200); assert.equal(await w.page.locator(".sn").getAttribute("data-note-id"), id); assert.equal((await notes()).length, many);
    await w.page.keyboard.type("正写着的"); await w.tell("open"); await until("存好旧的、换新的", async () => (await notes()).some(note => note.text === "正写着的") && (await w.page.locator(".sn").getAttribute("data-note-id")) !== id); assert.equal((await w.editor.innerText()).trim(), "");
  });
  await step("上一张还在存的时候接着写：再开一张是空白的新卡，点回同一张也不会被关掉，字都存下", async () => {
    const slow = async route => { if (route.request().method() === "PUT") await new Promise(next => setTimeout(next, 800)); await route.continue(); };
    await w.page.route("**/api/notes/*", slow); const has = text => async () => (await notes()).some(note => note.text === text);
    await w.tell("open"); await w.editor.waitFor(); await w.page.keyboard.type("慢存的上一张"); await w.page.evaluate(() => window.dispatchEvent(new Event("blur"))); await w.editor.waitFor({ state: "detached" });
    await w.tell("open"); await w.editor.waitFor(); assert.equal((await w.editor.innerText()).trim(), "", "打开的是新的一张");
    await w.page.waitForTimeout(1200); assert.equal(await w.editor.count(), 1, "上一张存完，不能关掉正在写的"); await w.page.keyboard.type("紧接着的新一张");
    await w.page.keyboard.press("Meta+Enter"); await w.editor.waitFor({ state: "detached" }); await w.page.locator(".sn-body").click(); await w.editor.waitFor();
    await w.page.waitForTimeout(1200); assert.equal(await w.editor.count(), 1, "存完不能关掉又点开的这张"); await w.page.keyboard.press("Meta+ArrowDown"); await w.page.keyboard.type("，再补一句"); await w.page.keyboard.press("Meta+Enter");
    await until("两张都存上", async () => await has("慢存的上一张")() && await has("紧接着的新一张，再补一句")()); await w.page.unroute("**/api/notes/*", slow); await w.tell("open"); await w.editor.waitFor();
  });
  await step("点到别处：有内容的存好收成卡片，空白的留着；Esc 存好再收起窗口", async () => {
    await w.page.evaluate(() => window.dispatchEvent(new Event("blur"))); await w.page.waitForTimeout(150); assert.equal(await w.editor.count(), 1, "空白的不收");
    await w.page.keyboard.type("点到别处前写的"); await w.page.evaluate(() => window.dispatchEvent(new Event("blur"))); await w.editor.waitFor({ state: "detached" }); await until("存上", async () => (await notes()).some(note => note.text === "点到别处前写的"));
    await w.clear(); await w.tell("open"); await w.editor.waitFor(); await w.page.keyboard.type("按 Esc 前写的"); await w.page.keyboard.press("Escape"); await until("收起", async () => (await w.sent("close")).length === 1); await until("存上", async () => (await notes()).some(note => note.text === "按 Esc 前写的"));
    await w.clear(); await w.tell("open"); await w.editor.waitFor(); assert.equal((await w.editor.innerText()).trim(), ""); await w.tell("close"); await until("空白的直接收起", async () => (await w.sent("close")).length === 1);
    for (let i = 0; i < 3; i++) { await w.tell("open"); await w.editor.waitFor(); await w.tell("close"); await w.editor.waitFor({ state: "detached" }); } // 收了马上再点，不能是空窗口
    assert.ok((await notes()).every(note => note.text.trim()), "没存下空便签");
  });
  await step("服务很慢：Esc 马上收起，再点就是新的一张；慢的那条后台存好，只有一份", async () => {
    await w.page.route("**/api/notes/*", async route => { if (route.request().method() !== "GET") await new Promise(done => setTimeout(done, 1500)); await route.continue(); });
    await w.clear(); await w.tell("open"); await w.editor.waitFor(); await w.page.keyboard.type("慢的时候写的"); const at = Date.now(); await w.page.keyboard.press("Escape"); await until("马上收起", async () => (await w.sent("close")).length === 1); assert.ok(Date.now() - at < 1000, `等了 ${Date.now() - at} 毫秒`);
    await w.tell("open"); await w.editor.waitFor(); assert.equal((await w.editor.innerText()).trim(), "", "不是上一张"); await until("后台存好", async () => (await notes()).filter(note => note.text === "慢的时候写的").length === 1);
    await w.page.unroute("**/api/notes/*"); await w.page.waitForTimeout(300); assert.equal((await notes()).filter(note => note.text === "慢的时候写的").length, 1); await w.tell("close");
  });
  await step("服务断着：草稿留在本机，重新打开接着写，连上以后只存一份", async () => {
    await w.tell("open"); await w.editor.waitFor(); await w.page.route("**/api/notes/**", route => route.abort("failed")); await w.page.route("**/api/notes", route => route.abort("failed")); await w.page.keyboard.type("断线时写的合成草稿"); await until("记在本机", () => w.page.evaluate(key => (localStorage.getItem(key) || "").includes("断线时写的合成草稿"), KEY));
    assert.equal((await notes()).some(note => note.text.includes("断线时写的")), false); w.errors.length = 0; await w.page.close();
    w = await start(context); assert.match(await w.editor.innerText(), /断线时写的合成草稿/); await until("补存", async () => (await notes()).filter(note => note.text === "断线时写的合成草稿").length === 1); await w.page.waitForTimeout(300); assert.equal((await notes()).filter(note => note.text === "断线时写的合成草稿").length, 1);
  });
  await step("删掉这一张：窗口跟着收起，别的便签不动", async () => {
    await w.page.keyboard.press("Meta+Enter"); await w.editor.waitFor({ state: "detached" }); const before = await notes(); await w.clear(); await w.page.locator(".sn").hover(); await w.page.getByRole("button", { name: /删除/ }).first().click(); await w.page.getByRole("button", { name: /^(删除|确认删除|删掉)/ }).last().click();
    await until("收起", async () => (await w.sent("close")).length === 1); const after = await notes(); assert.equal(after.length, before.length - 1); assert.equal((await app.repository.read()).notes.some(note => note.id === "n-old"), true);
  });
  // 外壳把键盘交给便签条时页面会收到 focus，前后顺序不保证；focus 会去服务器刷新一遍
  const focus = () => w.page.evaluate(() => { window.dispatchEvent(new Event("focus")); }), shown = async what => { await w.page.waitForTimeout(500); assert.equal(await w.page.locator(".sn").count(), 1, `${what}：有一张卡`); };
  await step("空白的一张：点走再点回来还在；收起再打开，焦点先到后到都有卡，接着打的字存得进", async () => {
    await w.tell("open"); await w.editor.waitFor(); await w.page.evaluate(() => { window.dispatchEvent(new Event("blur")); }); await focus(); await shown("点走再点回来");
    for (const order of [["焦点先到", async () => { await focus(); await w.tell("open"); }], ["焦点后到", async () => { await w.tell("open"); await focus(); }]]) {
      await w.clear(); await w.tell("close"); await until("收起", async () => (await w.sent("close")).length === 1); await order[1](); await shown(order[0]); await w.editor.waitFor();
    }
    await w.editor.click(); await w.page.keyboard.type("回来以后写的合成便签"); await until("存进去", async () => (await notes()).some(note => note.text === "回来以后写的合成便签"));
  });
  await step("删除确认没点完就收起：当作不删，再打开是新的一张", async () => {
    await w.page.locator(".sn").hover(); await w.page.getByRole("button", { name: /删除/ }).first().click(); await w.page.getByRole("alertdialog").waitFor(); await w.clear(); await w.tell("close"); await until("收起", async () => (await w.sent("close")).length === 1);
    await w.tell("open"); await focus(); await shown("再打开"); await w.editor.waitFor(); assert.equal(await w.page.getByRole("alertdialog").count(), 0); assert.equal((await w.editor.innerText()).trim(), ""); assert.equal((await notes()).some(note => note.text === "回来以后写的合成便签"), true);
  });
  await step("删到一半断网再收起：下次打开还是那一张，问得到结果", async () => {
    await w.editor.click(); await w.page.keyboard.type("断网时删的合成便签"); await until("存进去", async () => (await notes()).some(note => note.text === "断网时删的合成便签")); await w.page.keyboard.press("Meta+Enter"); await w.editor.waitFor({ state: "detached" });
    await w.page.locator(".sn").hover(); await w.page.getByRole("button", { name: /删除/ }).first().click(); await w.page.getByRole("alertdialog").waitFor(); await w.page.route("**/api/notes/**", route => route.abort("failed")); await w.page.getByRole("button", { name: "确认删除" }).click(); await w.page.getByRole("button", { name: "查询删除结果" }).waitFor();
    await w.clear(); await w.tell("close"); await until("收起", async () => (await w.sent("close")).length === 1); await w.page.unroute("**/api/notes/**"); w.errors.length = 0; await w.tell("open"); await shown("再打开"); assert.match(await w.page.locator(".sn").innerText(), /断网时删的合成便签/);
    await w.page.getByRole("button", { name: "查询删除结果" }).click(); await until("有结果", async () => !(await w.page.getByRole("button", { name: "查询删除结果" }).count())); assert.equal(await w.page.locator(".sn").count(), 1);
  });
  assert.deepEqual(w.errors, [], "页面报错");
} finally { await browser.close(); await app.close(); }
