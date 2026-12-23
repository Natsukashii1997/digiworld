// 项目空间（?projects-v16 旧页）正常打开时，存档标题不能从 h1 直接跳到 h3。现在不通过，等产品处理后再进基线。
// 2026-10-24 改成卡带槽（fb1a665）后，存档标题 h3 前面没有 h2。拆自 ui-refine358-browser.mjs：原脚本在读取失败的状态下查，只放行第三个机架 h4 的标题跳级；这里不限第几个机架，h3 不放行。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { fixture183, routes183 } from "./projects-v16-fixture.mjs";

const app = await fixture183(), browser = await chromium.launch();
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" })).newPage();
  page.setDefaultTimeout(15000);
  await routes183(page, app);
  await page.goto(app.url + "/?projects-v16#projects");
  await page.locator(".projects-v16 h3").first().waitFor();
  const axe = await new AxeBuilder({ page }).include(".projects-v16").analyze();
  const jumps = axe.violations.filter((v) => v.id === "heading-order").flatMap((v) => v.nodes.map((n) => n.target.join(" ")));
  console.log("标题跳级", JSON.stringify(jumps));
  assert.deepEqual(jumps.filter((target) => !/\.pj-rack:nth-child\(\d+\) > h4$/.test(target)), [], "机架 h4 之外的标题跳级");
} finally { await browser.close(); await app.close(); }
