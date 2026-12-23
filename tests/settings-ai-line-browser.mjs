// 设置页开机自检「AI 接入」一行（#234）：它列出每个在用的 AI 功能，放不下时换行，1440、1280 宽都要完整显示；
// 其余各行仍是单行，行高不变，操作按钮不被挤动。
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { seed } from "../src/store.js";

const out = process.env.GUIJI_TEST_RESULTS || "test-results/settings-ai-line";
await mkdir(out, { recursive: true });
// AI 接入的探测换成替身，页面文字不随本机装了什么变。
const app = await fixture({ discovery: { aiAccessProbes: { claude: async () => true, codex: async () => true } } }), browser = await chromium.launch(), errors = [];
try {
  await app.repository.write(seed(), { initialize: true });
  for (const width of [1280, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`${app.url}/#settings`);
    await page.locator('[data-line="ai"] .st-res').filter({ hasText: "AI 划词助手" }).waitFor();
    await page.locator(".st-line.loading").first().waitFor({ state: "detached" });
    await page.evaluate(() => document.fonts.ready);
    const lines = await page.locator(".st-line").evaluateAll((rows) => rows.map((row) => {
      const r = row.querySelector(".st-res"), box = row.getBoundingClientRect(), text = r.getBoundingClientRect();
      return { id: row.dataset.line, room: r.clientWidth, needed: r.scrollWidth, height: box.height, cut: r.scrollWidth > r.clientWidth + 1 || r.scrollHeight > r.clientHeight + 1, wrap: getComputedStyle(r).whiteSpace, inside: text.top >= box.top && text.bottom <= box.bottom, ctl: Math.round(row.querySelector(".st-ctl").getBoundingClientRect().right) };
    }));
    console.log(width, JSON.stringify(lines));
    await page.locator(".st-panel-post").screenshot({ path: `${out}/${width}.png` });
    assert.equal(lines.find((l) => l.id === "ai").cut, false, `${width} 「AI 接入」一行没有显示完整`);
    assert.ok(lines.every((l) => l.inside), `${width} 文字超出所在的行`);
    assert.deepEqual(lines.filter((l) => l.wrap !== "nowrap").map((l) => l.id), ["ai"], `${width} 只有「AI 接入」可以换行`);
    const rest = lines.filter((l) => l.id !== "ai");
    assert.equal(new Set(rest.map((l) => l.height)).size, 1, `${width} 其余各行等高`);
    assert.equal(new Set(lines.map((l) => l.ctl)).size, 1, `${width} 操作列右边对齐`);
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); await app.close(); }
