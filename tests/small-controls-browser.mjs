// 控件至少 44×44（docs/design/ui-v14/STYLE-GUIDE.md「控件至少 44×44」）。现在不通过；12-25 常浩同意按现有尺寸登记，已知未达标（docs/DECIDED.md），改好产品后移回原脚本。
// 拆自 assets-pin、assets-warehouse、notes-copy、ui-dispatch155、ui-v14-batch2：那几个脚本按现有尺寸逐个登记，只防继续变小；原来的 44px 要求留在这里。
// 只放行有依据的两种：卡片置顶按钮 32（原脚本写明用户 389 要求缩小卡片操作），待办勾选 44×28（DECIDED 2026-11-20）。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { makeAsset, seed } from "../src/store.js";
import { editor175 } from "./notes-editor-helpers175.mjs";

const ALLOWED = [[".pin-button", 32, 32], [".sn-task-hit input", 44, 28]];
const app = await fixture(), browser = await chromium.launch(), found = [];
// 复选框、单选、文件选择按外层标签量，和 ui-v14-checks.mjs 的 geometry 一致。
const small = async (page, root, place) => {
  const { count, bad } = await page.locator(root).locator("button,a,input,select,textarea,summary").evaluateAll((controls, allowed) => {
    const seen = controls.filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && e.checkVisibility({ visibilityProperty: true }); });
    return { count: seen.length, bad: seen.flatMap((e) => {
      const box = (["checkbox", "radio", "file"].includes(e.getAttribute("type")) && e.closest("label") || e).getBoundingClientRect();
      const [, width, height] = allowed.find(([selector]) => e.matches(selector)) || [null, 44, 44];
      return box.width >= width && box.height >= height ? [] : [`${(e.getAttribute("aria-label") || e.textContent).trim().slice(0, 24)} ${Math.round(box.width)}×${Math.round(box.height)}`];
    }) };
  }, ALLOWED);
  assert.ok(count > 0, `${place} 没有量到控件`);
  found.push(...bad.map((item) => `${place}：${item}`));
};
try {
  await app.repository.write({ ...seed(), assets: [makeAsset({ type: "Prompt", title: "合成提示词", content: "合成正文" })],
    notes: [{ id: "small-note", at: "2026-12-22T00:00:00Z", text: "合成便签\n- [ ] 合成待办", format: "md1" }] }, { initialize: true });
  // 320、390 是原脚本就量的窄屏宽度；产品只做电脑版，窄屏 12-25 登记为已知未达标。
  for (const width of [320, 390, 1280, 1440]) {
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
} finally { await browser.close(); await app.close(); }
console.log(found.join("\n"));
assert.deepEqual(found, [], "控件小于 44×44");
