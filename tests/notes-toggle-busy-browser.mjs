// 随手记连着勾两个任务：上一次勾选还在保存时点第二个，第二个排队，收尾后接着存；保存期间不报「待核对」，也不弹误导的提示。
// 这里把第一次保存的回应压住 1 秒，稳定复现。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { seed } from "../src/store.js";

const app = await fixture(), browser = await chromium.launch();
try {
  const state = seed();
  state.notes = [{ id: "todo", at: "2026-10-20T00:00:00Z", format: "md1", type: "todo", text: "- [ ] 第一件\n- [ ] 第二件" }];
  await app.repository.write(state, { initialize: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
  let held = 0;
  await page.route("**/api/workspace", async (route) => {
    if (route.request().method() === "GET" || held++) return route.continue();
    const response = await route.fetch();
    await new Promise((done) => setTimeout(done, 1000));
    await route.fulfill({ response });
  });
  await page.goto(`${app.url}/#notes`);
  const box = (name) => page.locator('[data-note-id="todo"]').getByRole("checkbox", { name });
  await box("第一件").waitFor();
  await page.waitForLoadState("networkidle");
  await box("第一件").click();
  await page.waitForTimeout(300);
  assert.equal(held, 1, "第一次勾选正在保存");
  assert.equal(await page.getByText("保存结果待核对").count(), 0, "还在保存，不算失败");
  await box("第二件").click();
  assert.equal(await box("第二件").isChecked(), true, "点了马上显示勾上");
  assert.equal(await page.getByText("先核对或重试失败输入").count(), 0, "没有误导的提示");
  await page.waitForTimeout(3000);
  const text = (await app.repository.read()).notes[0].text;
  assert.equal(text, "- [x] 第一件\n- [x] 第二件", "两次勾选都要保存");
} finally { await browser.close(); await app.close(); }
console.log("notes-toggle-busy-browser: all passed");
