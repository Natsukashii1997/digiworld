// 随手记里选中一段字，页面重绘后选区应该还在，「炼入焚决」只炼选中的部分。现在不通过，等产品处理后再进基线（拆自 notes-rich-browser.mjs）：
// 没有富文本结构的便签每次重绘都重新生成行编号，整段正文被换掉，选区随之丢失，炼入变成整条。重新聚焦窗口会重新读取数据，可稳定触发。
// 修好后把 notes-rich-browser.mjs 里选字前的等待一并删掉。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { seed } from "../src/store.js";

const app = await fixture(), browser = await chromium.launch(), results = [];
try {
  const at = "2026-10-20T00:00:00Z", state = seed();
  state.notes = [
    { id: "plain", at, text: "第一行不选\n第二行选中" },
    { id: "todo", at, format: "md1", type: "todo", text: "- [ ] 第一行不选\n- [ ] 第二行选中" },
  ];
  await app.repository.write(state, { initialize: true });
  for (const id of ["plain", "todo"]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
    await page.goto(`${app.url}/#notes`);
    const card = page.locator(`[data-note-id="${id}"]`);
    await card.waitFor();
    await page.waitForLoadState("networkidle");
    await card.locator("[data-note-text]").nth(1).evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    });
    assert.equal(await page.evaluate(() => getSelection().toString()), "第二行选中");
    const read = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/workspace");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await (await read).finished();
    await page.waitForTimeout(500);
    const selection = await page.evaluate(() => getSelection().toString());
    await card.getByRole("button", { name: /^炼入焚决/ }).click();
    const text = await page.getByRole("dialog", { name: "炼入焚决" }).innerText();
    results.push({ id, selection, pass: selection === "第二行选中" && text.includes("第二行选中") && !text.includes("第一行不选") });
    await page.close();
  }
} finally { await browser.close(); await app.close(); }
console.log(JSON.stringify(results, null, 2));
assert.deepEqual(results.filter((r) => !r.pass).map((r) => r.id), [], "重绘后选区丢失，炼入变成整条");
