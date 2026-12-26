// 旧版 ZIP 设计 Skill 的本机交付：复制带下载链接的提示词、取回同一版本的 ZIP、刷新与撤销链接，以及各种失败。
// Skill 资产的交付已下线（DECIDED 2026-11-20），只剩这一类还在用；带 ZIP 包的旧 Skill 详情不出现交付入口。
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { seed, makeAsset } from "../src/store.js";
const files = [
  { path: "poster/SKILL.md", text: true, mode: 0o644, data: "---\nname: poster-studio\n---\n# Poster\n合成海报包" },
  { path: "poster/references/palette.md", text: true, mode: 0o644, data: "合成配色" },
];
const design = makeAsset({ type: "Design", title: "旧海报包", files, design: { kind: "skill" } });
const skill = makeAsset({ type: "Skill", title: "旧技能包", content: files[0].data, files });
const app = await fixture();
await app.repository.write({ ...seed(), assets: [design, skill] }, { initialize: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  reducedMotion: "reduce",
  permissions: ["clipboard-read", "clipboard-write"],
});
const page = await context.newPage(),
  errors = [];
page.on("pageerror", (e) => errors.push(e.message));
try {
  // 旧 Skill 只读：没有交付区和复制按钮，直接请求交付接口也被拒绝。
  await page.goto(app.url + "/#home");
  await page.getByRole("button", { name: "打开资产：旧技能包", exact: true }).click();
  const detail = page.getByRole("dialog", { name: "资产详情", exact: true });
  await detail.getByRole("region", { name: "只读收录", exact: true }).waitFor();
  assert.equal(await detail.getByRole("region", { name: "Skill 本机交付" }).count(), 0);
  assert.equal(await detail.getByRole("button", { name: /复制/ }).count(), 0);
  const { token } = await (await fetch(app.url + "/api/session", { headers: { "x-workbench-client": "1" } })).json();
  const refused = await fetch(app.url + "/api/deliveries", {
    method: "POST",
    headers: { "content-type": "application/json", "x-workbench-token": token },
    body: JSON.stringify({ assetId: skill.id, versionId: skill.versions[0].id }),
  });
  assert.equal(refused.status, 410);
  await page.keyboard.press("Escape");
  await detail.waitFor({ state: "detached" });
  console.log("PASS 旧 Skill 只读，不提供交付");
  // 资产仓库直接输入地址打开，在 Design 页签点开旧海报包。
  const openDetail = async () => {
    await page
      .getByRole("group", { name: "资产类型" })
      .getByRole("button", { name: /^Design/ })
      .click();
    await page.getByRole("button", { name: "查看 旧海报包", exact: true }).click();
    await detail.getByRole("region", { name: "Skill 本机交付", exact: true }).waitFor();
  };
  await page.goto(app.url + "/#assets");
  await openDetail();
  await page
    .getByRole("button", { name: "复制生图提示词", exact: true })
    .click();
  await page.getByText("口令已复制 · 未验证安装", { exact: true }).waitFor();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  const url = text.match(
    /http:\/\/127\.0\.0\.1:\d+\/packages\/[a-f0-9]{64}\.zip/,
  )[0];
  const result = await fetch(url),
    bytes = new Uint8Array(await result.arrayBuffer());
  assert.equal(result.status, 200);
  assert.ok(text.includes(createHash("sha256").update(bytes).digest("hex")));
  await page.getByText(/本机有效链接/).click();
  await page.getByRole("button", { name: "刷新链接状态", exact: true }).click();
  await page.getByText(/下载请求 1 次/).waitFor();
  await mkdir("test-results", { recursive: true });
  await page.screenshot({
    path: "test-results/delivery-desktop.png",
  });
  await page
    .locator(".skill-delivery")
    .screenshot({ path: "test-results/delivery-component.png" });
  assert.deepEqual(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze()
    ).violations,
    [],
  );
  await page.reload();
  await openDetail();
  await page.getByText(/本机有效链接/).click();
  await page.getByRole("button", { name: "撤销链接", exact: true }).click();
  assert.equal((await fetch(url)).status, 410);
  console.log("PASS 复制→取回同版 ZIP→刷新管理→撤销");
  await page.route("**/api/deliveries/copied", async (route) => {
    const input = JSON.parse(route.request().postData());
    const response = await fetch(app.url + "/api/deliveries/revoke", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-workbench-token": route.request().headers()["x-workbench-token"],
      },
      body: JSON.stringify({ id: input.id }),
    });
    assert.equal(response.status, 200);
    await route.fulfill({
      status: 410,
      contentType: "application/json",
      body: JSON.stringify({ error: "链接已失效" }),
    });
  });
  await page
    .getByRole("button", { name: "复制生图提示词", exact: true })
    .click();
  await page
    .getByText("链接已失效，请重新复制", { exact: true })
    .waitFor({ timeout: 3000 });
  await page.unroute("**/api/deliveries/copied");
  console.log("PASS 新链接被并行撤销后回读纠正状态");
  await page.evaluate(() =>
    Object.defineProperty(navigator.clipboard, "writeText", {
      configurable: true,
      value: async () => {
        throw new Error("denied");
      },
    }),
  );
  await page
    .getByRole("button", { name: "复制生图提示词", exact: true })
    .click();
  await page
    .getByRole("alert")
    .getByText(/复制失败/)
    .waitFor();
  assert.match(await page.getByLabel("生图提示词文本").inputValue(), /packages/);
  assert.equal(
    await page.getByText("口令已复制 · 未验证安装", { exact: true }).count(),
    0,
  );
  console.log("PASS 剪贴板拒绝保留可选文本，不伪报复制");
  assert.deepEqual(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze()
    ).violations,
    [],
  );
  for (const width of [320, 375, 393, 430]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    const button = await page
      .getByRole("button", { name: "复制生图提示词", exact: true })
      .boundingBox();
    assert.ok(
      button.height >= 44 && button.x >= 0 && button.x + button.width <= width,
    );
    await page.screenshot({
      path: `test-results/delivery-${width}.png`,
    });
  }
  console.log("PASS 四种窄屏，复制失败文本可操作");
  await page.route("**/api/deliveries", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "测试生成失败" }),
    }),
  );
  await page
    .getByRole("button", { name: "复制生图提示词", exact: true })
    .click();
  await page
    .getByRole("alert")
    .getByText(/测试生成失败/)
    .waitFor();
  assert.equal(await page.getByLabel("生图提示词文本").count(), 0);
  await page
    .getByRole("button", { name: "导出完整 Skill 包", exact: true })
    .waitFor();
  console.log("PASS 生成失败不复制旧链接，保留独立 ZIP 出口");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await app.close();
}
