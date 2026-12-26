// #232 工具轮盘：在假外壳里走一遍（合成数据、隔离服务）。真机上的快捷键、贴回、点穿由外壳那边验。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { makeAsset, seed } from "../src/store.js";
import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// 形状和落点直接用页面那一份（它引了 .jsx，要先打包）
const root = join(import.meta.dirname, ".."), out = join(root, "test-results/tool-wheel");
await mkdir(out, { recursive: true });
await build({ absWorkingDir: root, entryPoints: ["src/tool-wheel.js"], outfile: join(out, "browser-model.mjs"), bundle: true, platform: "node", format: "esm", packages: "external", loader: { ".css": "empty", ".png": "dataurl" }, logLevel: "silent" });
const { SIZE, fanOf, itemAt, point, wheelTools } = await import(pathToFileURL(join(out, "browser-model.mjs")));

const app = await fixture(), browser = await chromium.launch();
const TOOLS = wheelTools().map(tool => tool.id), index = id => TOOLS.indexOf(id);
const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString();
const prompt = (title, content, pinned) => ({ ...makeAsset({ type: "Prompt", title, content }), pinned });

// 假外壳：记下网页发来的每条消息，按约定回话
const shell = () => {
  const now = Date.now(), items = Array.from({ length: 137 }, (_, i) => ({ id: i + 1, kind: i === 1 ? "link" : i === 2 ? "file" : "text", title: i === 1 ? "https://www.example.com/a" : i === 2 ? "/合成/报告.pdf" : i % 2 ? `合成记录 ${i + 1}` : `合成的一条很长很长的剪贴板记录 ${i + 1}`, at: now - i * 60000, appName: "示例应用" }));
  const state = window.__state = { paused: false, floats: 1, enabled: true, trusted: true, page: { url: "https://example.com/合成", title: "合成网页" }, pressed: "已收藏", picked: "选中的合成文字" };
  window.__sent = [];
  const on = (name, reply) => ({ postMessage: async message => { window.__sent.push({ to: name, ...message }); return reply(message); } });
  window.webkit = { messageHandlers: {
    dwWheel: on("wheel", ({ action, parts, leave }) => (action === "say" && leave ? (window.dispatchEvent(new CustomEvent("dw-wheel", { detail: { type: "close" } })), { shown: true }) : action === "glass" && state.refuse && parts.length ? Promise.reject(Error("玻璃的形状不对")) : ["page", "text", "press", "finder"].includes(action) && state.deny ? Promise.reject(Error(state.deny)) : action === "page" ? state.page : action === "press" ? { text: state.pressed } : action === "text" ? { text: state.picked } : action === "finder" ? { folder: "/合成/资料" } : ["paste", "pasteClip"].includes(action) ? { ok: true, pasted: state.trusted } : { ok: true })),
    dwClipboard: on("clipboard", ({ action, limit, id, most }) => { if (action === "image") return state.sharp?.[id] ? (state.slow?.[id] || state.hold).then(() => ({ image: state.sharp[id](most) })) : Promise.reject(Error("不认识的请求")); if (action === "pause") state.paused = true; if (action === "resume") state.paused = false; return { items: [...(state.images || []), ...items].slice(0, limit), text: "合成记录全文", status: { access: "allowed", paused: state.paused, total: items.length, accessibility: true, previews: state.previews } }; }),
    dwOverlay: on("overlay", ({ action }) => { if (action === "closeAll") state.floats = 0; return { max: 6, screenRecording: true, items: Array.from({ length: state.floats }, (_, id) => ({ id })) }; }),
    dwNative: on("native", ({ action }) => { if (action === "disable") state.enabled = false; if (action === "enable") state.enabled = true; return { enabled: state.enabled, accessibility: state.trusted }; }),
  } };
};

async function start({ width = 1440, height = 900, reducedMotion = "no-preference" } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion }), page = await context.newPage(), errors = [];
  page.setDefaultTimeout(5000);
  page.on("pageerror", error => errors.push(error.message)); page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.addInitScript(shell);
  await page.goto(app.url + "/?nav=3#/wheel");
  await page.waitForFunction(() => window.__sent.some(one => one.action === "ready"));
  let seq = 0;
  const at = { x: 0, y: 0 };
  const box = { left: 0, top: 25, right: width, bottom: height - 65 };
  const self = {
    page, errors, close: () => context.close(),
    sent: (to, action) => page.evaluate(([to, action]) => window.__sent.filter(one => one.to === to && (!action || one.action === action)), [to, action]),
    clear: () => page.evaluate(() => { window.__sent.length = 0; }),
    async open(x = width / 2, y = height / 2, extra = {}) {
      const id = ++seq;
      await page.mouse.move(x, y);
      await page.evaluate(detail => window.dispatchEvent(new CustomEvent("dw-wheel", { detail })), { type: "open", seq: id, x, y, area: box, app: "ChatGPT", accessibility: true, acts: true, ...extra });
      await page.waitForFunction(id => window.__sent.some(one => one.action === "shown" && one.seq === id), id);
      Object.assign(at, await page.locator(".tw-wheel").evaluate(node => ({ x: parseFloat(node.style.left), y: parseFloat(node.style.top) })));
      return at;
    },
    spot: (r, a) => { const p = point(r, a); return [at.x + p.x, at.y + p.y]; },
    async tool(id) { await page.mouse.move(at.x, at.y); await page.mouse.move(...self.spot(SIZE.icon, index(id) * 36), { steps: 5 }); await page.locator(`#tw-tool-${id}.is-on`).waitFor(); await page.waitForTimeout(60); },
    // 第几条：按实际有几条算位置，顺着图标的方向划出去
    async item(id, i) {
      const count = await page.locator(".tw-item").count();
      await page.mouse.move(...self.spot(SIZE.fan, fanOf(count, index(id) * 36).angles[i]), { steps: 10 });
      await page.locator(`#tw-item-${i}.is-on`).waitFor();
    },
    async along(from, to) { const a = index(from) * 36, b = index(to) * 36; for (let i = 0; i <= 6; i++) await page.mouse.move(...self.spot(SIZE.icon, a + ((b - a) * i) / 6), { steps: 2 }); await page.locator(`#tw-tool-${to}.is-on`).waitFor(); await page.waitForTimeout(60); }, // 沿着圈走，不经过圆心
    click: async () => { await page.mouse.down(); await page.mouse.up(); },
    read: () => page.locator(".tw-read").textContent(), // 表圈上刻的字
    card: () => page.locator(".tw-card").innerText(),
  };
  return self;
}
const step = async (name, run, options) => { const w = await start(options); try { await run(w); assert.deepEqual(w.errors, [], `${name}：页面报错`); console.log(`PASS ${name}`); } finally { await w.close(); } };

try {
  const state = seed();
  state.notes = Array.from({ length: 6 }, (_, i) => ({ id: `n-${i}`, at: ago(i * 30), text: `合成便签 ${i + 1}\n第二行` }));
  state.assets = [prompt("合成提示词甲", "甲的正文", true), prompt("合成提示词乙", "乙的正文\n第二行")];
  await app.repository.write(state, { initialize: true });

  await step("呼出：十个工具都在鼠标周围一圈，画好了才回话；没指到工具时没有第二圈", async w => {
    assert.equal((await w.sent("wheel", "ready"))[0].nav, 3);
    const at = await w.open(700, 430); assert.deepEqual({ ...at }, { x: 700, y: 430 }); await w.page.waitForTimeout(300); // 等出场动画走完再量
    const spots = await w.page.locator(".tw-tool").evaluateAll(nodes => nodes.map(node => { const r = node.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }));
    assert.equal(spots.length, 10); for (const [x, y] of spots) assert.ok(Math.abs(Math.hypot(x - at.x, y - at.y) - SIZE.icon) < 14, `${x},${y} 不在圈上`);
    assert.equal(await w.page.locator(".tw-item").count(), 0); assert.equal(await w.read(), "DIGITAL WORLD"); assert.equal(await w.page.locator(".tw-card").count(), 0);
    assert.equal(await w.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && getComputedStyle(document.body).backgroundColor === "rgba(0, 0, 0, 0)"), true, "外壳里背景透明、没有横向溢出");
  });

  await step("贴回：指到提示词看得到全文，点一下把正文交给外壳，并记一次使用", async w => {
    await w.open(); await w.tool("prompts"); await w.item("prompts", 1);
    assert.equal(await w.read(), "2 条提示词"); assert.match(await w.card(), /合成提示词乙[\s\S]*还没用过[\s\S]*乙的正文\n第二行[\s\S]*剪贴板里也换成这一段[\s\S]*点一下贴进 ChatGPT，不会替你发送/);
    await w.click(); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "paste"));
    assert.equal((await w.sent("wheel", "paste"))[0].text, "乙的正文\n第二行");
    for (let i = 0; i < 40 && !(await app.repository.read()).assetActivity?.length; i++) await w.page.waitForTimeout(50);
    assert.deepEqual((await app.repository.read()).assetActivity.map(one => [one.assetId, one.action, one.kind]), [[state.assets[1].id, "copy-prompt", "use"]]);
  });

  await step("没有辅助功能权限：说明是复制，轮盘留着让人看完再收", async w => {
    await w.page.evaluate(() => { window.__state.trusted = false; });
    await w.open(720, 430, { accessibility: false }); await w.tool("prompts"); await w.item("prompts", 0);
    assert.match(await w.card(), /点一下复制/); await w.click();
    await w.page.locator(".tw-said", { hasText: "已复制，到输入框按 ⌘V" }).waitFor(); assert.equal((await w.sent("wheel", "close")).length, 0);
    await w.page.waitForFunction(() => window.__sent.some(one => one.to === "wheel" && one.action === "close"));
  });

  await step("上一次没办完就收起、又打开：结果不说到新开的这次上，也不把它关掉", async w => {
    await w.page.evaluate(() => { const to = window.webkit.messageHandlers.dwWheel, send = to.postMessage; to.postMessage = async message => { if (message.action === "paste") await new Promise(done => setTimeout(done, 300)); return send(message); }; window.__state.trusted = false; });
    await w.open(720, 430, { accessibility: false }); await w.tool("prompts"); await w.item("prompts", 0); await w.click();
    await w.page.evaluate(() => window.dispatchEvent(new CustomEvent("dw-wheel", { detail: { type: "close" } }))); await w.open();
    await w.page.waitForFunction(() => window.__sent.some(one => one.action === "paste")); await w.page.waitForTimeout(2100); // 提示停 1.8 秒后才收
    assert.equal(await w.page.locator(".tw-said").count(), 0); assert.equal(await w.page.locator(".tw-wheel").count(), 1); assert.equal((await w.sent("wheel", "close")).length, 0);
  });

  await step("提示词铺满半圈：8 条，置顶在前；再多也只摆 8 条", async w => {
    const more = Array.from({ length: 9 }, (_, i) => prompt(`合成常用 ${i + 1}`, `正文 ${i + 1}`));
    await w.page.route("**/api/workspace", async route => { const reply = await route.fetch(), now = await reply.json(); await route.fulfill({ response: reply, json: { ...now, assets: [...now.assets, ...more] } }); });
    const at = await w.open(); await w.tool("prompts"); await w.page.waitForFunction(() => document.querySelectorAll(".tw-item").length === 8); assert.match(await w.page.locator(".tw-item").first().textContent(), /合成提示词甲/); assert.equal(await w.read(), "11 条提示词");
    const spread = await w.page.locator(".tw-item").evaluateAll((nodes, at) => nodes.map(node => { const r = node.getBoundingClientRect(); return Math.atan2(r.y + r.height / 2 - at.y, r.x + r.width / 2 - at.x); }), at);
    assert.ok(Math.abs(Math.abs(spread[0] - spread[7]) * 180 / Math.PI - 157.5) < 6, "首尾两条隔 157.5 度，加上各自半格正好半圈");
    const boxes = await w.page.locator(".tw-item").evaluateAll(nodes => nodes.map(node => { const r = node.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
    for (let i = 1; i < 8; i++) { const [a, b] = [boxes[i - 1], boxes[i]]; assert.ok(Math.min(a[2], b[2]) - Math.max(a[0], b[0]) < 6 || Math.min(a[3], b[3]) - Math.max(a[1], b[1]) < 6, `第 ${i} 和 ${i + 1} 条叠在一起`); }
    await w.item("prompts", 7); assert.match(await w.card(), /不会替你发送/);
  });

  await step("随手记：便签条交给外壳开；选中的字先收起轮盘再取，存好了在鼠标旁边说一声", async w => {
    await w.open(); await w.tool("notes"); assert.equal(await w.page.locator(".tw-item").count(), 2); await w.item("notes", 0); await w.click();
    await w.page.waitForFunction(() => window.__sent.some(one => one.action === "slip")); await w.clear();
    await w.open(); await w.tool("notes"); await w.item("notes", 1); await w.click();
    await w.page.waitForFunction(() => window.__sent.filter(one => one.action === "say").length === 2);
    const said = (await w.sent("wheel")).filter(one => ["say", "text"].includes(one.action)); assert.deepEqual(said.map(one => [one.action, one.text || "", !!one.leave]), [["say", "", true], ["text", "", false], ["say", "已存进随手记：选中的合成文字", false]]);
    assert.equal((await app.repository.read()).notes.filter(note => note.text === "选中的合成文字").length, 1);
  });

  await step("没取到选中的字：原因照原话说，什么都不存", async w => {
    const many = (await app.repository.read()).notes.length; await w.page.evaluate(() => { window.__state.deny = "没取到选中的文字。"; });
    await w.open(); await w.tool("notes"); await w.item("notes", 1); await w.click();
    await w.page.waitForFunction(() => window.__sent.some(one => one.action === "say" && one.bad)); assert.equal((await w.sent("wheel", "say")).at(-1).text, "没取到选中的文字。"); assert.equal((await app.repository.read()).notes.length, many);
  });

  await step("旧版轮盘里没存的草稿：加载时存成一条便签再清掉，不悄悄丢", async w => {
    await w.page.evaluate(() => localStorage.setItem("dw-wheel-draft", "旧版写了一半的合成草稿")); await w.page.reload(); await w.page.waitForFunction(() => localStorage.getItem("dw-wheel-draft") === null);
    assert.equal((await app.repository.read()).notes.filter(note => note.text === "旧版写了一半的合成草稿").length, 1);
  });

  await step("采集当前网页：先说正在采集，办完存进 Design 资产再说结果；等的时候又打开了，结果写在卡片上", async w => {
    let release, asked = 0; const gate = new Promise(done => { release = done; }), pixel = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKAAH//Z";
    await w.page.route("**/api/inspiration", async route => { asked++; assert.deepEqual(route.request().postDataJSON(), { url: "https://example.com/合成" }); await route.fulfill({ contentType: "application/json", body: JSON.stringify({ id: "job", state: "running" }) }); });
    await w.page.route("**/api/inspiration/**", async route => { await gate; await route.fulfill({ contentType: "application/json", body: JSON.stringify({ id: "job", state: "done", result: { url: "https://example.com/合成", siteName: "合成站点", designMd: "# 合成", image: pixel } }) }); });
    await w.open(); await w.tool("inspiration"); assert.equal(await w.page.locator(".tw-item").count(), 1); await w.item("inspiration", 0); await w.page.locator(".tw-card", { hasText: "合成网页" }).waitFor(); assert.match(await w.card(), /example\.com/); await w.click();
    await w.page.waitForFunction(() => window.__sent.some(one => one.action === "say" && one.leave)); assert.match((await w.sent("wheel", "say"))[0].text, /正在采集 example\.com/);
    await w.open(); release(); await w.page.locator(".tw-said", { hasText: "已存进 Design 资产：" }).waitFor(); assert.equal(asked, 1);
    assert.equal((await app.repository.read()).assets.filter(asset => asset.type === "Design").length, 1);
  });

  await step("收藏：小红书、抖音替你按插件的按钮；普通网页只存标题和链接，Get 说清楚只支持那两家", async w => {
    const kept = []; await w.page.route("**/api/collection/import*", route => { kept.push(route.request().postDataJSON()); return route.fulfill({ contentType: "application/json", body: JSON.stringify({ created: true, note: { id: "合成" } }) }); });
    const pick = async (i, url) => { await w.page.evaluate(url => { window.__state.page = { url, title: "合成作品" }; }, url); await w.clear(); await w.open(); await w.tool("learning"); assert.equal(await w.page.locator(".tw-item").count(), 2); await w.item("learning", i); await w.click(); };
    for (const [i, mode, url] of [[0, "direct", "https://www.xiaohongshu.com/explore/1"], [1, "get", "https://www.douyin.com/video/1"]]) { await pick(i, url); await w.page.waitForFunction(() => window.__sent.filter(one => one.action === "say").length === 2); assert.deepEqual((await w.sent("wheel", "press")).map(one => one.mode), [mode]); assert.equal((await w.sent("wheel", "say")).at(-1).text, "已收藏"); }
    assert.equal(kept.length, 0, "走插件的不另存一份");
    await pick(1, "https://example.com/合成"); await w.page.locator(".tw-said.is-bad", { hasText: "只支持小红书和抖音" }).waitFor(); assert.equal((await w.sent("wheel", "press")).length, 0);
  });

  await step("按 Esc 收起的那一瞬间又按回车：刚取消的不会执行", async w => {
    await w.open(); await w.tool("prompts"); await w.item("prompts", 0); await w.page.keyboard.press("Escape"); await w.page.keyboard.press("Enter"); await w.click(); await w.page.waitForTimeout(120);
    assert.deepEqual((await w.sent("wheel")).filter(one => ["paste", "open", "close"].includes(one.action)).map(one => one.action), ["close"]);
  });

  await step("认当前网页：停一下才读，划过不读；认不出来照原话说", async w => {
    await w.open(); await w.tool("learning"); await w.clear();
    // 划过要快，在页面里按时间发：从外面一步步发，机器忙时两步之间就超过「停一下」的时间了
    const row = fanOf(2, 36).angles; await w.page.evaluate(async spots => {
      for (const [clientX, clientY] of spots) { document.elementFromPoint(clientX, clientY).dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX, clientY })); await new Promise(next => setTimeout(next, 25)); }
    }, [w.spot(SIZE.fan, row[0]), w.spot((SIZE.fan + SIZE.icon) / 2, 36), w.spot(SIZE.icon, 36)]);
    await w.page.mouse.move(...w.spot(SIZE.icon, 36)); await w.page.waitForTimeout(150);
    assert.equal((await w.sent("wheel", "page")).length, 0, "只是路过就读了网页");
    await w.item("learning", 0); await w.page.locator(".tw-card", { hasText: "合成网页" }).waitFor(); assert.equal((await w.sent("wheel", "page")).length, 1);
    await w.page.evaluate(() => { window.__state.deny = "前面这个窗口不是网页，或者它没告诉系统网址。"; }); await w.click(); await w.page.locator(".tw-said.is-bad", { hasText: "不是网页" }).waitFor();
  });

  await step("设置三个开关：点一下切过去，名字跟着变；剪贴板图标带「停」", async w => {
    await w.page.route("**/api/ai-access", route => route.fulfill({ contentType: "application/json", body: JSON.stringify({ defaultExecutor: { value: "claude", label: "Claude", options: ["claude", "codex"] }, executors: [{ id: "claude", name: "Claude" }, { id: "codex", name: "Codex" }] }) }));
    const asked = []; await w.page.route("**/api/ai-settings", route => { asked.push(route.request().postDataJSON()); return route.fulfill({ contentType: "application/json", body: "{}" }); });
    await w.open(); await w.tool("settings"); await w.page.waitForFunction(() => document.querySelectorAll(".tw-item").length === 3); assert.deepEqual(await w.page.locator(".tw-item-name").allTextContents(), ["AI · Claude", "划词 · 开着", "剪贴板 · 在记"]);
    await w.item("settings", 2); await w.click(); await w.page.locator(".tw-said", { hasText: "已暂停" }).waitFor(); await w.page.locator("#tw-tool-clipboard .tw-badge", { hasText: "停" }).waitFor(); await w.page.locator(".tw-item", { hasText: "剪贴板 · 停了" }).waitFor();
    await w.item("settings", 1); await w.click(); await w.page.locator(".tw-item", { hasText: "划词 · 关着" }).waitFor(); await w.item("settings", 0); await w.click(); await w.page.locator(".tw-said", { hasText: "已换成 Codex" }).waitFor(); assert.deepEqual(asked, [{ executor: "codex" }]);
    await w.page.keyboard.press("Escape"); assert.equal((await w.sent("wheel", "close")).length, 1, "点过的按钮换掉了，Esc 照样能收");
  });

  await step("悬浮窗、划词、磁盘：钉当前窗口、翻译、直接清都交给外壳；开着悬浮窗才有「全部关掉」；旧版磁盘瘦身只打开面板", async w => {
    await w.open(); await w.tool("overlay"); assert.equal(await w.page.locator(".tw-item").count(), 3); await w.item("overlay", 2); await w.click(); await w.page.locator(".tw-said", { hasText: "都关掉了" }).waitFor(); assert.equal(await w.page.locator("#tw-tool-overlay .tw-badge").count(), 0); await w.page.waitForFunction(() => document.querySelectorAll(".tw-item").length === 2);
    await w.item("overlay", 0); await w.click(); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "pin"));
    await w.clear(); await w.open(); await w.tool("overlay"); await w.item("overlay", 1); await w.click(); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "pickRegion")); assert.deepEqual((await w.page.evaluate(() => window.__sent.map(one => one.action))).filter(one => ["close", "pickRegion"].includes(one)), ["close", "pickRegion"], "框选前先收起轮盘");
    for (const [i, replace] of [[0, false], [1, true]]) { await w.clear(); await w.open(); await w.tool("selection"); await w.item("selection", i); await w.click(); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "translate")); assert.equal((await w.sent("wheel", "translate"))[0].replace, replace); }
    for (const [cleanLink, label, want] of [[true, "立即清理", true], [false, "打开磁盘瘦身", undefined]]) {
      await w.page.unroute("**/api/disk-slim").catch(() => {}); await w.page.route("**/api/disk-slim", route => route.fulfill({ contentType: "application/json", body: JSON.stringify({ installed: true, state: "fresh", level: "ok", availableBytes: 47e9, pickedBytes: 13e9, cleanLink }) }));
      await w.clear(); await w.open(); await w.page.waitForTimeout(80); await w.tool("diskslim"); await w.page.locator(".tw-item", { hasText: label }).waitFor(); assert.equal(await w.page.locator(".tw-item").count(), 1); await w.item("diskslim", 0); if (cleanLink) assert.match(await w.card(), /现在能清 13(\.0)? GB/);
      await w.click(); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "diskslim")); assert.equal((await w.sent("wheel", "diskslim"))[0].clean, want);
    }
  });

  await step("外壳是旧版、没授权、没开着外壳：只说缺什么，不摆点了没用的格子", async w => {
    await w.open(720, 430, { acts: false }); await w.tool("learning"); assert.deepEqual(await w.page.locator(".tw-item-name").allTextContents(), ["要更新桌面应用"]);
    await w.open(720, 430, { accessibility: false }); await w.tool("inspiration"); assert.deepEqual(await w.page.locator(".tw-item-name").allTextContents(), ["授权辅助功能"]); await w.item("inspiration", 0); await w.click(); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "requestAccessibility"));
  });

  await step("打开页面：点工具打开那一页", async w => {
    await w.open(); await w.tool("diskslim"); await w.click(); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "open")); assert.equal((await w.sent("wheel", "open"))[0].page, "diskslim");
  });

  await step("中间空着的地方：点了只收起，不打开任何页面；用滚轮、键盘选中了工具或条目再点也一样（#245）", async w => {
    const only = async (name, x, y) => { await w.page.mouse.click(x, y); await w.page.waitForTimeout(150); assert.deepEqual((await w.sent("wheel")).map(one => one.action).filter(one => one !== "glass"), ["close"], name); assert.deepEqual(await w.sent("clipboard", "copy"), [], name); };
    let at = await w.open(); await w.clear(); await only("正中间", at.x, at.y);
    at = await w.open(); await w.clear(); await only("空白的边上", at.x + SIZE.hole - 4, at.y);
    at = await w.open(); await w.page.waitForTimeout(260); await w.page.mouse.wheel(0, 40); await w.page.locator("#tw-tool-notes.is-on").waitFor(); await w.clear(); await only("滚轮选中了工具", at.x, at.y);
    at = await w.open(); for (const key of ["ArrowRight", "ArrowDown"]) await w.page.keyboard.press(key); await w.page.locator("#tw-item-0.is-on").waitFor(); await w.clear(); await only("键盘选中了条目", at.x, at.y);
  });

  await step("收起：Esc、点圆盘外面都收；第二圈上的空当不算外面", async w => {
    const at = await w.open(); await w.page.keyboard.press("Escape"); assert.equal((await w.sent("wheel", "close")).length, 1);
    await w.clear(); await w.open(); await w.page.mouse.click(at.x + 460, at.y); assert.equal((await w.sent("wheel", "close")).length, 1);
    await w.clear(); await w.open(); await w.tool("diskslim"); await w.page.mouse.click(...w.spot(SIZE.fanIn + 5, index("diskslim") * 36)); assert.equal((await w.sent("wheel", "close")).length, 0);
  });

  await step("滚轮：圆盘上转工具；别的工具的第二圈不翻页", async w => {
    await w.page.evaluate(() => Object.defineProperty(Event.prototype, "timeStamp", { get: () => 0 })); // 鼠标工具补发的滚轮事件在 WebKit 里就是这样
    // 呼出后 250 毫秒内的一格：在页面里等圆盘摆好就发；机器忙到超过了就重来，不拿迟到的当数
    let at; for (let i = 0; i < 8; i++) {
      await w.clear(); await w.page.evaluate(() => { window.__late = null; const opened = new Promise(next => window.addEventListener("dw-wheel", () => next(performance.now()), { once: true, capture: true }));
        opened.then(since => { const timer = setInterval(() => { if (!window.__sent.some(one => one.action === "shown")) return; clearInterval(timer); window.__late = performance.now() - since; document.querySelector(".tw-wheel").dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 40 })); }, 5); }); });
      at = await w.open(); await w.page.waitForFunction(() => window.__late !== null); if (await w.page.evaluate(() => window.__late) < 200) break;
      assert.ok(i < 7, "八次都没能在 200 毫秒内发出那一格"); await w.page.keyboard.press("Escape");
    }
    await w.page.waitForTimeout(300); assert.equal(await w.page.locator(".tw-tool.is-on").count(), 0, "刚呼出时带出来的一格滚动不算");
    await w.page.mouse.wheel(0, 40); await w.page.locator("#tw-tool-notes.is-on").waitFor(); await w.page.waitForTimeout(90); await w.page.mouse.wheel(0, 40); await w.page.locator("#tw-tool-learning.is-on").waitFor();
    await w.page.mouse.move(at.x + 2, at.y + 2); assert.equal(await w.page.locator("#tw-tool-learning.is-on").count(), 1, "手抖一下不丢");
    await w.tool("prompts"); await w.item("prompts", 1); const names = () => w.page.locator(".tw-item-name").allTextContents(), before = await names(); await w.page.waitForTimeout(260); await w.page.mouse.wheel(0, 40); await w.page.waitForTimeout(90); assert.deepEqual(await names(), before); assert.equal(await w.page.locator("#tw-tool-prompts.is-on").count(), 1); assert.equal(await w.page.locator(".tw-bar").count(), 0);
  });

  await step("图片预览：先摆小图占好位置，清楚的来了原地换上；旧版外壳照旧（#247）", async w => {
    // 合成的「截图」：横的 1520×424（缩完高 107，单数）、竖的 500×1400、小的 64×40；小图照外壳的做法把长边压到 240，清楚的压到网页要的大小
    await w.page.evaluate(() => {
      const draw = (width, height) => { const canvas = Object.assign(document.createElement("canvas"), { width, height }), pen = canvas.getContext("2d"), size = Math.min(30, height / 3); pen.fillStyle = "#fff"; pen.fillRect(0, 0, width, height); pen.fillStyle = "#1d2330"; pen.font = `${size}px -apple-system, "PingFang SC", sans-serif`; for (let y = size * 2, i = 1; y < height - 8; y += size * 1.8, i++) pen.fillText(`${i}. 合成的截图：这一行字指着就该认得出来，已合并 PR #${i}`, 24, y); return canvas; };
      const shrink = (from, most) => { const k = Math.min(1, most / Math.max(from.width, from.height)), to = Object.assign(document.createElement("canvas"), { width: Math.round(from.width * k), height: Math.round(from.height * k) }), pen = to.getContext("2d"); pen.imageSmoothingQuality = "high"; pen.drawImage(from, 0, 0, to.width, to.height); return to.toDataURL("image/png"); };
      const shots = [draw(1520, 424), draw(500, 1400), draw(64, 40)];
      window.__state.images = shots.map((one, i) => ({ id: 901 + i, kind: "image", title: "", at: Date.now(), appName: "示例应用", thumb: shrink(one, 240) }));
      window.__state.full = Object.fromEntries(shots.map((one, i) => [901 + i, most => shrink(one, most)]));
    });
    const card = w.page.locator(".tw-card"), image = w.page.locator(".tw-card-image");
    const box = async () => { const b = await image.boundingBox(); return [b.x, b.y, b.width, b.height].map(Math.round); }, wide = async () => Math.round((await card.boundingBox()).width);
    const show = async i => { await w.item("clipboard", i); await image.waitFor(); await w.page.waitForTimeout(260); };
    await w.open(); await w.tool("clipboard"); await w.page.locator(".tw-item").nth(4).waitFor(); await show(0);
    assert.equal(await wide(), SIZE.card, "旧版外壳：卡片不加宽"); assert.deepEqual(await w.sent("clipboard", "image"), [], "旧版外壳：不去要它不认识的");
    await w.page.screenshot({ path: join(out, "clip-preview-before.png") }); await w.page.keyboard.press("Escape");
    await w.page.evaluate(() => { const state = window.__state; state.previews = true; state.sharp = state.full; state.hold = new Promise(done => { state.release = done; }); });
    await w.open(); await w.tool("clipboard"); await w.page.waitForFunction(() => document.querySelector("#tw-item-0")?.dataset.item === "clip-901"); await show(0);
    const waiting = await box(); assert.equal(await wide(), 420); assert.equal(waiting[2], 384); assert.equal(await image.evaluate(node => node.naturalWidth), 240, "先摆小图");
    await w.page.evaluate(() => window.__state.release()); await w.page.locator(".tw-card-image.is-sharp").waitFor(); await w.page.waitForFunction(() => document.querySelector(".tw-card-image").naturalWidth === 384); // 屏幕是 1 倍的：384 格像素摆 384 宽
    assert.deepEqual(await box(), waiting, "换上清楚的，位置和大小不动");
    assert.equal(waiting[3], 107); const shift = await card.evaluate(node => new DOMMatrix(getComputedStyle(node).transform).f); assert.ok(Number.isInteger(shift), `单数高的图也不错开半个像素：${shift}`); await w.page.screenshot({ path: join(out, "clip-preview-after.png") });
    await show(1); await w.page.waitForFunction(() => document.querySelector(".tw-card-image").naturalHeight === 320); assert.equal(await wide(), SIZE.card, "竖图不加宽"); assert.equal((await box())[3], 320); await w.page.screenshot({ path: join(out, "clip-preview-tall.png") });
    // 第一张还没到就指到第二张：晚到的不能贴到第二张上
    await w.page.evaluate(() => { const state = window.__state; state.slow = { 901: new Promise(done => { state.late = done; }) }; }); await w.clear(); await w.item("clipboard", 0); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "image" && one.id === 901));
    await show(1); await w.page.waitForFunction(() => document.querySelector(".tw-card-image").naturalHeight === 320); await w.page.evaluate(() => window.__state.late()); await w.page.waitForTimeout(200); assert.equal(await image.evaluate(node => node.naturalHeight), 320, "晚到的旧图没有贴过来");
    await show(2); assert.deepEqual((await box()).slice(2), [64, 40], "小图照原大小"); assert.equal(await wide(), SIZE.card);
    await w.item("clipboard", 3); await w.page.waitForTimeout(260); assert.equal(await image.count(), 0); assert.equal(await wide(), SIZE.card, "文字的卡片不变"); assert.deepEqual([...new Set((await w.sent("clipboard", "image")).map(one => `${one.id}:${one.most}`))], ["901:384", "902:320"], "按要显示的大小要；小图本来就是原图，不再要");
    await w.clear(); await show(0); await w.click(); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "pasteClip")); assert.equal((await w.sent("wheel", "pasteClip"))[0].id, 901, "点下去贴的还是原图那一条");
    await w.page.setViewportSize({ width: 1440, height: 900 }); await w.open(720, 450, { area: { left: 0, top: 25, right: 1440, bottom: 835 } }); await w.tool("clipboard"); await w.page.locator(".tw-item").nth(4).waitFor(); await show(0); assert.equal(await wide(), 410, "旁边不够 420 就用到屏幕边"); const edge = await card.boundingBox(); assert.ok(edge.x + edge.width <= 1440 - SIZE.margin + 0.5);
  }, { width: 1920, height: 1080 });

  // 剪贴板历史（#243）：现在摆着第几条到第几条。编号记在 data-item 上，和名字怎么写无关
  const clips = w => w.page.locator(".tw-item").evaluateAll(nodes => nodes.map(node => Number(node.dataset.item.replace("clip-", ""))));
  const run = (from, n = 5) => Array.from({ length: n }, (_, i) => from + i), ready = w => w.page.waitForFunction(() => document.querySelectorAll(".tw-item").length === 5);
  const until = async (w, first) => { await w.page.waitForFunction(first => document.querySelector("#tw-item-0")?.dataset.item === `clip-${first}`, first); assert.deepEqual(await clips(w), run(first)); };

  await step("剪贴板：默认最近 5 条；指在外圈上滚，一直翻到最早那条，点一下贴的就是指着的", async w => {
    await w.open(); await w.tool("clipboard"); await ready(w); assert.deepEqual(await clips(w), run(1)); assert.match(await w.read(), /记着 137 条/);
    const reach = await w.page.locator(".tw-item-name").evaluateAll(nodes => { const wheel = document.querySelector(".tw-wheel").getBoundingClientRect(), far = (b, node) => (b.bottom > node.bottom + 1 ? 0 : Math.hypot(Math.max(Math.abs(b.left - wheel.left), Math.abs(b.right - wheel.left)), Math.max(Math.abs(b.top - wheel.top), Math.abs(b.bottom - wheel.top)))); return Math.max(...nodes.flatMap(node => { const text = document.createRange(); text.selectNodeContents(node); return [...text.getClientRects()].map(b => far(b, node.getBoundingClientRect())); })); }); // 第三行起是藏起来的，不量
    assert.ok(reach < SIZE.fanOuter - 4, `名字不碰外沿的滚动条：最远 ${reach}`); await w.item("clipboard", 2); await w.page.waitForTimeout(260);
    assert.deepEqual([...new Set((await w.sent("clipboard", "list")).map(one => one.limit))], [20], "呼出时只读前 20 条");
    await w.page.mouse.wheel(0, 40); await until(w, 2); assert.equal(await w.read(), "第 2–6 条，共 137 条"); assert.equal(await w.page.locator("#tw-item-2.is-on").count(), 1, "指着的格子不动"); assert.equal(await w.page.locator("#tw-tool-clipboard.is-on").count(), 1, "没有换到别的工具");
    await w.page.waitForTimeout(90); await w.page.mouse.wheel(0, -40); await until(w, 1); await w.page.waitForTimeout(90); await w.page.mouse.wheel(0, -40); await w.page.waitForTimeout(90); await until(w, 1);
    await w.page.mouse.wheel(0, 200); await until(w, 6); // 滚得快一次翻一屏
    for (let i = 0; i < 40; i++) { await w.page.mouse.wheel(0, 200); await w.page.waitForTimeout(80); }
    await until(w, 133); assert.equal(await w.read(), "第 133–137 条，共 137 条"); const limits = [...new Set((await w.sent("clipboard", "list")).map(one => one.limit))]; assert.deepEqual(limits, [20, 60, 180], "翻到哪读到哪");
    assert.match(await w.card(), /合成记录全文/); await w.clear(); await w.click(); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "pasteClip")); assert.equal((await w.sent("wheel", "pasteClip"))[0].id, 135);
    await w.open(); await w.tool("clipboard"); await ready(w); await until(w, 1); // 重新呼出从最近的摆起
  });

  await step("剪贴板：按住外圈拖也能翻，松手不算点；方向键走到头接着翻", async w => {
    await w.open(); await w.tool("clipboard"); await ready(w); await w.item("clipboard", 4); const axis = index("clipboard") * 36, slots = fanOf(5, axis).angles; await w.page.waitForTimeout(260);
    await w.page.mouse.down(); await w.page.mouse.move(...w.spot(SIZE.fan, slots[1]), { steps: 12 }); await until(w, 4); assert.equal(await w.page.locator("#tw-item-1.is-on").count(), 1, "高亮跟着指针"); await w.page.mouse.up(); await w.page.waitForTimeout(120);
    assert.equal((await w.sent("wheel", "pasteClip")).length, 0, "拖完松手不贴"); assert.equal((await w.sent("wheel", "close")).length, 0);
    await w.page.mouse.down(); await w.page.mouse.move(...w.spot(SIZE.icon, axis + 72), { steps: 12 }); await w.page.mouse.up(); await w.page.waitForTimeout(60); assert.equal(await w.page.locator("#tw-tool-clipboard.is-on").count(), 1, "拖出外圈也不会打开别的工具"); assert.equal((await w.sent("wheel", "open")).length, 0);
    await w.page.keyboard.press("Escape"); await w.clear(); await w.open(); for (let i = 0; i <= index("clipboard"); i++) await w.page.keyboard.press("ArrowRight"); await ready(w); await w.page.keyboard.press("ArrowDown"); for (let i = 0; i < 6; i++) await w.page.keyboard.press("ArrowRight");
    await until(w, 3); await w.page.locator("#tw-item-4.is-on").waitFor(); for (let i = 0; i < 9; i++) await w.page.keyboard.press("ArrowLeft"); await until(w, 1); await w.page.locator("#tw-item-0.is-on").waitFor(); assert.equal(await w.page.locator("#tw-tool-clipboard.is-on").count(), 1);
    await w.click(); assert.equal((await w.sent("wheel", "open")).length + (await w.sent("wheel", "pasteClip")).length + (await w.sent("wheel", "close")).length, 1, "拖过以后点击照常");
  });

  await step("剪贴板：贴的永远是亮着的那条：压着分界按下再滑几像素，滚完挪几像素就点，都一样；拖的时候偏出外圈也不误触", async w => {
    const axis = index("clipboard") * 36, fan = fanOf(5, axis), edge = (fan.angles[1] + fan.angles[2]) / 2, side = Math.sign(fan.angles[2] - fan.angles[1]);
    const lit = () => w.page.locator(".tw-item.is-on").getAttribute("data-item"), pasted = async () => { await w.page.waitForFunction(() => window.__sent.some(one => one.action === "pasteClip")); return `clip-${(await w.sent("wheel", "pasteClip"))[0].id}`; };
    const start = async () => { await w.clear(); await w.open(); await w.tool("clipboard"); await ready(w); await w.item("clipboard", 1); await w.page.waitForTimeout(260); };
    for (const px of [3, 6, 12, 19]) { // 从分界这边 2 像素按下，滑到那边
      const turn = px => (px / SIZE.fan) * (180 / Math.PI) * side;
      await start(); await w.page.mouse.move(...w.spot(SIZE.fan, edge - turn(2)), { steps: 6 }); assert.equal(await lit(), "clip-2");
      await w.page.mouse.down(); await w.page.mouse.move(...w.spot(SIZE.fan, edge - turn(2) + turn(px)), { steps: 3 }); await w.page.locator("#tw-item-2.is-on").waitFor(); assert.deepEqual(await clips(w), run(1), `滑 ${px} 像素不算拖`);
      const seen = await lit(); await w.page.mouse.up(); assert.equal(await pasted(), seen, `滑 ${px} 像素`); assert.equal(seen, "clip-3");
    }
    await start(); const near = w.spot(SIZE.fan, edge - side * 0.4), over = w.spot(SIZE.fan, edge + side * 0.4); await w.page.mouse.move(...near, { steps: 6 }); await w.page.mouse.wheel(0, 40); await until(w, 2); assert.equal(await lit(), "clip-3");
    await w.page.mouse.move(...over); await w.page.locator("#tw-item-2.is-on").waitFor(); const seen = await lit(); await w.click(); assert.equal(await pasted(), seen, "滚完挪几像素再点"); assert.equal(seen, "clip-4");
    // 从滚动条或内沿起拖，手先偏出外圈：照样是拖，松在哪都不办事
    const drags = [["滚动条起拖，松在圈外", SIZE.fanOuter - 2.7, SIZE.fanOuter + 4, SIZE.fanOuter + 4], ["滚动条起拖，偏出又回来", SIZE.fanOuter - 2.7, SIZE.fanOuter + 4, SIZE.fan], ["内沿起拖，偏出又回来", SIZE.fanIn + 4, SIZE.fanIn - 4, SIZE.fan], ["内沿起拖，松在隔壁工具上", SIZE.fanIn + 4, SIZE.fanIn - 4, SIZE.icon]];
    for (const [name, from, out, end] of drags) {
      await start(); const a = fan.angles[3], b = fan.angles[1], mid = a + (b - a) / 2;
      await w.page.mouse.move(...w.spot(from, a), { steps: 4 }); await w.page.mouse.down(); await w.page.mouse.move(...w.spot(out, a)); await w.page.mouse.move(...w.spot(out, mid), { steps: 5 }); await w.page.mouse.move(...w.spot(end, b), { steps: 5 });
      await until(w, 3); await w.page.mouse.up(); await w.page.waitForTimeout(160);
      for (const action of ["pasteClip", "close", "open"]) assert.equal((await w.sent("wheel", action)).length, 0, `${name}：${action}`); assert.equal(await w.page.locator("#tw-tool-clipboard.is-on").count(), 1, name);
    }
  });

  await step("斜着划向第二圈最边上，不会半路换成旁边的工具", async w => {
    await w.open(); await w.tool("prompts"); const seen = [];
    const from = point(SIZE.icon, 72), to = point(SIZE.fan, fanOf(await w.page.locator(".tw-item").count(), 72).angles[0]), at = await w.page.locator(".tw-wheel").evaluate(node => ({ x: parseFloat(node.style.left), y: parseFloat(node.style.top) }));
    for (let t = 0; t <= 1.001; t += 0.1) { await w.page.mouse.move(at.x + from.x + (to.x - from.x) * t, at.y + from.y + (to.y - from.y) * t); seen.push(await w.page.locator(".tw-tool.is-on").getAttribute("id")); }
    assert.deepEqual([...new Set(seen)], ["tw-tool-prompts"]); await w.page.locator("#tw-item-0.is-on").waitFor();
  });

  await step("键盘：方向键进第二圈，回车执行，选中的描边、报给读屏", async w => {
    await w.open(); for (let i = 0; i < 3; i++) await w.page.keyboard.press("ArrowRight"); await w.page.locator("#tw-tool-prompts.is-on").waitFor(); assert.equal(await w.page.getByRole("menu").getAttribute("aria-activedescendant"), "tw-tool-prompts");
    await w.page.keyboard.press("ArrowDown"); await w.page.keyboard.press("Tab"); await w.page.locator("#tw-item-1.is-on").waitFor(); assert.equal(await w.page.getByRole("menu").getAttribute("aria-activedescendant"), "tw-item-1");
    assert.equal(await w.page.locator("#tw-item-1 > :first-child").evaluate(node => getComputedStyle(node).outlineStyle), "solid"); assert.equal(await w.page.locator("#tw-tool-prompts .tw-mark").evaluate(node => getComputedStyle(node).outlineStyle), "none", "一次只描一处");
    await w.page.keyboard.press("Enter"); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "paste")); assert.equal((await w.sent("wheel", "paste"))[0].text, "乙的正文\n第二行", "置顶的甲在前，刚用过的乙第二");
  });

  for (const [width, height] of [[1280, 720], [1440, 900], [1920, 1080]]) await step(`靠边靠角都不出屏 ${width}×${height}`, async w => {
    for (const [x, y] of [[1, 1], [width - 1, 1], [1, height - 1], [width - 1, height - 1], [width / 2, 1], [1, height / 2]]) {
      await w.open(x, y); await w.tool("prompts"); await w.item("prompts", 0); await w.page.locator(".tw-card").waitFor(); await w.page.waitForTimeout(240);
      const out = await w.page.locator(".tw-tool, .tw-item, .tw-card, .tw-fan-face, .tw-key, .tw-outline").evaluateAll((nodes, [width, height]) => nodes.map(node => ({ name: node.getAttribute("class"), r: node.getBoundingClientRect() })).filter(({ r }) => r.left < -1 || r.top < -1 || r.right > width + 1 || r.bottom > height + 1).map(one => one.name), [width, height]);
      assert.deepEqual(out, [], `${x},${y} 出屏`);
    }
  }, { width, height });

  await step("减少动态效果：流光不转，第二圈不滑，只淡入", async w => {
    await w.open(); await w.tool("notes");
    assert.deepEqual(await w.page.evaluate(() => [".tw-flow", ".tw-slab", ".tw-wheel"].map(name => getComputedStyle(document.querySelector(name)).animationName)), ["none", "tw-fade", "tw-fade"]);
    await w.along("notes", "learning"); assert.equal(await w.page.locator(".tw-slab.is-swing").evaluate(node => getComputedStyle(node).animationName), "tw-fade", "换工具也不滑");
  }, { reducedMotion: "reduce" });

  await step("玻璃：外壳会垫时把形状发过去，跟着工具和详情卡变；旧版外壳不认识就不发，底下自己补一层实色", async w => {
    const last = async () => (await w.sent("wheel", "glass")).at(-1);
    await w.open(); await w.tool("prompts"); await w.item("prompts", 0); assert.equal((await w.sent("wheel", "glass")).length, 0); assert.equal(await w.page.locator(".tw-veil").first().evaluate(node => getComputedStyle(node).display), "inline");
    let release; const gate = new Promise(done => { release = done; }); await w.page.route("**/api/disk-slim", async route => { await gate; await route.fulfill({ contentType: "application/json", body: JSON.stringify({ installed: true, state: "fresh", level: "low", availableBytes: 9e9 }) }); });
    await w.clear(); const at = await w.open(720, 430, { glass: true }), first = await last(); assert.equal(await w.page.locator(".tw-veil").first().evaluate(node => getComputedStyle(node).display), "none");
    assert.deepEqual(first.parts.map(one => one.id), ["dial"]); assert.deepEqual(first.parts[0].box, [at.x - SIZE.lug, at.y - SIZE.lug, SIZE.lug * 2, SIZE.lug * 2]); assert.equal(first.parts[0].outline.length, 2, "圆心是空的");
    const order = (await w.sent("wheel")).map(one => one.action); assert.ok(order.indexOf("glass") < order.indexOf("shown"), "先铺玻璃再露出来");
    for (const [i, r] of [[0, SIZE.lug], [1, SIZE.hole]]) { const flat = first.parts[0].outline[i], far = flat.filter((_, k) => k % 2 === 0).map((x, k) => Math.hypot(x - SIZE.lug, flat[k * 2 + 1] - SIZE.lug)); assert.ok(Math.abs(Math.max(...far) - r) < 0.2, `第 ${i} 圈半径 ${Math.max(...far)}`); assert.ok(flat.length < 4000); }
    await w.tool("prompts"); let now = await last(); assert.deepEqual(now.parts.map(one => one.id), ["dial", "fan"]); assert.deepEqual(now.parts[1].enter, { scale: 0.975 }, "第一次原地张开");
    await w.item("prompts", 0); await w.page.waitForTimeout(150); now = await last(); assert.deepEqual(now.parts.map(one => one.id), ["dial", "fan", "card"]);
    const box = await w.page.locator(".tw-card").boundingBox(); [box.x, box.y, box.width, box.height].forEach((v, i) => assert.ok(Math.abs(v - now.parts[2].box[i]) < 0.6, "玻璃和详情卡一样大"));
    await w.along("prompts", "diskslim"); now = await last(); assert.deepEqual(now.parts.map(one => one.id), ["dial", "fan"]); assert.equal(now.parts[1].key, String(index("diskslim"))); assert.deepEqual(now.parts[1].enter, { turn: -9 }, "顺时针换工具，从逆时针那一侧滑过来"); assert.equal(await w.page.locator(".tw-slab").evaluate(node => node.style.getPropertyValue("--swing")), "-9deg", "网页和玻璃往同一边滑");
    await w.tool("prompts"); await w.item("prompts", 0); await w.page.waitForTimeout(150);
    const many = (await w.sent("wheel", "glass")).length; release(); await w.page.locator("#tw-tool-diskslim .tw-badge", { hasText: "!" }).waitFor(); await w.page.waitForTimeout(80); assert.equal((await w.sent("wheel", "glass")).length, many, "重画但形状没变，不重发");
    const tall = (await last()).parts[2].box[3]; await w.page.locator(".tw-card").evaluate(node => { node.style.paddingBottom = "60px"; }); await w.page.waitForTimeout(80); assert.ok((await last()).parts[2].box[3] > tall + 20, "卡片自己变高，玻璃跟着变高");
  });

  await step("玻璃的两条退路：外壳说形状不对就撤掉、改画近实色；旧系统的模糊层不会滑，两边都只淡入", async w => {
    const veil = () => w.page.locator(".tw-veil").first().evaluate(node => getComputedStyle(node).display);
    await w.page.evaluate(() => { window.__state.refuse = true; }); await w.open(720, 430, { glass: true }); await w.page.locator(".tw-wheel.is-flat").waitFor({ state: "attached" }); assert.equal(await veil(), "inline"); assert.deepEqual((await w.sent("wheel", "glass")).at(-1).parts, []);
    const many = (await w.sent("wheel", "glass")).length; await w.tool("prompts"); assert.equal((await w.sent("wheel", "glass")).length, many, "这一次不再发");
    await w.page.evaluate(() => { window.__state.refuse = false; }); await w.open(720, 430, { glass: true, still: true }); assert.equal(await veil(), "none", "下一次打开重新试");
    await w.tool("prompts"); await w.along("prompts", "diskslim"); assert.deepEqual((await w.sent("wheel", "glass")).at(-1).parts[1].enter, {}); assert.equal(await w.page.locator(".tw-slab").evaluate(node => getComputedStyle(node).animationName), "tw-fade");
  });

  await step("数据晚到：条目变多以后，高亮、玻璃都跟着选中的那一条", async w => {
    let release; const gate = new Promise(done => { release = done; });
    await w.page.route("**/api/organizer", async route => { await gate; await route.fulfill({ contentType: "application/json", body: JSON.stringify({ available: true, downloads: "/合成/下载", runs: [{ id: "r", canUndo: true, moved: 2, unsure: 0, undone: 0, folder: "/合成/下载", at: ago(60), steps: [] }] }) }); });
    await w.open(720, 430, { glass: true }); for (let i = 0; i <= index("organizer"); i++) await w.page.keyboard.press("ArrowRight"); await w.page.keyboard.press("ArrowDown"); await w.page.locator("#tw-item-0.is-on").waitFor(); assert.equal(await w.page.locator(".tw-item").count(), 1);
    const was = (await w.sent("wheel", "glass")).at(-1).parts[1].outline[0].length;
    release(); await w.page.waitForFunction(() => document.querySelectorAll(".tw-item").length === 3); await w.page.waitForTimeout(350);
    assert.equal(await w.page.locator(".tw-thumb").evaluate(node => node.style.transform), `rotate(${fanOf(3, index("organizer") * 36).angles[0]}deg)`, "高亮盖在选中的那一条上"); assert.ok((await w.sent("wheel", "glass")).at(-1).parts[1].outline[0].length > was + 40, "玻璃也变长");
  });

  await step("正在处理：停在原处写着在办，挪开也看得到", async w => {
    let release; const gate = new Promise(done => { release = done; });
    await w.page.route("**/api/ai-settings", async route => { await gate; await route.fulfill({ contentType: "application/json", body: "{}" }); });
    await w.open(); await w.tool("settings"); await w.page.waitForFunction(() => document.querySelectorAll(".tw-item").length === 3); await w.item("settings", 0); await w.click();
    await w.page.locator(".tw-card", { hasText: "正在处理…" }).waitFor(); assert.equal(await w.page.locator(".tw-card-foot .lucide-check").count(), 0, "没办完不打勾");
    await w.tool("clipboard"); assert.match(await w.card(), /正在处理…/); release(); await w.page.locator(".tw-said").waitFor();
  });

  // 文件整理整套在盘上办（#256）：接口是合成的，真整理服务那边在 organizer-downloads.test.mjs 里走
  const sorter = async w => {
    const id = n => `00000000-0000-4000-8000-00000000000${n}`, asked = [], kept = { runs: [], fail: null, jobs: {} }, reply = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    const names = ["花园", "食谱", "旅行", "读书", "宠物", "健身"], files = [...names.flatMap((folder, i) => [1, 2].map(n => ({ id: `f${i}${n}`, name: `${folder}${n}.md`, excerpt: `${folder}的开头 ${n}`, shot: false, hold: null, clear: false }))), { id: "s1", name: "截屏1.png", excerpt: "", shot: true, hold: null, clear: false }, { id: "h1", name: "刚下载.md", excerpt: "", shot: false, hold: "recent", clear: false }];
    const scan = { id: "scan", folder: "/合成/Downloads", folders: names.slice(1), skipped: {}, managed: true, waiting: 0, filed: 0, examples: [], files };
    const items = files.filter(file => file.id !== "h1").map(file => ({ id: file.id, from: file.name, name: file.name, folder: file.shot ? "截屏" : file.name.slice(0, 2), reason: "合成", tags: [], drop: [], marks: false, note: "", changed: true, ...(file.name.startsWith("花园") && { isNew: true }) }));
    kept.jobs[id(1)] = { result: scan, progress: "正在读 14 个文件的开头" }; kept.jobs[id(2)] = { result: { id: "plan", folder: scan.folder, by: { name: "Claude", access: "替身", model: "合成" }, lost: 0, managed: true, items, folders: names.slice(1) }, progress: "已归类 0 / 12" };
    await w.page.route("**/api/organizer", route => reply(route, { available: true, downloads: scan.folder, executor: "claude", pending: 13, runs: kept.runs }));
    await w.page.route("**/api/organizer/**", async route => {
      const url = new URL(route.request().url()).pathname, input = route.request().method() === "POST" ? route.request().postDataJSON() : null, job = url.match(/jobs\/([^/]+)(\/cancel)?$/);
      if (job) { if (job[2]) { asked.push(["cancel"]); return reply(route, { id: job[1], state: "failed", error: "已取消" }); } const one = kept.jobs[job[1]]; await one.gate; return reply(route, one.done === false ? { id: job[1], state: "running", progress: one.progress } : { id: job[1], state: "done", result: one.result }); }
      const action = url.split("/").pop(); asked.push([action, input]);
      if (kept.gone) { const error = kept.gone; kept.gone = null; return reply(route, { error }, 410); }
      if (action === "apply") await kept.slow;
      if (kept.fail) { const error = kept.fail; kept.fail = null; return reply(route, { error }, 409); }
      if (action === "scan" || action === "plan") return reply(route, { id: id(action === "scan" ? 1 : 2), state: "running" });
      if (action === "apply") { kept.runs = [{ id: "r1", at: new Date().toISOString(), folder: scan.folder, canUndo: true, moved: input.items.length, unsure: 0, undone: 0, steps: [] }]; return reply(route, { ...kept.runs[0], cleared: 0, steps: input.items.map(() => ({ state: "moved" })) }); }
      if (action === "undo") { const run = kept.partial ? { canUndo: true, undone: 1, moved: 1, unsure: 0 } : { canUndo: false, undone: 9, moved: 0, unsure: 0 }; if (!kept.partial) kept.runs = []; return reply(route, run); }
      return route.abort();
    });
    const names2 = () => w.page.locator(".tw-item-name").allTextContents(), go = async text => { const i = (await names2()).findIndex(one => one.includes(text)); assert.ok(i >= 0, `第二圈没有「${text}」：${await names2()}`); await w.item("organizer", i); }, see = text => w.page.locator(".tw-item", { hasText: text }).waitFor();
    // 照真鼠标的节奏滑过去（在页面里发，机器忙的时候也不会中途停住）
    const glide = async (x, y) => { await w.page.evaluate(async ([x, y]) => { const on = document.querySelector(".tw-item.is-on").getBoundingClientRect(), x0 = on.x + on.width / 2, y0 = on.y + on.height / 2; for (let i = 1; i <= 24; i++) { const clientX = x0 + ((x - x0) * i) / 24, clientY = y0 + ((y - y0) * i) / 24; document.elementFromPoint(clientX, clientY).dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX, clientY })); if (i % 3 === 0) await new Promise(done => setTimeout(done, 8)); } }, [x, y]); await w.page.mouse.move(x, y); };
    return { asked, kept, names: names2, go, see, glide, settle: () => w.page.waitForTimeout(550), again: async () => { await w.page.waitForTimeout(450); await w.click(); }, close: () => w.page.evaluate(() => window.dispatchEvent(new CustomEvent("dw-wheel", { detail: { type: "close" } }))) };
  };

  await step("文件整理在盘上走全程：不开大窗口；收起了接着办、办完在鼠标旁说；点头才发，再点一次才动；能翻能去掉；撤销（#256）", async w => {
    const o = await sorter(w); let open; o.kept.jobs[Object.keys(o.kept.jobs)[0]].gate = new Promise(done => { open = done; });
    await w.open(); await w.tool("organizer"); await o.see("整理「下载」"); await o.go("整理「下载」"); assert.equal(await w.page.locator(".tw-card").getAttribute("class").then(name => /is-left/.test(name)), true, "卡片和第二圈放同一边"); await w.click();
    await o.see("正在看文件"); assert.deepEqual(await o.names(), ["正在看文件", "停下"]); assert.match(await w.card(), /可以先收起轮盘/); await o.close(); open();
    await w.page.waitForFunction(() => window.__sent.some(one => one.action === "say" && /「下载」看完了/.test(one.text)));
    await w.clear(); await w.open(); await w.page.locator("#tw-tool-organizer .tw-badge", { hasText: "待" }).waitFor(); await w.tool("organizer"); assert.equal(await w.read(), "等你点头"); assert.deepEqual(await o.names(), ["发给 Claude · 12 个", "最近 7 天的 1 个", "先不整理"]);
    await o.go("最近 7 天的"); await w.click(); await o.go("发给 Claude · 13 个"); assert.match(await w.card(), /13 个发给 Claude[\s\S]*1 个截屏直接进「截屏」，不发/); assert.deepEqual(o.asked.map(one => one[0]), ["scan"], "点头前没发");
    await w.page.locator(".tw-row-name", { hasText: "食谱1.md" }).click(); await w.page.locator(".tw-row-more", { hasText: "食谱的开头 1" }).waitFor(); await w.page.getByRole("checkbox", { name: "把 食谱1.md 发给 AI" }).click(); await o.see("发给 Claude · 12 个");
    await w.page.locator(".tw-do").click(); await o.see("旅行 · 2"); // 点卡片末行等于点那一格
    const plan = o.asked.find(one => one[0] === "plan")[1]; assert.equal(plan.files.includes("f11"), false, "去掉勾的不发"); assert.equal(plan.files.includes("h1"), true); assert.equal(plan.executor, "claude");
    assert.equal((await o.names()).length, 7); assert.deepEqual((await o.names()).slice(-2), ["执行 11 个", "不要这份"]); await o.settle();
    // 朝卡片走，路过的格子不抢；到了卡片上换去处、去掉一个
    await o.go("宠物 · 2"); const box = await w.page.locator(".tw-card").boundingBox(); await o.glide(box.x + box.width - 40, box.y + box.height / 2); await w.page.waitForTimeout(320); assert.match(await w.card(), /^宠物/, "还是这一组");
    await w.page.locator(".tw-row-name", { hasText: "宠物1.md" }).click(); await w.page.locator(".tw-chip", { hasText: "食谱" }).click(); assert.match(await w.card(), /改放「食谱」/); await w.page.getByRole("checkbox", { name: "执行 宠物2.md 这一条" }).click(); await o.see("宠物 · 1/2"); await o.see("执行 10 个");
    await o.go("宠物"); await w.page.waitForTimeout(260); for (let i = 0; i < 3; i++) { await w.page.mouse.wheel(0, 200); await w.page.waitForTimeout(110); } await o.see("花园 · 2"); assert.match(await w.read(), /^第 3–7 组，共 7 组$/); assert.deepEqual((await o.names()).slice(-2), ["执行 10 个", "不要这份"], "翻到哪「执行」都在");
    await o.go("花园"); assert.match(await w.card(), /建议新建「花园」[\s\S]*点一下才会新建/); assert.equal(await w.page.locator(".tw-item.is-none", { hasText: "花园" }).count(), 1); await w.click(); await o.see("执行 12 个"); await o.go("截屏"); await w.click(); await o.see("执行 11 个");
    await w.page.mouse.move(...w.spot(SIZE.fanOuter + 40, 170)); await o.go("执行"); assert.match(await w.card(), /新建文件夹：「花园」[\s\S]*2 个不动/); await w.click(); assert.match(await w.card(), /再点一次就动文件/); await w.click(); await w.page.waitForTimeout(100); assert.equal(o.asked.some(one => one[0] === "apply"), false, "点一次还没动，手快双击也不算"); await o.again();
    await w.page.locator(".tw-said.is-ok", { hasText: "整理好了 11 个文件" }).waitFor(); const sent = o.asked.find(one => one[0] === "apply")[1]; assert.equal(sent.plan, "plan"); assert.deepEqual(sent.items.find(one => one.id === "f41"), { id: "f41", folder: "食谱", name: "宠物1.md" }); assert.equal(sent.items.some(one => ["f42", "s1"].includes(one.id)), false);
    await o.see("撤销上次整理"); await o.settle(); await o.go("撤销上次整理"); await w.click(); assert.match(await w.card(), /再点一次就执行/); await o.again(); await w.page.locator(".tw-said.is-ok", { hasText: "已撤销，9 个文件回到原位" }).waitFor();
    assert.equal((await w.sent("wheel", "open")).length, 0, "从头到尾没开大窗口"); assert.equal(await w.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  });

  await step("文件整理在盘上：没办成停在原处说清楚，再点照样先问；整理到一半点进页面，清单和方案跟着过去；1280 宽也放得下", async w => {
    const o = await sorter(w); o.kept.runs = [{ id: "r0", at: ago(60), folder: "/合成/Downloads", canUndo: true, moved: 2, unsure: 0, undone: 0, steps: [] }]; o.kept.partial = true;
    await w.open(); await w.tool("organizer"); await o.see("撤销上次整理"); await o.go("撤销上次整理"); await w.click(); await o.again(); await w.page.locator(".tw-said.is-bad", { hasText: "还有 1 个放不回去" }).waitFor(); await o.settle(); await o.go("撤销上次整理"); await w.click(); assert.match(await w.card(), /再点一次就执行/); assert.equal(o.asked.filter(one => one[0] === "undo").length, 1);
    await o.go("整理访达"); await w.click(); await o.see("发给 Claude"); assert.equal(o.asked.find(one => one[0] === "scan")[1].folder, "/合成/资料"); await o.settle();
    o.kept.fail = "执行方已经换成 Codex，还没有发出去。看清楚后再点一次"; await o.go("发给 Claude"); await w.click(); await w.page.locator(".tw-said.is-bad", { hasText: "已经换成 Codex" }).waitFor(); await o.see("发给 Claude"); await o.settle(); await o.go("最近 7 天的"); await o.go("发给 Claude"); await w.click(); await o.see("不要这份");
    const card = await w.page.locator(".tw-card").boundingBox(); assert.ok(card.x >= 0 && card.width >= 300, `卡片 ${JSON.stringify(card)}`);
    // 说明再长，末行也不被挤出卡片：清单自己让位
    assert.deepEqual(await w.page.evaluate(() => { const card = document.querySelector(".tw-card"), list = card.querySelector(".tw-rows"); if (!list) return "没有清单"; const row = list.children[0], fact = document.createElement("div"); for (let i = 0; i < 30; i++) list.append(row.cloneNode(true)); fact.style.height = "230px"; list.before(fact); const box = card.getBoundingClientRect(), foot = card.querySelector(".tw-do").getBoundingClientRect(), out = [card.scrollHeight <= card.clientHeight, foot.bottom <= box.bottom - 10, list.clientHeight >= 90]; return out; }), [true, true, true]);
    await w.clear(); await w.tool("organizer"); await w.click(); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "open")); const [{ page, detail }] = await w.sent("wheel", "open"); assert.equal(page, "organizer"); assert.equal(detail.scan.id, "scan"); assert.equal(detail.plan.id, "plan"); assert.deepEqual(detail.off, ["h1"]);
    w.errors.length = 0; // 故意造的 409 会在控制台留一条
  }, { width: 1280, height: 800 });

  await step("文件整理在盘上：网页发了新版，手上这份照样用到完、办完才换；服务那边真没有了才从头来", async w => {
    const o = await sorter(w), reloads = async () => (await w.sent("wheel", "reload")).length, said = text => w.page.waitForFunction(text => window.__sent.some(one => one.action === "say" && one.text.includes(text)), text), first = Object.keys(o.kept.jobs)[0]; let open;
    await w.page.route(app.url + "/", route => route.fulfill({ contentType: "text/html", body: '<script type="module" src="/assets/index-new.js"></script>' }));
    // 先发的新版，后开始整理：在读、等点头、看方案的时候收起都不换网页，也不说作废
    o.kept.jobs[first].gate = new Promise(done => { open = done; }); await w.open(); await w.page.waitForTimeout(150); await w.tool("organizer"); await o.see("整理「下载」"); await o.go("整理「下载」"); await w.click(); await o.see("停下"); await o.close(); open(); await said("看完了");
    await w.open(); await w.page.waitForTimeout(150); assert.equal(await w.page.locator(".tw-said").count(), 0, "没说作废"); await w.tool("organizer"); await o.see("发给 Claude"); await o.close(); await w.page.waitForTimeout(150); assert.equal(await reloads(), 0, "等点头时不换");
    await w.open(); await w.tool("organizer"); await o.settle(); await o.go("发给 Claude"); await w.click(); await o.see("不要这份"); await o.close(); await w.page.waitForTimeout(150); assert.equal(await reloads(), 0, "看方案时不换");
    await w.open(); await w.page.waitForTimeout(150); await w.tool("organizer"); await o.see("不要这份"); assert.equal(o.asked.filter(one => one[0] === "plan").length, 1, "没有白问第二次");
    o.kept.slow = new Promise(done => { open = done; }); await o.settle(); await o.go("执行"); await w.click(); await o.again(); await o.see("正在整理"); await o.close(); await w.page.waitForTimeout(150); assert.equal(await reloads(), 0, "在动文件时不换"); open(); await said("整理好了");
    await w.page.waitForFunction(() => window.__sent.some(one => one.action === "reload")); assert.equal(await reloads(), 1, "办完了，趁收着换上");
    // 服务重启过，清单在那边没有了：说清楚，从头来
    await w.clear(); await w.open(); await w.page.waitForTimeout(150); await w.tool("organizer"); await o.see("整理「下载」"); await o.settle(); await o.go("整理「下载」"); await w.click(); await o.see("发给 Claude"); await o.settle(); o.kept.gone = "文件清单过期了，请重新读取文件夹"; await o.go("发给 Claude"); await w.click();
    await w.page.locator(".tw-said.is-bad", { hasText: "清单过期了" }).waitFor(); await o.see("整理「下载」"); await o.close(); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "reload"));
    w.errors.length = 0; // 故意造的 410 会在控制台留一条
  });

  await step("按住回车不放：停在「等你点头」和「再点一次」，不会自己发给 AI，也不会一下就执行（#256）", async w => {
    const o = await sorter(w), done = name => o.asked.filter(one => one[0] === name).length, hold = async ms => { for (let t = 0; t < ms; t += 40) { await w.page.keyboard.down("Enter"); await w.page.waitForTimeout(40); } };
    await w.open(); await w.tool("organizer"); await o.see("整理「下载」"); await w.page.keyboard.press("ArrowDown"); await w.page.locator("#tw-item-0.is-on", { hasText: "整理「下载」" }).waitFor();
    await hold(1600); await o.see("发给 Claude"); assert.deepEqual([done("scan"), done("plan")], [1, 0], "清单出来以后还按着，也没有发"); await w.page.keyboard.up("Enter");
    await w.page.keyboard.press("Enter"); await o.see("不要这份"); assert.equal(done("plan"), 1, "松开再按才发"); await o.settle();
    for (let i = 0; i < 12 && !(await w.page.locator(".tw-item.is-on", { hasText: "执行" }).count()); i++) { await w.page.keyboard.press("ArrowRight"); await w.page.waitForTimeout(40); }
    await hold(800); await w.page.locator(".tw-item.is-armed").waitFor(); assert.equal(done("apply"), 0, "按着不放只算第一下"); await w.page.keyboard.up("Enter"); await w.page.keyboard.press("Enter"); await w.page.locator(".tw-said.is-ok", { hasText: "整理好了" }).waitFor(); assert.equal(done("apply"), 1);
  });

  await step("发布了新版网页：收起后请外壳重新加载；没换就不动", async w => {
    const close = () => w.page.evaluate(() => window.dispatchEvent(new CustomEvent("dw-wheel", { detail: { type: "close" } })));
    await w.open(); await w.page.waitForTimeout(150); await close(); await w.page.waitForTimeout(100); assert.equal((await w.sent("wheel", "reload")).length, 0);
    await w.page.route(app.url + "/", route => route.fulfill({ contentType: "text/html", body: '<script type="module" src="/assets/index-new.js"></script>' }));
    await w.open(); await w.page.waitForTimeout(150); assert.equal((await w.sent("wheel", "reload")).length, 0, "开着的时候不换"); await close(); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "reload"));
  });

  await step("一次读不成：如实说没读到，点一下重试", async w => {
    await w.page.route("**/api/organizer", route => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "合成故障" }) }));
    await w.open(); await w.tool("organizer"); await w.page.locator(".tw-item", { hasText: "没读到" }).waitFor(); await w.item("organizer", 0); assert.match(await w.card(), /合成故障[\s\S]*点一下重试/);
    await w.page.unroute("**/api/organizer"); await w.click(); await w.page.locator(".tw-item", { hasText: "没读到" }).waitFor({ state: "detached" });
    w.errors.length = 0; // 故意造的 500 会在控制台留一条
  });

  // 主窗口这一侧：外壳先放好要接着办的事，再切到那一页
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }), page = await context.newPage(), asked = [];
    await page.route("**/api/organizer/scan", route => { asked.push(route.request().postDataJSON()); return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "合成：不读真实文件夹" }) }); });
    const rest = []; page.on("request", request => { if (/\/organizer\/(plan|apply|choose)/.test(request.url())) rest.push(request.url()); });
    await page.goto(app.url + "/#home"); await page.locator("h1, h2").first().waitFor();
    const hand = (name, detail) => page.evaluate(([name, detail]) => { window.dwHandoff = detail ? { page: name, detail, at: Date.now() } : null; location.hash = "#" + name; window.dispatchEvent(new Event("dw-handoff")); }, [name, detail]);
    const files = [{ id: "f1", name: "合成甲.md", size: 1, mtime: 1, excerpt: "开头", shot: false, hold: null, clear: false }, { id: "f2", name: "合成乙.md", size: 1, mtime: 1, excerpt: "", shot: false, hold: "recent", clear: false }], scan = { id: "s", folder: "/合成/Downloads", folders: [], skipped: {}, managed: true, waiting: 0, filed: 0, examples: [], files };
    await hand("organizer", { scan, off: ["f2"], examples: true, plan: null }); await page.getByRole("heading", { name: "会发给 Claude 的内容" }).waitFor(); await page.locator(".nt-facts-list strong", { hasText: "1" }).first().waitFor();
    const PLAN = { id: "p", folder: scan.folder, managed: true, lost: 0, by: null, folders: ["资料"], items: [{ id: "f1", from: "合成甲.md", name: "合成甲.md", folder: "资料", home: "资料", kind: "folder", reason: "合成", tags: [], drop: [], changed: true }] }; await hand("organizer", { scan, off: ["f2"], examples: true, plan: PLAN });
    await page.getByRole("heading", { name: "方案", exact: true }).waitFor(); await page.getByRole("button", { name: "执行 1 条" }).waitFor(); assert.equal(asked.length, 0, "接着盘上那份，不用重读");
    // 在页面上手写了名字，又从盘上点进来一次：同一份方案，不冲掉
    const typed = page.getByLabel("合成甲.md 的新名字"); await page.locator("details", { has: typed }).evaluateAll(nodes => nodes.forEach(node => { node.open = true; })); await typed.fill("手写的名字.md"); await hand("organizer", { scan, off: ["f2"], examples: true, plan: PLAN }); await page.waitForTimeout(200); assert.equal(await page.locator("input").evaluateAll(nodes => nodes.some(node => node.value === "手写的名字.md")), true, "手写的名字还在");
    await hand("home", null); await hand("organizer", null); await page.waitForTimeout(200); assert.equal(asked.length, 0, "平常打开页面不会自己读"); assert.deepEqual(rest, [], "没有自己往下走");
    await context.close(); console.log("PASS 交给页面接着办：带着清单和方案过去接得住，平常打开不会自己跑");
  }

  // 浏览器里直接打开：能看样子，外壳才能做的如实说明
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); await page.goto(app.url + "/#/wheel"); await page.locator(".tw-tool").first().waitFor();
    assert.equal(await page.locator(".tw-tool").count(), 10); await page.keyboard.press("ArrowLeft"); await page.keyboard.press("ArrowLeft"); await page.locator(".tw-item", { hasText: "要用桌面应用" }).waitFor();
    await page.keyboard.press("Escape"); await page.getByRole("button", { name: "再打开工具轮盘" }).click(); await page.locator(".tw-tool").first().waitFor(); await page.close(); console.log("PASS 浏览器里打开：看得到样子，桌面应用才能做的说明白");
  }
} finally { await browser.close(); await app.close(); }
