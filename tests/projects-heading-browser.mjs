// 项目空间（?projects-v16 旧页）正常打开时，标题不跳级。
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
  assert.deepEqual(jumps, [], "标题跳级");
} finally { await browser.close(); await app.close(); }
