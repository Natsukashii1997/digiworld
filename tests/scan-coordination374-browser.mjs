// 扫描线协调（派单 374）：在真实页面上逐帧测量，同一处不能叠两道扫描线。
// 覆盖全部 16 个可打开的页面（含从侧栏隐藏、直接输入地址能打开的）：快读取六种宽度，慢与失败读取 1440 宽；
// 快、慢读取下的侧栏切页（侧栏只有可见页面，隐藏页没有入口）；减少动态效果 390、1440 宽；
// 连续快速切页、亲手点「重试」后的读取扫描、切页途中打开搜索面板。读取全部是合成数据与隔离服务。
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { PAGES, visiblePages, page as pageInfo } from "../src/pages.js";
import { seed } from "../src/store.js";
import { fixture } from "./fixture.mjs";

const out = process.env.GUIJI_TEST_RESULTS || "test-results/scan-coordination374";
await mkdir(out, { recursive: true });
assert.equal(PAGES.length, 16, "页面数变了，请核对这里是否仍覆盖全部页面");
const visible = visiblePages();
const app = await fixture(), browser = await chromium.launch(), records = [], errors = [], blocked = [];
await app.repository.write(seed(), { initialize: true });
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// 页面里的逐帧记录器：扫描区之间是否相交、各类扫描出现过几次。「成功」反馈是复制后的回执，不参与协调。
function monitor() {
  window.resetScanAudit = () => { window.scanAudit = { events: [], frames: 0, scanFrames: 0, overlaps: [] }; };
  window.resetScanAudit();
  const frame = () => {
    const a = window.scanAudit;
    const surfaces = [...document.querySelectorAll(".scan-surface")].filter((el) => el.dataset.scanKind !== "success").map((el) => {
      const left = parseFloat(el.style.left), top = parseFloat(el.style.top);
      return { kind: el.dataset.scanKind, left, top, right: left + parseFloat(el.style.width), bottom: top + parseFloat(el.style.height) };
    });
    a.frames++;
    if (surfaces.length) a.scanFrames++;
    for (let i = 0; i < surfaces.length; i++) for (let j = i + 1; j < surfaces.length; j++) {
      const x = surfaces[i], y = surfaces[j];
      if (Math.max(0, x.left, y.left) < Math.min(innerWidth, x.right, y.right) && Math.max(0, x.top, y.top) < Math.min(innerHeight, x.bottom, y.bottom) && a.overlaps.length < 5) a.overlaps.push([x, y]);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  new MutationObserver((list) => { for (const r of list) for (const el of r.addedNodes) if (el.nodeType === 1 && el.dataset.scanKind) window.scanAudit.events.push(el.dataset.scanKind); })
    .observe(document, { childList: true, subtree: true });
}
async function open({ width = 1440, profile = "fast", reduced = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: reduced ? "reduce" : "no-preference" }), page = await context.newPage();
  const pending = new Set();
  page.on("request", (r) => { if (new URL(r.url()).pathname.startsWith("/api/")) pending.add(r); });
  for (const end of ["requestfinished", "requestfailed"]) page.on(end, (r) => pending.delete(r));
  page.setDefaultTimeout(60000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(monitor);
  const delay = { fast: 60, slow: 700, error: 400 }[profile];
  await page.route("**/*", async (r) => {
    const url = new URL(r.request().url());
    if (url.origin !== new URL(app.url).origin) { blocked.push(url.href); return r.abort(); }
    if (!url.pathname.startsWith("/api/") || url.pathname === "/api/session") return r.continue();
    await pause(url.pathname === "/api/workspace" ? 100 : delay);
    if (profile === "error" && url.pathname !== "/api/workspace") return r.fulfill({ status: 503, json: { error: "合成读取失败" } }).catch(() => {});
    return r.continue().catch(() => {});
  });
  return { context, page, pending };
}
// 请求全部结束、扫描区全部撤下，并保持 300 毫秒不再出现，才算停稳。
async function settle({ page, pending }) {
  let idleSince = 0;
  for (const deadline = Date.now() + 60000; Date.now() < deadline; await page.waitForTimeout(50)) {
    if (pending.size === 0 && (await page.locator(".scan-surface").count()) === 0) {
      idleSince ||= Date.now();
      if (Date.now() - idleSince >= 300) return;
    } else idleSince = 0;
  }
  throw new Error("读取与扫描 60 秒内没有停稳");
}
// 停稳后继续看到满 20 帧以上，机器忙、帧率低时就多看一会儿，不放低下限。
async function capture(view, name) {
  await settle(view);
  await view.page.waitForFunction(() => window.scanAudit.frames > 20);
  const data = await view.page.evaluate(() => ({ heading: document.querySelector("main h1")?.textContent, ...window.scanAudit }));
  records.push({ name, ...data });
  if (data.overlaps.length) await view.page.screenshot({ path: join(out, `${name}-overlap.png`) });
  assert.deepEqual(data.overlaps, [], `${name}：扫描线叠在一起`);
  assert.ok(data.frames > 20, `${name}：没有逐帧观察到`);
  // 出现过扫描，就要有逐帧量到它的时候，否则「没有叠加」不成立。
  if (data.events.some((kind) => kind !== "success")) assert.ok(data.scanFrames > 0, `${name}：扫描出现过，但一帧都没量到`);
  return data;
}
const count = (data, kind) => data.events.filter((e) => e === kind).length;
// 设置页标题后面跟着英文副标，所以按开头比对。
const heading = (view, id) => view.page.waitForFunction((t) => document.querySelector("main h1")?.textContent.startsWith(t), pageInfo(id).title)
  .catch(async (e) => { throw new Error(`${id} 没有显示标题「${pageInfo(id).title}」，实际是「${await view.page.locator("main h1").first().textContent({ timeout: 1000 }).catch(() => "无")}」`, { cause: e }); });

try {
  // 1. 直接打开每一页：只有一道切页扫描，读取慢或失败都不补第二道。
  const jobs = [
    ...[...[390, 768, 1024, 1280, 1440, 1920].map((width) => ["fast", width]), ["slow", 1440], ["error", 1440]].flatMap(([profile, width]) => PAGES.map((p) => ({ profile, width, id: p.id }))),
  ];
  let next = 0;
  await Promise.all(Array.from({ length: 2 }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++], name = `直接打开-${job.profile}-${job.width}-${job.id}`, view = await open(job);
      try {
        await view.page.goto(`${app.url}/#${job.id}`);
        await heading(view, job.id);
        const data = await capture(view, name);
        assert.equal(count(data, "route"), 1, `${name}：应只有一道切页扫描`);
        assert.equal(count(data, "read"), 0, `${name}：页面自己发起的首次读取不补扫描`);
      } finally { await view.context.close(); }
    }
  }));
  console.log(`PASS 直接打开 ${jobs.length} 种情形：每次一道切页扫描，不叠加`);

  // 2. 侧栏切页，快、慢两种读取；最后切回首页，每个可见页面都切到过。
  // 首页不在侧栏列表里，入口是左上角的名称。
  const item = (view, p) => p.id === "home" ? view.page.locator(".brand") : view.page.getByRole("navigation").first().getByRole("button", { name: new RegExp(`^${p.label}`) });
  let nav;
  for (const profile of ["fast", "slow"]) {
    await nav?.context.close();
    nav = await open({ profile });
    await nav.page.goto(`${app.url}/#home`);
    await heading(nav, "home");
    await settle(nav);
    for (const p of [...visible.filter((p) => p.id !== "home"), pageInfo("home")]) {
      await nav.page.evaluate(() => window.resetScanAudit());
      await item(nav, p).click();
      await heading(nav, p.id);
      const data = await capture(nav, `侧栏-${profile}-${p.id}`);
      assert.equal(count(data, "route"), 1, `${profile} 侧栏切到${p.label}应有一道切页扫描`);
    }
  }
  // 3. 每页还没扫完就切走：不留下扫描区，也不叠加。
  await nav.page.evaluate(() => window.resetScanAudit());
  for (const p of visible.filter((p) => p.id !== "home")) await item(nav, p).click();
  const rapid = await capture(nav, "连续快速切页");
  assert.ok(count(rapid, "route") >= 2);
  await nav.context.close();
  console.log("PASS 侧栏切页与连续快速切页：不叠加、不残留");

  // 4. 首页收藏首读失败后亲手点「重试」：读到结果时要有且只有一道读取扫描。
  const manual = await open({ profile: "slow" });
  let failing = true;
  await manual.page.route("**/api/collection/notes", (r) => failing ? r.fulfill({ status: 503, json: { error: "合成读取失败" } }) : r.fallback());
  await manual.page.goto(`${app.url}/#home`);
  const alert = manual.page.getByRole("alert").filter({ hasText: "个人收藏暂时读不到" });
  await alert.waitFor();
  await settle(manual);
  await manual.page.evaluate(() => window.resetScanAudit());
  failing = false;
  await alert.getByRole("button", { name: "重试", exact: true }).click();
  await alert.waitFor({ state: "detached" });
  const read = await capture(manual, "首页重试收藏");
  assert.equal(count(read, "read"), 1, "亲手触发的读取应有一道扫描反馈");
  assert.equal(count(read, "route"), 0);
  await manual.context.close();
  // 5. 切页扫描还在走时打开搜索面板：面板扫描接管，不与主区叠加。
  const early = await open({ profile: "slow" });
  await early.page.addInitScript(() => {
    // 切页扫描只有 440 毫秒，由页面自己在它出现的当下点开搜索，避免机器忙时错过。
    new MutationObserver((_, self) => {
      const button = document.querySelector(".topbar-search");
      if (!button || !document.querySelector('.scan-surface[data-scan-kind="route"]')) return;
      self.disconnect();
      window.openedDuringRoute = true;
      button.click();
    }).observe(document, { childList: true, subtree: true });
  });
  await early.page.goto(`${app.url}/#assets`);
  await early.page.getByRole("dialog").waitFor();
  assert.equal(await early.page.evaluate(() => window.openedDuringRoute), true);
  const panel = await capture(early, "切页途中打开搜索");
  assert.equal(count(panel, "panel"), 1);
  await early.context.close();
  console.log("PASS 亲手刷新有读取扫描；切页途中打开搜索面板由面板接管");

  // 6. 减少动态效果：任何页面都不产生扫描区。
  for (const width of [390, 1440]) {
    const calm = await open({ width, reduced: true });
    for (const p of [...PAGES.filter((p) => p.id !== "home"), pageInfo("home")]) {
      await calm.page.goto(`${app.url}/#${p.id}`);
      await heading(calm, p.id);
      const data = await capture(calm, `减少动态效果-${width}-${p.id}`);
      assert.deepEqual(data.events, [], `减少动态效果 ${width} 宽时${p.label}不应有扫描`);
      await calm.page.evaluate(() => window.resetScanAudit());
    }
    await calm.context.close();
  }
  console.log("PASS 减少动态效果：390、1440 宽 16 页都没有扫描");
  assert.deepEqual(errors, []);
  assert.deepEqual(blocked, [], "不访问外部地址");
} finally {
  await writeFile(join(out, "report.json"), JSON.stringify({ records, errors, blocked }, null, 2));
  await browser.close();
  await app.close();
}
