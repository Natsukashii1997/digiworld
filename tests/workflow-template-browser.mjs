// 已有工作流启用九站定稿模板：编辑、保存成新版本、版本字段，以及详情里的「协同模板结构」。
// 界面不再新建工作流（#93），这里直接写进合成主库，从首页「资产仓库」列表打开再编辑。
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fixture } from "./fixture.mjs";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import { seed, makeAsset } from "../src/store.js";
const out = process.env.GUIJI_TEST_RESULTS || "test-results/workflow-template";
await mkdir(out, { recursive: true });
const app = await fixture();
const browser = await chromium.launch({ headless: true });
try {
  const stored = () => app.repository.read();
  const plain = makeAsset({ type: "Workflow", title: "设计实现流", content: "先定方向，再实现。" });
  await app.repository.write({ ...seed(), assets: [plain] }, { initialize: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const detail = page.getByRole("dialog", { name: "资产详情", exact: true });
  const openWorkflow = async () => {
    await page.goto(app.url + "/#home");
    await page.getByRole("button", { name: "打开资产：设计实现流", exact: true }).click();
    await detail.waitFor();
  };
  await openWorkflow();
  assert.equal(await detail.getByRole("region", { name: "协同模板结构" }).count(), 0);
  await detail.getByRole("button", { name: "编辑资产", exact: true }).click();
  await page.getByRole("button", { name: "启用九站定稿模板" }).click();
  assert.equal(await page.locator(".workflow-template-stage").count(), 9);
  assert.equal(await page.getByLabel("名称", { exact: true }).inputValue(), "设计实现流", "已有名称不被模板名覆盖");
  await page.getByRole("button", { name: "移除结构模板", exact: true }).click();
  await page.getByLabel("名称", { exact: true }).fill("");
  await page.getByRole("button", { name: "启用九站定稿模板" }).click();
  assert.equal(await page.locator(".workflow-template-stage").count(), 9);
  assert.equal(await page.getByLabel("名称", { exact: true }).inputValue(), "设计实现流 v1", "名称为空时填入模板名");
  await page.getByLabel("名称", { exact: true }).fill("设计实现流");
  await page.locator(".workflow-template-stage").first().locator("summary").click();
  await page.locator(".workflow-template-stage").first().getByLabel("阶段名称").fill("方向确认");
  await page.getByLabel("默认推进节奏").selectOption("continuous");
  await page.getByLabel("同一项返修升级次数").fill("3");
  const editor = page.getByRole("dialog", { name: "编辑资产 · 保存为新版本", exact: true });
  await editor.evaluate((element) => Promise.all(element.getAnimations({ subtree: false }).map((animation) => animation.finished)));
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await editor.locator(".workflow-template-editor").evaluate((element) => element.scrollIntoView({ block: "start" }));
    assert.deepEqual((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations, []);
    await page.screenshot({ path: join(out, `template-editor-${width}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "保存新版本", exact: true }).click();
  await detail.getByRole("button", { name: "历史 2", exact: true }).waitFor();
  await page.locator(".evolution").waitFor({ state: "detached" });
  await page.keyboard.press("Escape");
  await detail.waitFor({ state: "detached" });
  const workflow = (await stored()).assets.find((asset) => asset.id === plain.id);
  assert.ok(workflow);
  assert.equal(workflow.versions.length, 2);
  assert.equal(workflow.versions[0].workflowTemplate, undefined, "旧版本不带模板");
  assert.equal(workflow.versions.at(-1).workflowTemplate.stages.length, 9);
  assert.equal(workflow.versions.at(-1).workflowTemplate.stages[0].label, "方向确认");
  assert.equal(workflow.versions.at(-1).workflowTemplate.defaultPace, "continuous");
  assert.equal(workflow.versions.at(-1).workflowTemplate.escalationAfter, 3);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await openWorkflow();
    const structure = detail.getByRole("region", { name: "协同模板结构" });
    await structure.waitFor();
    await detail.evaluate((element) => Promise.all(element.getAnimations({ subtree: false }).map((animation) => animation.finished)));
    assert.match(await structure.innerText(), /方向确认|运行采用|终验|存档/);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `${width}px 整页横向溢出 ${overflow}px`);
    await structure.evaluate((element) => element.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: join(out, `template-detail-${width}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await page.keyboard.press("Escape");
    await detail.waitFor({ state: "detached" });
  }
  await context.close();
  console.log("PASS 已有工作流启用九站模板、编辑保存、版本字段与 390/1440 详情");
} finally {
  await browser.close();
  await app.close();
}
