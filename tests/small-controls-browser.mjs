// 控件的可点范围至少 44×44（docs/design/ui-v14/STYLE-GUIDE.md「控件至少 44×44」）。
// 量的是真正点得到的范围：从控件中心向四边逐点看点下去落在谁身上，被旁边控件盖住的不算；外观可以小于 44。
// 只放行待办勾选 44×28（DECIDED 2026-11-20）。产品只做电脑版，只量 1280 和 1440。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { makeAsset, seed } from "../src/store.js";
import { editor175 } from "./notes-editor-helpers175.mjs";

const ALLOWED = [[".sn-task-hit input", 44, 28]];
const app = await fixture(), browser = await chromium.launch(), found = [];
// 复选框、单选、文件选择点外层标签也算。
const small = async (page, root, place) => {
  const { count, bad } = await page.locator(root).locator("button,a,input,select,textarea,summary").evaluateAll((controls, allowed) => {
    const seen = controls.filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && e.checkVisibility({ visibilityProperty: true }); });
    return { count: seen.length, bad: seen.flatMap((e) => {
      e.scrollIntoView({ block: "center", inline: "nearest" });
      const owner = ["checkbox", "radio", "file"].includes(e.getAttribute("type")) && e.closest("label") || e, r = owner.getBoundingClientRect();
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      const reach = (dx, dy) => { let n = 0; while (n < 60 && owner.contains(document.elementFromPoint(x + dx * (n + 0.5), y + dy * (n + 0.5)))) n += 0.5; return n; };
      const [, width, height] = allowed.find(([selector]) => e.matches(selector)) || [null, 44, 44];
      const w = reach(-1, 0) + reach(1, 0), h = reach(0, -1) + reach(0, 1);
      return w >= width - 1 && h >= height - 1 ? [] : [`${(e.getAttribute("aria-label") || e.textContent).trim().slice(0, 24)} ${w}×${h}`];
    }) };
  }, ALLOWED);
  assert.ok(count > 0, `${place} 没有量到控件`);
  found.push(...bad.map((item) => `${place}：${item}`));
};
try {
  await app.repository.write({ ...seed(), assets: [makeAsset({ type: "Prompt", title: "合成提示词", content: "合成正文" })],
    notes: [{ id: "small-note", at: "2026-12-22T00:00:00Z", text: "合成便签\n- [ ] 合成待办", format: "md1" }] }, { initialize: true });
  for (const width of [1280, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 }, reducedMotion: "reduce" });
    page.setDefaultTimeout(20000);
    await page.goto(`${app.url}/#assets`);
    await page.locator(".asset-card").first().waitFor();
    await small(page, ".page-assets", `资产页@${width}`);
    await page.getByRole("button", { name: "新建", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "新建资产", exact: true });
    await dialog.getByRole("radio", { name: "设计", exact: true }).or(dialog.getByRole("button", { name: "设计", exact: true })).first().click();
    await dialog.locator(".design-image-pick").waitFor();
    await small(page, "[role=dialog]", `新建设计@${width}`);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await page.goto(`${app.url}/#notes`);
    const note = page.locator('[data-note-id="small-note"]');
    await note.locator(".sn-body").waitFor();
    await small(page, "main", `随手记@${width}`);
    await note.locator(".sn-body").click();
    await editor175(page).waitFor();
    await small(page, "main", `随手记编辑@${width}`);
    await page.close();
  }
  // 独立便签窗口：删除键放大的可点范围不能盖到旁边的关闭键。
  {
    const page = await browser.newPage({ viewport: { width: 368, height: 600 }, reducedMotion: "reduce" });
    await page.goto(`${app.url}/?noteId=small-note#/float`);
    const close = page.getByRole("button", { name: "关闭便签窗口" });
    await close.waitFor();
    await page.waitForTimeout(500);
    const r = await close.boundingBox();
    const hits = await page.evaluate(({ x, y, width, height }) => [0.25, 0.5, 0.75].map((k) => document.elementFromPoint(x + width * k, y + height / 2)?.closest("button")?.getAttribute("aria-label")), r);
    assert.deepEqual(hits, Array(3).fill("关闭便签窗口"), "关闭键左中右都点得到它自己");
    await page.close();
  }
} finally { await browser.close(); await app.close(); }
console.log(found.join("\n"));
assert.deepEqual(found, [], "可点范围小于 44×44");
