// Agent 页窄屏，现在不通过，等产品处理后再进基线（拆自 ui-final-254，其余页面仍在原脚本核对）：
// 390、320 宽读完四个 Agent 的指令后，整页不应横向溢出，顶栏页名不裁切、不压到搜索框。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";

const app = await fixture(), browser = await chromium.launch(), failed = [];
try {
  for (const width of [390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    page.setDefaultTimeout(20000);
    const read = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/cockpit/agents");
    await page.goto(`${app.url}/#agents`);
    await (await read).finished();
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const topbar = await page.evaluate(() => {
      const title = document.querySelector(".topbar .crumbs strong"), range = document.createRange();
      range.selectNodeContents(title);
      return { gap: document.querySelector(".topbar-search").getBoundingClientRect().left - range.getBoundingClientRect().right, clipped: title.scrollWidth > title.clientWidth + 1, overflow: document.documentElement.scrollWidth - innerWidth };
    });
    if (topbar.gap < 0 || topbar.clipped || topbar.overflow > 0) failed.push(`${width} 宽 ${JSON.stringify(topbar)}`);
    await page.close();
  }
  assert.deepEqual(failed, [], "Agent 页窄屏");
  console.log("PASS Agent 页 390、320 宽无横向溢出，顶栏不重叠");
} finally {
  await browser.close();
  await app.close();
}
