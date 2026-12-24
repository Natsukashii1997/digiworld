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
  const now = Date.now(), items = Array.from({ length: 13 }, (_, i) => ({ id: i + 1, kind: i === 1 ? "link" : i === 2 ? "file" : "text", title: i === 1 ? "https://www.example.com/a" : i === 2 ? "/合成/报告.pdf" : `合成记录 ${i + 1}`, at: now - i * 60000, appName: "示例应用" }));
  const state = window.__state = { paused: false, floats: 1, enabled: true, trusted: true, copied: { text: "https://example.com/合成", reason: "" } };
  window.__sent = [];
  const on = (name, reply) => ({ postMessage: async message => { window.__sent.push({ to: name, ...message }); return reply(message); } });
  window.webkit = { messageHandlers: {
    dwWheel: on("wheel", ({ action, parts }) => (action === "glass" && state.refuse && parts.length ? Promise.reject(Error("玻璃的形状不对")) : action === "clipboard" ? state.copied : ["paste", "pasteClip"].includes(action) ? { ok: true, pasted: state.trusted } : { ok: true })),
    dwClipboard: on("clipboard", ({ action }) => { if (action === "pause") state.paused = true; if (action === "resume") state.paused = false; return { items, text: "合成记录全文", status: { access: "allowed", paused: state.paused, total: 13, accessibility: true } }; }),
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
      await page.evaluate(detail => window.dispatchEvent(new CustomEvent("dw-wheel", { detail })), { type: "open", seq: id, x, y, area: box, app: "ChatGPT", accessibility: true, ...extra });
      await page.waitForFunction(id => window.__sent.some(one => one.action === "shown" && one.seq === id), id);
      Object.assign(at, await page.locator(".tw-wheel").evaluate(node => ({ x: parseFloat(node.style.left), y: parseFloat(node.style.top) })));
      return at;
    },
    spot: (r, a) => { const p = point(r, a); return [at.x + p.x, at.y + p.y]; },
    async tool(id) { await page.mouse.move(at.x, at.y); await page.mouse.move(...self.spot(SIZE.icon, index(id) * 36), { steps: 5 }); await page.locator(`#tw-tool-${id}.is-on`).waitFor(); await page.waitForTimeout(60); },
    // 第几条：按这一页实际有几条算位置，顺着图标的方向划出去
    async item(id, i) {
      const count = await page.locator(".tw-dot").count() ? 6 : await page.locator(".tw-item").count();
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
    assert.equal(await w.read(), "2 条提示词"); assert.match(await w.card(), /合成提示词乙[\s\S]*还没用过[\s\S]*乙的正文\n第二行[\s\S]*剪贴板里也换成这一段[\s\S]*点一下贴进 ChatGPT/);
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

  await step("记一条：盘上写完 ⌘ 回车存进随手记；Esc 先收输入框，草稿留着", async w => {
    await w.open(); await w.tool("notes"); await w.item("notes", 0); await w.click();
    const input = w.page.getByLabel("记一条").last(); await input.waitFor(); await w.page.keyboard.type("盘上记的一条");
    await w.page.keyboard.press("Escape"); await w.page.locator(".tw-compose").waitFor({ state: "detached" }); assert.equal((await w.sent("wheel", "close")).length, 0, "第一下 Esc 只收输入框");
    await w.tool("notes"); await w.item("notes", 0); await w.click(); await w.page.locator("#tw-note").waitFor(); await w.page.keyboard.type("，接着写"); assert.equal(await w.page.locator("#tw-note").inputValue(), "盘上记的一条，接着写", "有草稿时光标在最后");
    await w.page.locator("#tw-note").press("Meta+Enter"); await w.page.locator(".tw-said", { hasText: "已存到随手记" }).waitFor();
    assert.equal((await app.repository.read()).notes.find(note => note.text.startsWith("盘上记的"))?.text, "盘上记的一条，接着写");
    await w.page.waitForFunction(() => window.__sent.some(one => one.to === "wheel" && one.action === "close")); assert.equal(await w.page.evaluate(() => localStorage.getItem("dw-wheel-draft")), null);
  });

  await step("刚存完一条马上再记：不会写到一半自己收起；正在存的时候接着打的字留着", async w => {
    const again = async () => { await w.tool("notes"); await w.item("notes", 0); await w.click(); await w.page.locator("#tw-note").waitFor(); };
    await w.open(); await again(); await w.page.keyboard.type("第一条"); await w.page.keyboard.press("Meta+Enter"); await w.page.locator(".tw-said", { hasText: "已存到随手记" }).waitFor();
    await again(); await w.page.keyboard.type("第二条写得久一点", { delay: 160 }); assert.equal((await w.sent("wheel", "close")).length, 0, "上一条的自动收起不能关掉正在写的"); assert.equal(await w.page.locator("#tw-note").inputValue(), "第二条写得久一点");
    await w.page.route("**/api/**", async route => { if (route.request().method() !== "GET") await new Promise(done => setTimeout(done, 400)); await route.continue(); });
    await w.page.keyboard.press("Meta+Enter"); await w.page.keyboard.type("，后半句"); await w.page.waitForFunction(() => document.querySelector("#tw-note")?.value === "，后半句"); assert.equal(await w.page.evaluate(() => localStorage.getItem("dw-wheel-draft")), "，后半句"); await w.page.locator(".tw-said", { hasText: "刚才那段已存" }).waitFor();
    await w.page.evaluate(() => localStorage.removeItem("dw-wheel-draft"));
  });

  await step("上一件事还没办完就开始写便签：等它办完也不收", async w => {
    await w.page.route("**/api/**", async route => { if (route.request().method() !== "GET") await new Promise(done => setTimeout(done, 600)); await route.continue(); });
    await w.open(); await w.tool("notes"); await w.item("notes", 1); await w.click(); await w.item("notes", 0); await w.click(); await w.page.locator("#tw-note").waitFor(); assert.equal(await w.page.locator(".tw-said").count(), 0, "这时上一件还没办完");
    await w.page.locator("#tw-note").pressSequentially("等结果的时候写的", { delay: 220 }); await w.page.locator(".tw-said", { hasText: "已存到随手记" }).waitFor(); await w.page.waitForTimeout(400);
    assert.equal((await w.sent("wheel", "close")).length, 0); assert.equal(await w.page.locator("#tw-note").inputValue(), "等结果的时候写的"); await w.page.evaluate(() => localStorage.removeItem("dw-wheel-draft"));
  });

  await step("按 Esc 收起的那一瞬间又按回车：刚取消的不会执行", async w => {
    await w.open(); await w.tool("prompts"); await w.item("prompts", 0); await w.page.keyboard.press("Escape"); await w.page.keyboard.press("Enter"); await w.click(); await w.page.waitForTimeout(120);
    assert.deepEqual((await w.sent("wheel")).filter(one => ["paste", "open", "close"].includes(one.action)).map(one => one.action), ["close"]);
  });

  await step("存剪贴板：指到只是预览，停一下才读；划过不读", async w => {
    await w.open(); await w.tool("notes"); await w.clear();
    const row = fanOf(6, 0).angles; await w.page.mouse.move(...w.spot(SIZE.fan, row[1])); await w.page.mouse.move(...w.spot(SIZE.fan, row[3]), { steps: 3 }); await w.page.waitForTimeout(150);
    assert.equal((await w.sent("wheel", "clipboard")).length, 0, "只是路过就读了剪贴板");
    await w.item("notes", 1); await w.page.locator(".tw-card-text", { hasText: "https://example.com/合成" }).waitFor(); assert.deepEqual((await w.sent("wheel", "clipboard")).map(one => one.peek), [true]);
    await w.page.evaluate(() => { window.__state.copied = { text: "", reason: "刚复制的是密码类内容，或来自不记录的应用，这里不读。" }; });
    await w.click(); await w.page.locator(".tw-said", { hasText: "密码类内容" }).waitFor();
  });

  await step("开关留在盘上：暂停剪贴板后按钮变成继续，图标带「停」；关掉全部悬浮窗", async w => {
    await w.open(); await w.tool("clipboard"); await w.item("clipboard", 5); assert.match(await w.card(), /暂停记录/); await w.click();
    await w.page.locator(".tw-said", { hasText: "已暂停记录" }).waitFor(); await w.page.locator("#tw-tool-clipboard .tw-badge", { hasText: "停" }).waitFor(); await w.page.locator(".tw-item", { hasText: "继续记录" }).waitFor();
    await w.page.keyboard.press("Escape"); assert.equal((await w.sent("wheel", "close")).length, 1, "点过的按钮换掉了，Esc 照样能收"); await w.open();
    await w.tool("overlay"); await w.item("overlay", 3); await w.click(); await w.page.locator(".tw-said", { hasText: "都关掉了" }).waitFor(); assert.equal(await w.page.locator("#tw-tool-overlay .tw-badge").count(), 0);
    await w.item("overlay", 0); await w.clear(); await w.click(); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "pickWindow"));
    assert.deepEqual((await w.page.evaluate(() => window.__sent.map(one => one.action))).slice(0, 2), ["close", "pickWindow"], "选窗口前先收起轮盘");
  });

  await step("打开页面：点工具打开那一页，点中间空着的地方打开数码世界；采集网址带着网址过去", async w => {
    await w.open(); await w.tool("diskslim"); await w.click(); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "open")); assert.equal((await w.sent("wheel", "open"))[0].page, "diskslim");
    await w.clear(); const at = await w.open(); await w.page.mouse.click(at.x, at.y); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "open")); assert.equal((await w.sent("wheel", "open"))[0].page, "home");
    await w.clear(); await w.open(); await w.tool("inspiration"); await w.item("inspiration", 0); await w.click(); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "open"));
    assert.deepEqual((await w.sent("wheel", "open"))[0].detail, { url: "https://example.com/合成" });
  });

  await step("收起：Esc、点圆盘外面都收；第二圈上的空当不算外面", async w => {
    const at = await w.open(); await w.page.keyboard.press("Escape"); assert.equal((await w.sent("wheel", "close")).length, 1);
    await w.clear(); await w.open(); await w.page.mouse.click(at.x + 460, at.y); assert.equal((await w.sent("wheel", "close")).length, 1);
    await w.clear(); await w.open(); await w.tool("diskslim"); await w.page.mouse.click(...w.spot(SIZE.fanIn + 5, index("diskslim") * 36)); assert.equal((await w.sent("wheel", "close")).length, 0);
  });

  await step("滚轮：圆盘上转工具，第二圈里翻页；翻页时扇面不变大小", async w => {
    await w.page.evaluate(() => Object.defineProperty(Event.prototype, "timeStamp", { get: () => 0 })); // 鼠标工具补发的滚轮事件在 WebKit 里就是这样
    const at = await w.open(); await w.page.mouse.wheel(0, 40); await w.page.waitForTimeout(300); assert.equal(await w.page.locator(".tw-tool.is-on").count(), 0, "刚呼出时带出来的一格滚动不算");
    await w.page.mouse.wheel(0, 40); await w.page.locator("#tw-tool-notes.is-on").waitFor(); await w.page.waitForTimeout(90); await w.page.mouse.wheel(0, 40); await w.page.locator("#tw-tool-learning.is-on").waitFor();
    await w.page.mouse.move(at.x + 2, at.y + 2); assert.equal(await w.page.locator("#tw-tool-learning.is-on").count(), 1, "手抖一下不丢");
    await w.tool("clipboard"); await w.item("clipboard", 2); const shape = () => w.page.locator(".tw-fan-face").getAttribute("d"), before = await shape();
    await w.page.mouse.wheel(0, 40); await w.page.locator(".tw-item", { hasText: "合成记录 6" }).waitFor(); assert.equal(await shape(), before);
    await w.page.waitForTimeout(90); await w.page.mouse.wheel(0, 40); await w.page.locator(".tw-item", { hasText: "合成记录 12" }).waitFor(); await w.page.waitForTimeout(90); await w.page.mouse.wheel(0, 40); await w.page.waitForTimeout(60); assert.equal(await w.page.locator(".tw-item", { hasText: "合成记录 12" }).count(), 1, "最后一页不绕回去");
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
    await w.clear(); const at = await w.open(720, 430, { glass: true }), first = await last(); assert.equal(await w.page.locator(".tw-veil").first().evaluate(node => getComputedStyle(node).display), "none");
    assert.deepEqual(first.parts.map(one => one.id), ["dial"]); assert.deepEqual(first.parts[0].box, [at.x - SIZE.lug, at.y - SIZE.lug, SIZE.lug * 2, SIZE.lug * 2]); assert.equal(first.parts[0].outline.length, 2, "圆心是空的");
    const order = (await w.sent("wheel")).map(one => one.action); assert.ok(order.indexOf("glass") < order.indexOf("shown"), "先铺玻璃再露出来");
    for (const [i, r] of [[0, SIZE.lug], [1, SIZE.hole]]) { const flat = first.parts[0].outline[i], far = flat.filter((_, k) => k % 2 === 0).map((x, k) => Math.hypot(x - SIZE.lug, flat[k * 2 + 1] - SIZE.lug)); assert.ok(Math.abs(Math.max(...far) - r) < 0.2, `第 ${i} 圈半径 ${Math.max(...far)}`); assert.ok(flat.length < 4000); }
    await w.tool("prompts"); let now = await last(); assert.deepEqual(now.parts.map(one => one.id), ["dial", "fan"]); assert.deepEqual(now.parts[1].enter, { scale: 0.975 }, "第一次原地张开");
    await w.item("prompts", 0); await w.page.waitForTimeout(150); now = await last(); assert.deepEqual(now.parts.map(one => one.id), ["dial", "fan", "card"]);
    const box = await w.page.locator(".tw-card").boundingBox(); [box.x, box.y, box.width, box.height].forEach((v, i) => assert.ok(Math.abs(v - now.parts[2].box[i]) < 0.6, "玻璃和详情卡一样大"));
    await w.along("prompts", "diskslim"); now = await last(); assert.deepEqual(now.parts.map(one => one.id), ["dial", "fan"]); assert.equal(now.parts[1].key, String(index("diskslim"))); assert.deepEqual(now.parts[1].enter, { turn: -9 }, "顺时针换工具，从逆时针那一侧滑过来"); assert.equal(await w.page.locator(".tw-slab").evaluate(node => node.style.getPropertyValue("--swing")), "-9deg", "网页和玻璃往同一边滑");
    await w.tool("notes"); await w.item("notes", 0); await w.click(); await w.page.locator("#tw-note").waitFor(); await w.page.waitForTimeout(100);
    const many = (await w.sent("wheel", "glass")).length; await w.page.keyboard.type("重新画了几遍"); await w.page.waitForTimeout(80); assert.equal((await w.sent("wheel", "glass")).length, many, "重画但形状没变，不重发");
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
    await w.page.route("**/api/collection/notes", async route => { await gate; await route.fulfill({ contentType: "application/json", body: JSON.stringify({ notes: Array.from({ length: 6 }, (_, i) => ({ id: `c-${i}`, title: `合成收藏 ${i + 1}`, sourceUrl: `https://example.com/${i}`, savedAt: ago(i) })), archived: {} }) }); });
    await w.open(720, 430, { glass: true }); await w.page.keyboard.press("ArrowRight"); await w.page.keyboard.press("ArrowRight"); await w.page.keyboard.press("ArrowDown"); await w.page.locator("#tw-item-0.is-on").waitFor();
    const few = await w.page.locator(".tw-item").count(), was = (await w.sent("wheel", "glass")).at(-1).parts[1].outline[0].length;
    release(); await w.page.waitForFunction(few => document.querySelectorAll(".tw-item").length > few, few); await w.page.waitForTimeout(350);
    const count = await w.page.locator(".tw-item").count(), want = fanOf(count, index("learning") * 36).angles[0];
    assert.equal(await w.page.locator(".tw-thumb").evaluate(node => node.style.transform), `rotate(${want}deg)`, "高亮盖在选中的那一条上"); assert.ok((await w.sent("wheel", "glass")).at(-1).parts[1].outline[0].length > was + 40, "玻璃也变长");
  });

  await step("正在处理：停在原处不再说「再点一次」，挪开也看得到", async w => {
    let release; const gate = new Promise(done => { release = done; });
    await w.page.route("**/api/organizer", route => route.fulfill({ contentType: "application/json", body: JSON.stringify({ available: true, runs: [{ id: "r", canUndo: true, moved: 2, unsure: 0, undone: 0, folder: "/合成/下载", at: ago(60), steps: [] }] }) }));
    await w.page.route("**/api/organizer/undo", async route => { await gate; await route.fulfill({ contentType: "application/json", body: JSON.stringify({ canUndo: false, undone: 2, moved: 0, unsure: 0 }) }); });
    await w.open(); await w.tool("organizer"); await w.item("organizer", 1); await w.click(); assert.match(await w.card(), /再点一次就执行/); await w.click();
    await w.page.locator(".tw-card", { hasText: "正在处理…" }).waitFor(); assert.doesNotMatch(await w.card(), /再点一次/); assert.equal(await w.page.locator(".tw-item.is-armed, .tw-thumb.is-armed").count(), 0, "第二圈那一格也不再说「再点一次」"); assert.equal(await w.page.locator(".tw-card-foot .lucide-check").count(), 0, "没办完不打勾");
    await w.tool("clipboard"); assert.match(await w.card(), /正在处理…/); release(); await w.page.locator(".tw-said").waitFor();
    await w.page.unroute("**/api/organizer/undo"); await w.page.route("**/api/organizer/undo", route => route.fulfill({ contentType: "application/json", body: JSON.stringify({ canUndo: true, undone: 1, moved: 1, unsure: 0 }) }));
    await w.tool("organizer"); await w.item("organizer", 1); await w.click(); await w.click(); await w.page.locator(".tw-said.is-bad").waitFor(); await w.click();
    assert.match(await w.card(), /再点一次就执行/, "没办成以后停在原处再点，照样先问一次");
  });

  await step("发布了新版网页：收起后请外壳重新加载；没换就不动", async w => {
    const close = () => w.page.evaluate(() => window.dispatchEvent(new CustomEvent("dw-wheel", { detail: { type: "close" } })));
    await w.open(); await w.page.waitForTimeout(150); await close(); await w.page.waitForTimeout(100); assert.equal((await w.sent("wheel", "reload")).length, 0);
    await w.page.route(app.url + "/", route => route.fulfill({ contentType: "text/html", body: '<script type="module" src="/assets/index-new.js"></script>' }));
    await w.open(); await w.page.waitForTimeout(150); assert.equal((await w.sent("wheel", "reload")).length, 0, "开着的时候不换"); await close(); await w.page.waitForFunction(() => window.__sent.some(one => one.action === "reload"));
  });

  await step("一次读不成：如实说没读到，点一下重试", async w => {
    await w.page.route("**/api/collection/notes", route => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "合成故障" }) }));
    await w.open(); await w.tool("learning"); await w.page.locator(".tw-item", { hasText: "没读到" }).waitFor(); await w.item("learning", 1); assert.match(await w.card(), /合成故障[\s\S]*点一下重试/);
    await w.page.unroute("**/api/collection/notes"); await w.click(); await w.page.locator(".tw-item", { hasText: "没读到" }).waitFor({ state: "detached" });
    w.errors.length = 0; // 故意造的 500 会在控制台留一条
  });

  // 主窗口这一侧：外壳先放好要接着办的事，再切到那一页
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }), page = await context.newPage(), asked = []; let chosen = 0;
    await page.route("**/api/inspiration", route => { asked.push(route.request().postDataJSON()); return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "合成：不联网" }) }); });
    await page.route("**/api/organizer/choose", route => { chosen++; return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "合成：不弹窗" }) }); });
    await page.goto(app.url + "/#home"); await page.locator("h1, h2").first().waitFor();
    const hand = (name, detail) => page.evaluate(([name, detail]) => { window.dwHandoff = detail ? { page: name, detail, at: Date.now() } : null; location.hash = "#" + name; window.dispatchEvent(new Event("dw-handoff")); }, [name, detail]);
    await hand("inspiration", { url: "https://example.com/合成" }); await page.getByText("合成：不联网").waitFor(); assert.deepEqual(asked, [{ url: "https://example.com/合成" }]);
    await hand("inspiration", { url: "https://example.com/第二个" }); await page.waitForFunction(() => window.dwHandoff === null); for (let i = 0; i < 40 && asked.length < 2; i++) await page.waitForTimeout(50); assert.equal(asked[1]?.url, "https://example.com/第二个", "已经开着这一页也接得到");
    await hand("home", null); await hand("inspiration", null); await page.waitForTimeout(200); assert.equal(asked.length, 2, "平常打开页面不会自己跑");
    await hand("organizer", { action: "choose" }); await page.getByText("合成：不弹窗").waitFor(); await hand("home", null); await hand("organizer", null); await page.waitForTimeout(200); assert.equal(chosen, 1, "选文件夹只弹一次，平常打开不弹");
    for (const [panel, title] of [["ai", "AI 接入"], ["storage", "数据与备份"], ["knowledge", "知识开放"], ["calendar", "日历与提醒权限"], ["network", "配置网络访问"]]) { await hand("home", null); await hand("settings", { panel }); await page.getByRole("dialog", { name: title }).waitFor(); await page.keyboard.press("Escape"); await page.getByRole("dialog").waitFor({ state: "detached" }); }
    await hand("home", null); await hand("settings", null); await page.getByRole("heading", { name: /设置/ }).first().waitFor(); assert.equal(await page.getByRole("dialog").count(), 0, "平常打开设置不带抽屉");
    await context.close(); console.log("PASS 交给页面接着办：采集、选文件夹、设置里的五块都接得到，只取一次，平常打开不会自己跑");
  }

  // 浏览器里直接打开：能看样子，外壳才能做的如实说明
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); await page.goto(app.url + "/#/wheel"); await page.locator(".tw-tool").first().waitFor();
    assert.equal(await page.locator(".tw-tool").count(), 10); await page.keyboard.press("ArrowLeft"); await page.keyboard.press("ArrowLeft"); await page.locator(".tw-item", { hasText: "要用桌面应用" }).waitFor();
    await page.keyboard.press("Escape"); await page.getByRole("button", { name: "再打开工具轮盘" }).click(); await page.locator(".tw-tool").first().waitFor(); await page.close(); console.log("PASS 浏览器里打开：看得到样子，桌面应用才能做的说明白");
  }
} finally { await browser.close(); await app.close(); }
