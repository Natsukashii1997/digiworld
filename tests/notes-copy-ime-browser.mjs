// 便签正在输入中文时点「复制」，应该只给出提示，不冒出未捕获错误。现在偶尔不通过，等产品处理后再进基线（拆自 notes-copy-browser.mjs）：
// src/note-clipboard.js 的 copyNote 把同一个失败分给纯文本、HTML 两份剪贴板内容，浏览器没来得及接手就报错。单次很少出现，所以重复多次。
// 修好后把 notes-copy-browser.mjs 里放过这句错误的一段一并删掉。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { seed } from "../src/store.js";
import { editor175 } from "./notes-editor-helpers175.mjs";

const ROUNDS = 200;
const app = await fixture(), browser = await chromium.launch(), errors = [];
try {
  const state = seed();
  state.notes = [{ id: "copy-ime", at: "2026-10-19T00:00:00Z", text: "正在输入" }];
  await app.repository.write(state, { initialize: true });
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"], viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${app.url}/#/float`);
  const card = page.locator('[data-note-id="copy-ime"]');
  await card.locator(".sn-body").click();
  await editor175(page).waitFor();
  await editor175(page).dispatchEvent("compositionstart", { data: "" });
  const copy = card.getByRole("button", { name: "复制便签（含格式）", exact: true });
  for (let i = 0; i < ROUNDS; i++) {
    await copy.click();
    await card.getByRole("status").filter({ hasText: "中文输入尚未完成" }).waitFor();
  }
  await page.waitForTimeout(300);
} finally { await browser.close(); await app.close(); }
console.log(`${ROUNDS} 次复制，未捕获错误 ${errors.length} 条`);
assert.deepEqual([...new Set(errors)], [], "复制被拒绝时冒出未捕获错误");
