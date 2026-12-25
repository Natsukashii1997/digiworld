// 搜索：打开浮层就连续输入两次，每次到结果不超过 500 毫秒。打开时主库没变就不再重读整库（合成 22 MB），变了照样读到最新的。
// 计时在页面里做：从输入事件到结果出现（首次）、到读取标记收起（再次），不含测试工具和浏览器来回通信的时间，机器忙时那部分有七八百毫秒。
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
  // 卡片只露 7 行，不把整篇正文塞进页面，否则页面一重排就卡住搜索。
  const longest = await page.locator(".asset-card .ac2-text").evaluateAll((all) => Math.max(...all.map((el) => el.textContent.length)));
  assert.ok(longest <= 2000, `卡片里塞了 ${longest} 字`);
  let reads = 0;
  page.on("request", (request) => { if (request.method() === "GET" && new URL(request.url()).pathname === "/api/workspace") reads++; });
  const timings = {};
  const measure = async (label, text, done) => {
    const spent = page.evaluate((done) => new Promise((resolve) => document.addEventListener("input", () => {
      const started = performance.now(), ready = () => done === "结果出现"
        ? [...document.querySelectorAll(".search-results button")].some((b) => /容量资产 377/.test(b.textContent))
        : document.querySelector('.search-results[aria-busy="false"]');
      const check = () => { if (performance.now() - started < 1 || !ready()) return false; resolve(Math.round(performance.now() - started)); return true; };
      const watch = new MutationObserver(() => { if (check()) watch.disconnect(); });
      watch.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    }, { capture: true, once: true })), done);
    await page.waitForTimeout(100);
    await input.fill(text);
    timings[label] = await spent;
  };
  const input = page.getByLabel("全局搜索");
  await page.keyboard.press("Meta+k");
  await input.waitFor();
  await measure("首次搜索", "唯一标记-zeta", "结果出现");
  await measure("再次搜索", "唯一标记-zeta 容量", "读完");
  console.log("耗时", JSON.stringify(timings));
  for (const [label, ms] of Object.entries(timings)) assert.ok(ms <= 500, `${label} ${ms}ms > 500ms`);
  assert.equal(reads, 0, "主库没变，打开搜索不重读整库");
  // 别处改了主库：再打开搜索要读到最新的。
  const latest = await app.repository.read();
  await app.repository.write({ ...latest, assets: [makeAsset({ type: "Prompt", title: "别处新加的提示词", content: "合成" }), ...latest.assets] }, { expectedRevision: latest.revision });
  await page.keyboard.press("Escape");
  await input.waitFor({ state: "detached" });
  await page.keyboard.press("Meta+k");
  await input.fill("别处新加");
  await page.getByRole("dialog", { name: "搜索工作台" }).getByRole("button", { name: /别处新加的提示词/ }).waitFor();
} finally { await browser.close(); await app.close(); }
