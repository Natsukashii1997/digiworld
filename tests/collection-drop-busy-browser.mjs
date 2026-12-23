// 个人收藏：上一次收藏还没收尾时再拖进一张，应该存下来，或者给出新的提示。现在不通过，等产品处理后再进基线。
// src/collection/app/components/DeskView.tsx 的 runImport 在上一次未完成（importInFlight）或正在加载（isLoading）时直接返回：不发请求，也没有提示。
// 这里把第一次收尾的健康检查推迟 4 秒，稳定复现机器忙时的情形。原来是 collection-plate375-browser.mjs 偶发失败的原因，那里改为等加载结束再拖。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { collectionFixture, syntheticNote } from "./collection-fixture.mjs";

const app = await collectionFixture({}), browser = await chromium.launch();
try {
  await app.importNote(syntheticNote(1));
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(20000);
  let slow = false;
  await page.route("**/api/collection/health", async (route) => {
    if (slow) await new Promise((done) => setTimeout(done, 4000));
    await route.continue();
  });
  await page.goto(`${app.url}/#learning`);
  await page.locator("[data-note-id]").first().waitFor();
  await page.locator(".collection-loading").waitFor({ state: "detached" });
  await page.waitForLoadState("networkidle");
  const drop = async (note) => {
    const transfer = await page.evaluateHandle((value) => { const data = new DataTransfer(); data.setData("application/x-kankan-note", value); return data; }, "KANKAN_NOTE:" + JSON.stringify(note));
    await page.locator(".collection-desk").dispatchEvent("drop", { dataTransfer: transfer });
  };
  const saved = async (id) => (await app.api("/notes")).notes.some((note) => note.id === id);
  const [first, second] = [syntheticNote(20), syntheticNote(21)];
  slow = true;
  await drop(first);
  await page.locator(`[data-note-id="${first.id}"]`).waitFor();
  assert.equal(await saved(first.id), true);
  // 第一张自己的「正在核对」提示条先收起，再记下已有的提示，只认第二张带来的新提示；「正在核对」只是进度，不算说明了去向。
  await page.locator(".collection-import-feedback").waitFor({ state: "detached" });
  const notices = async () => (await page.locator('.collection-import-feedback:not([data-phase="processing"]),.collection-error,.toast,[role="alert"]').allInnerTexts()).map((text) => text.trim()).filter(Boolean);
  const before = await notices();
  await drop(second);
  let notice = "", kept = false;
  for (let i = 0; i < 80 && !kept && !notice; i++) {
    await page.waitForTimeout(100);
    kept = await saved(second.id);
    notice = (await notices()).filter((text) => !before.includes(text)).join(" ");
  }
  console.log(JSON.stringify({ kept, notice }));
  assert.ok(kept || notice, "第二张既没有存下来，也没有任何提示");
} finally { await browser.close(); await app.close(); }
