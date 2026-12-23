// 搜索：打开浮层就连续输入两次，每次到结果不超过 500 毫秒，主库重读算在内。机器忙时不通过（多数是首次搜索超），等产品处理后再进基线。
// 每次打开搜索都会重读整个主库（src/useSearchSources.js），这里合成 22 MB：空闲时零点几秒，机器忙时要几秒，期间一直标着读取中。
// 数据、计时起止点和上限都与 search-browser.mjs 改写前的「palette-cold」「palette-warm」相同，只有入口从资产页换成提示词页；那里只核对主库读完之后的再次搜索。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { seed, makeAsset } from "../src/store.js";

const app = await fixture(), browser = await chromium.launch();
try {
  const s = seed();
  const filler = "流程说明与检查点 lorem ipsum dolor sit amet ".repeat(1000);
  s.assets = Array.from({ length: 400 }, (_, i) => makeAsset({
    type: "Prompt",
    title: `容量资产 ${i}`,
    content: filler + (i === 377 ? " 唯一标记-zeta " : "") + filler.slice(0, 2000),
    tags: [`组${i % 25}`],
  }));
  delete s.connections;
  await app.repository.write(s, { initialize: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(30000);
  await page.goto(app.url + "/#prompts");
  await page.locator(".asset-card").first().waitFor({ timeout: 60000 });
  const timings = {};
  const measure = async (label, run, done) => {
    const t0 = Date.now();
    await run();
    await done();
    timings[label] = Date.now() - t0;
  };
  const input = page.getByLabel("全局搜索");
  await page.keyboard.press("Meta+k");
  await input.waitFor();
  await measure("首次搜索", () => input.fill("唯一标记-zeta"),
    () => page.getByRole("dialog", { name: "搜索工作台" }).getByRole("button", { name: /容量资产 377/ }).waitFor());
  await measure("再次搜索", () => input.fill("唯一标记-zeta 容量"),
    () => page.locator('.search-results[aria-busy="false"]').waitFor());
  console.log("耗时", JSON.stringify(timings));
  for (const [label, ms] of Object.entries(timings)) assert.ok(ms <= 500, `${label} ${ms}ms > 500ms`);
} finally { await browser.close(); await app.close(); }
