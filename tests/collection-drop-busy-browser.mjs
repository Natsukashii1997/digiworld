// 个人收藏：上一次收藏还没收尾时再拖进一张，要马上说明排在后面，收尾后真的存下来，不能悄悄丢掉。
// 这里把第一次收尾的健康检查推迟 4 秒，稳定复现机器忙时的情形。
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
  // 还排着队就切走，要拦住并说明；存完再切就放行。
  await page.locator(".sidebar .nav-item", { hasText: "随手记" }).first().click();
  await page.getByText("排队的收藏还没存完，请稍后再切换页面。").waitFor();
  assert.match(page.url(), /#learning$/);
  for (let i = 0; i < 150 && !kept; i++) { await page.waitForTimeout(100); kept = await saved(second.id); }
  assert.ok(kept, "排队的第二张最后要存下来");
  await page.locator(".collection-import-feedback").waitFor({ state: "detached" });
  await page.locator(".sidebar .nav-item", { hasText: "随手记" }).first().click();
  await page.waitForURL(/#notes$/);
  // 收藏页刚打开、分组还在读的时候就拖入：等分组读完再存，不能提示用户去处理并不存在的分组草稿。
  slow = false;
  let reading = 0;
  await page.route("**/api/collection/desk-workspace", async (route) => {
    if (route.request().method() === "GET") { reading++; await new Promise((done) => setTimeout(done, 3000)); }
    await route.continue();
  });
  const early = syntheticNote(22);
  await page.locator(".sidebar .nav-item", { hasText: "收藏" }).first().click();
  await page.locator(".collection-desk").waitFor();
  await drop(early);
  const seen = [];
  for (let i = 0; i < 100; i++) {
    seen.push(...await notices());
    if (await saved(early.id) && i > 60) break;
    await page.waitForTimeout(100);
  }
  assert.ok(reading, "分组读取确实被推迟过");
  assert.ok(await saved(early.id), "刚打开时拖入的也要存下来");
  assert.deepEqual(seen.filter((text) => /分组草稿|核对上次收藏/.test(text)), []);
  await page.close();
  // 列表读不到、整个收藏服务断开：排队的那张要么存下，要么说明没存，不能一直挂着又拦住切页。
  for (const [name, pattern, id] of [["列表读取失败", "**/api/collection/notes", 23], ["收藏服务断开", "**/api/collection/**", 24]]) {
    const broken = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
    broken.setDefaultTimeout(20000);
    await broken.goto(`${app.url}/#notes`);
    await broken.locator(".sidebar .nav-item").first().waitFor();
    await broken.waitForLoadState("networkidle");
    await broken.route(pattern, async (route) => {
      if (id === 23 && route.request().method() !== "GET") return route.continue();
      await new Promise((done) => setTimeout(done, 1500));
      await route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"合成：读不到"}' });
    });
    await broken.locator(".sidebar .nav-item", { hasText: "收藏" }).first().click();
    await broken.locator(".collection-desk").waitFor();
    const transfer = await broken.evaluateHandle((value) => { const data = new DataTransfer(); data.setData("application/x-kankan-note", value); return data; }, "KANKAN_NOTE:" + JSON.stringify(syntheticNote(id)));
    await broken.locator(".collection-desk").dispatchEvent("drop", { dataTransfer: transfer });
    await broken.getByText("前一张还没存完，这张排在后面").waitFor();
    let stored = false, told = false;
    for (let i = 0; i < 150 && !stored && !told; i++) {
      await broken.waitForTimeout(100);
      stored = await saved(syntheticNote(id).id);
      told = (await broken.locator(".collection-error").allInnerTexts()).some((text) => /没有收藏/.test(text));
    }
    assert.ok(stored || told, `${name}：排队的那张既没存下，也没说明`);
    await broken.waitForFunction(() => { [...document.querySelectorAll(".sidebar .nav-item")].find((item) => item.textContent.includes("随手记"))?.click(); return location.hash === "#notes"; }, null, { polling: 500 });
    await broken.close();
  }
} finally { await browser.close(); await app.close(); }
