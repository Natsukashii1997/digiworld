// 设置页开机自检「AI 接入」一行（#234）：它列出每个在用的 AI 功能，放不下时换行，1440、1280 宽都要完整显示。
// 每一行（包括它自己）仍是 56px 高，所以下面各行不移动；其余各行仍是单行。
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { seed } from "../src/store.js";

const out = process.env.GUIJI_TEST_RESULTS || "test-results/settings-ai-line";
await mkdir(out, { recursive: true });
const browser = await chromium.launch(), errors = [];
// 文字长短随桌面应用装没装变，已安装时最长（1280 宽要三行）。探测都换成替身，不随本机变。
const states = [["已安装", true, "Apple 翻译"], ["安装状态未知", null, "AI 划词助手"]];
try {
  for (const [label, installed, tail] of states) {
    const app = await fixture({ discovery: { aiAccessProbes: { claude: async () => true, codex: async () => true, desktop: async () => installed } } });
    try {
      await app.repository.write(seed(), { initialize: true });
      for (const width of [1280, 1440]) {
        const at = `桌面应用${label} ${width}`;
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        page.on("pageerror", (e) => errors.push(String(e)));
        // 开页自检逐行出「点点点」，从第一帧起记下每一行出现过的高度。
        await page.addInitScript(() => {
          window.heights = {};
          const look = () => { for (const row of document.querySelectorAll(".st-line")) (window.heights[row.dataset.line] ??= new Set()).add(row.offsetHeight); requestAnimationFrame(look); };
          requestAnimationFrame(look);
        });
        await page.goto(`${app.url}/#settings`);
        await page.locator('[data-line="ai"] .st-res').filter({ hasText: tail }).waitFor();
        await page.locator(".st-post-head").getByText("自检完成").waitFor();
        await page.evaluate(() => document.fonts.ready);
        const lines = await page.locator(".st-line").evaluateAll((rows) => rows.map((row) => {
          const r = row.querySelector(".st-res"), box = row.getBoundingClientRect(), text = r.getBoundingClientRect();
          return {
            id: row.dataset.line, height: box.height, seen: [...window.heights[row.dataset.line]],
            cut: r.scrollWidth > r.clientWidth + 1 || r.scrollHeight > r.clientHeight + 1,
            inside: text.top >= box.top && text.bottom <= box.bottom, wrap: getComputedStyle(r).whiteSpace,
          };
        }));
        await page.locator(".st-panel-post").screenshot({ path: `${out}/${installed ? "installed" : "unknown"}-${width}.png` });
        const ai = lines.find((l) => l.id === "ai");
        assert.equal(ai.cut, false, `${at}：「AI 接入」一行没有显示完整`);
        assert.ok(lines.every((l) => l.inside), `${at}：文字超出所在的行`);
        assert.deepEqual(lines.map((l) => [l.id, l.height, l.seen]), lines.map((l) => [l.id, 56, [56]]), `${at}：每一行从开始自检到结束都是 56px`);
        assert.deepEqual(lines.filter((l) => l.wrap !== "nowrap").map((l) => l.id), ["ai"], `${at}：只有「AI 接入」可以换行`);
        console.log(`PASS ${at}：「AI 接入」完整显示，${lines.length} 行都是 56px`);
        await page.close();
      }
    } finally { await app.close(); }
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
