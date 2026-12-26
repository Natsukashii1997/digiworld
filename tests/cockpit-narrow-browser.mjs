// 窄屏整页横向溢出的两项，现在都不通过，等产品处理后再进基线。都拆自 ui-final-254-browser.mjs 的 390、320 宽逐页核对
// （原脚本 routes 里的 agents、projects），其余页面与状态仍在那里核对：
// 1. Agent 页读完四个 Agent 的指令后（#74 换成新页面，角色画框撑开）。
// 2. 项目空间读不到名册时（夹具默认状态）：报错里的文件路径不折行。溢出多少随路径长短变化，合成路径在系统临时目录下。
// 两项都还要求顶栏页名不裁切、不压到搜索框。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";

const app = await fixture(), browser = await chromium.launch(), failed = [];
const CASES = [
  { id: "agents", label: "Agent 页", ready: (page) => page.locator(".ck-dossier") },
  { id: "projects", label: "项目空间（名册读不到）", ready: (page) => page.getByText(/名册读不到/).first() },
];
try {
  for (const width of [390, 320]) for (const { id, label, ready } of CASES) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    page.setDefaultTimeout(20000);
    await page.goto(`${app.url}/#${id}`);
    await ready(page).waitFor();
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const topbar = await page.evaluate(() => {
      const title = document.querySelector(".topbar .crumbs strong"), range = document.createRange();
      range.selectNodeContents(title);
      return { gap: document.querySelector(".topbar-search").getBoundingClientRect().left - range.getBoundingClientRect().right, clipped: title.scrollWidth > title.clientWidth + 1, overflow: document.documentElement.scrollWidth - innerWidth };
    });
    const pass = topbar.gap >= 0 && !topbar.clipped && topbar.overflow <= 0;
    console.log(pass ? "PASS" : "FAIL", `${label} ${width} 宽`, JSON.stringify(topbar));
    if (!pass) failed.push(`${label} ${width} 宽 ${JSON.stringify(topbar)}`);
    await page.close();
  }
  assert.deepEqual(failed, [], "窄屏整页横向溢出");
} finally {
  await browser.close();
  await app.close();
}
