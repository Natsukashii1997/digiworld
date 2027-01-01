// 顶栏与资产工具栏的窄处布局：页名不被裁切、不压到搜索框、整页不横向溢出；
// 1440、1280 宽核对全部 16 个可打开的页面；390、320 宽只保留原来就核对过、现在还在的页面（产品只做电脑版，不给新页面加窄屏要求）。
// 项目空间量两种状态：名册读不到（夹具默认）和有一份合成名册。
// 现在不通过的两项——Agent 页窄屏、名册读不到时的项目空间窄屏——单独放在 cockpit-narrow-browser.mjs，等产品处理。
// 资产仓库的排序控件留在工具栏内，没有已取消的网格 / 列表切换。
// 390、320 宽的首页另核对逐元素不越界、不裁切与 axe（接自已删除的 ui-v14-agents-home-browser）。
// 原来的知识库 Agent 行与夜巡长名称卡片所在页面已删除，对应断言随之去掉。
import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { PAGES } from "../src/pages.js";
import { seed } from "../src/store.js";
import { fixture } from "./fixture.mjs";
import { axe } from "./ui-v14-checks.mjs";

const output = process.env.GUIJI_TEST_RESULTS || "test-results/ui-final-254-browser";
await mkdir(output, { recursive: true });
const NARROW = ["home", "assets", "projects", "notes", "references", "settings", "learning"];
const app = await fixture(), browser = await chromium.launch(), errors = [];
await app.repository.write(seed(), { initialize: true });
// 夹具默认没有名册文件；写进这一份就换成正常状态。
const roster = join(app.directory, "no-roster.json");
const writeRoster = () => writeFile(roster, JSON.stringify({ projects: [{ id: "portfolio", name: "作品集", path: join(app.directory, "portfolio") }] }));
try {
  for (const width of [1440, 1280, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" }), page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on("pageerror", (error) => errors.push(error.message));
    // 数据到了以后内容才会撑开，所以等接口请求全部结束、再过两帧才量。
    const pending = new Set();
    page.on("request", (q) => { if (new URL(q.url()).pathname.startsWith("/api/")) pending.add(q); });
    for (const end of ["requestfinished", "requestfailed"]) page.on(end, (q) => pending.delete(q));
    const settled = async (id) => {
      for (const deadline = Date.now() + 20000; ; await page.waitForTimeout(50)) {
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        if (!pending.size) return;
        if (Date.now() > deadline) throw new Error(`${id} 的读取 20 秒内没有结束`);
      }
    };
    const failed = [], routes = width < 1280 ? NARROW : PAGES.map((p) => p.id);
    const visits = routes.map((id) => ({ id, label: id }));
    if (width >= 1280) visits.unshift({ id: "projects", label: "projects（名册读不到）", missing: true });
    for (const { id, label, missing } of visits) {
      if (missing) await rm(roster, { force: true });
      else await writeRoster();
      await page.goto(`${app.url}/#${id}`);
      await page.waitForFunction((id) => document.querySelector(`main.page-${id}`) && document.querySelector("main h1"), id);
      await settled(id);
      // 确认量的就是这一种状态。
      if (id === "projects") await (missing ? page.getByText(/名册读不到/) : page.getByRole("region", { name: "作品集 档案", exact: true })).first().waitFor();
      const topbar = await page.evaluate(() => {
        const title = document.querySelector(".topbar .crumbs strong"), search = document.querySelector(".topbar-search").getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(title);
        const text = range.getBoundingClientRect();
        return { shown: text.width > 0 && !!title.textContent.trim(), gap: search.left - text.right, clipped: title.scrollWidth > title.clientWidth + 1, overflow: document.documentElement.scrollWidth - innerWidth };
      });
      if (!topbar.shown || topbar.gap < 0 || topbar.clipped || topbar.overflow > 0) failed.push(`${label} ${JSON.stringify(topbar)}`);
    }
    assert.deepEqual(failed, [], `${width} 宽顶栏`);
    if (width < 1280) {
      await page.goto(`${app.url}/#home`);
      await page.locator(".hx-mod-b").getByText("还没有收藏，收录后会显示在这里").waitFor();
      const offenders = await page.evaluate(() => [...document.querySelectorAll("main *, .topbar *")].flatMap((el) => {
        const style = getComputedStyle(el), box = el.getBoundingClientRect(), name = `${el.tagName}.${[...el.classList].join(".")}`;
        if (!el.checkVisibility() || el.closest(".sr-only") || (!box.width && !box.height)) return [];
        let scroller = false;
        for (let p = el.parentElement; p && !scroller; p = p.parentElement) scroller = ["auto", "scroll"].includes(getComputedStyle(p).overflowX);
        const bad = [];
        if (!scroller && (box.right > innerWidth + 0.5 || box.left < -0.5)) bad.push(`${name} ${Math.round(box.left)}..${Math.round(box.right)}`);
        if (["hidden", "clip"].includes(style.overflowX) && style.textOverflow !== "ellipsis" && el.scrollWidth > el.clientWidth + 1) bad.push(`${name} 裁切 ${el.scrollWidth}>${el.clientWidth}`);
        return bad;
      }));
      assert.deepEqual(offenders, [], `${width} 宽首页逐元素`);
      await axe(page, `${width} 宽首页`);
    }
    await page.goto(`${app.url}/#assets`);
    await page.locator(".asset-grid").waitFor();
    assert.equal(await page.getByRole("group", { name: "视图模式" }).count(), 0);
    assert.equal(await page.getByRole("button", { name: /^(网格视图|列表视图)$/ }).count(), 0);
    const sort = await page.evaluate(() => {
      const toolbar = document.querySelector(".asset-toolbar > .toolbar-right").getBoundingClientRect(), box = document.querySelector("select[aria-label='排序方式']").getBoundingClientRect();
      return { inside: box.width > 0 && box.left >= toolbar.left - 1 && box.right <= toolbar.right + 1, onScreen: box.right <= innerWidth };
    });
    assert.deepEqual(sort, { inside: true, onScreen: true }, `${width} 宽排序控件`);
    await page.screenshot({ path: join(output, `assets-${width}.png`) });
    await context.close();
    console.log(`PASS ${width} 宽：${routes.length} 页顶栏页名与搜索不重叠、不裁切、无横向溢出；资产排序控件在工具栏内`);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await app.close();
}
