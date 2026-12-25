// 个人收藏：① 第一次读分组失败后点「重新读取分组」，没人写过草稿，不能弹「丢弃未保存的分组草稿」；
// ② 拖着卡片停在分组上，只有贴到可见区域上下沿才滚屏，停在 110px 边带里目标不能滚走。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { collectionFixture, syntheticNote } from "./collection-fixture.mjs";

const app = await collectionFixture({}), browser = await chromium.launch();
try {
  for (let i = 1; i <= 24; i++) await app.importNote(syntheticNote(i));
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(20000);
  const asked = [];
  page.on("dialog", (dialog) => { asked.push(dialog.message()); return dialog.dismiss(); });
  let fail = true;
  await page.route("**/api/collection/desk-workspace", (route) => fail && route.request().method() === "GET" ? route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"合成：分组读取失败"}' }) : route.continue());
  await page.goto(`${app.url}/#learning`);
  const again = page.getByRole("button", { name: "重新读取分组" });
  await again.waitFor();
  fail = false;
  await again.click();
  await again.waitFor({ state: "detached" });
  assert.deepEqual(asked, [], "没有草稿，不该问要不要丢弃");
  await page.locator("[data-note-id]").first().waitFor();

  await page.getByRole("button", { name: "新建分组" }).click();
  await page.locator("input[aria-label=分组名称]").press("Enter");
  await page.locator("[data-empty-group-id]").first().waitFor();
  await page.getByRole("button", { name: /^全部/ }).first().click();
  await page.locator(".collection-card-arrival[draggable=true]").first().waitFor();
  // 上次没存成的草稿还在本机，又碰上第一次读取失败：重新读取后草稿要能找回，不能被悄悄删掉。
  const storageKey = "digital-world:collection-draft:v2";
  let saved;
  for (let i = 0; i < 100 && !saved?.groups.length; i++) {
    await page.waitForTimeout(100);
    saved = await app.api("/desk-workspace");
  }
  assert.equal(saved.groups.length, 1, "先等新建的分组存好");
  const draft = { baseRevision: saved.revision, workspace: { groups: [...saved.groups, { id: "draft-group", name: "没存成的分组", kind: "custom" }], noteGroupMap: saved.noteGroupMap } };
  await page.evaluate(([name, value]) => localStorage.setItem(name, value), [storageKey, JSON.stringify(draft)]);
  fail = true;
  await page.reload();
  await again.waitFor();
  fail = false;
  await again.click();
  await page.getByRole("button", { name: "恢复草稿" }).waitFor();
  assert.ok(await page.evaluate((name) => localStorage.getItem(name), storageKey), "草稿还在本机");
  await page.getByRole("button", { name: "恢复草稿" }).click();
  await page.getByText("没存成的分组").filter({ visible: true }).first().waitFor();
  assert.deepEqual(asked, []);
  // 页面不够长就加高，保证能滚；先滚开一段，上下都有余地。
  await page.addStyleTag({ content: ".collection-desk{min-height:3000px}" });
  await page.evaluate(() => window.scrollTo(0, 400));
  const drag = async (selector, y) => page.evaluate(async ({ selector, y }) => {
    const card = document.querySelector(".collection-card-arrival[draggable=true]");
    const data = new DataTransfer();
    card.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: data }));
    await new Promise((done) => setTimeout(done, 200));
    const target = document.querySelector(selector), from = window.scrollY;
    for (let i = 0; i < 6; i++) {
      target.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: data, clientX: 400, clientY: y }));
      await new Promise((done) => setTimeout(done, 50));
    }
    const moved = window.scrollY - from;
    card.dispatchEvent(new DragEvent("dragend", { bubbles: true, cancelable: true, dataTransfer: data }));
    await new Promise((done) => setTimeout(done, 100));
    window.scrollTo(0, 400);
    return moved;
  }, { selector, y });
  assert.equal(await drag("[data-empty-group-id]", 820), 0, "停在分组上（离下沿 80）不滚");
  assert.equal(await drag("[data-empty-group-id]", 95), 0, "停在分组上（顶栏下面 39）不滚");
  assert.ok(await drag("[data-empty-group-id]", 890) > 0, "贴到下沿照常往下滚");
  assert.ok(await drag("[data-empty-group-id]", 60) < 0, "贴到顶栏下沿照常往上滚");
  assert.ok(await drag(".collection-desk", 820) > 0, "没指着分组时，边带里照常滚");
  console.log("collection-desk-guards-browser: all passed");
} finally { await browser.close(); await app.close(); }
