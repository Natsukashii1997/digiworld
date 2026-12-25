// 几处界面修复的回归：规则页目录高亮、提示词卡片「复制全文」的成功动画、侧栏过渡、设置页各行不截断。
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { makeAsset, seed } from "../src/store.js";
import { readCockpitRules } from "../server/cockpit-rules.mjs";

const synthetic = await realpath(await mkdtemp(join(tmpdir(), "product-fixes-"))), home = join(synthetic, "home");
await mkdir(join(home, ".claude"), { recursive: true });
await writeFile(join(home, ".claude", "CLAUDE.md"), "# 合成指令\n");
const app = await fixture({ discovery: { cockpitRules: () => readCockpitRules({ home, git: async () => null }) } });
const browser = await chromium.launch();
try {
  await app.repository.write({ ...seed(), assets: [makeAsset({ type: "Prompt", title: "合成提示词", content: "合成正文" })] }, { initialize: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);

  // 规则页：点哪一块就亮哪一块，靠后的滚不到顶也一样；自己再滚动后按位置亮。
  await page.goto(`${app.url}/#rules`);
  const toc = page.getByRole("navigation", { name: "本页目录" }), current = toc.locator('[aria-current="true"]');
  await toc.waitFor();
  const links = toc.getByRole("link"), total = await links.count();
  for (let i = 0; i < total; i++) {
    const id = await links.nth(i).getAttribute("href");
    await links.nth(i).click();
    await page.waitForTimeout(900);
    assert.equal(await current.getAttribute("href"), id, `点第 ${i + 1} 项后高亮没有跳走`);
  }
  await page.mouse.move(800, 500);
  await page.mouse.wheel(0, -20000);
  await page.waitForFunction(() => window.scrollY === 0);
  await page.waitForTimeout(200);
  assert.equal(await current.getAttribute("href"), await links.first().getAttribute("href"), "滚回顶部亮第一块");

  // 「复制全文」：成功动画只盖住按钮自己。
  await page.goto(`${app.url}/#prompts`);
  const copy = page.getByRole("button", { name: "复制全文 合成提示词" });
  await copy.click();
  const lcd = page.locator(".transfer-lcd");
  await lcd.waitFor({ state: "attached" });
  const [cover, button] = [await lcd.boundingBox(), await copy.boundingBox()];
  assert.ok(cover.width <= button.width && cover.height <= button.height, `动画 ${cover.width}×${cover.height} 不超出按钮 ${button.width}×${button.height}`);

  // 侧栏：过渡走到一半时打开「减少动态效果」，立刻停。
  const running = () => page.evaluate(() => document.getAnimations().filter((a) => a.transitionProperty && a.effect.target.closest?.(".nav-item")).length);
  await page.addStyleTag({ content: ".nav-item{transition-duration:5s}" });
  await page.locator(".sidebar .nav-item:not(.active)").first().hover();
  await page.waitForTimeout(100);
  assert.ok(await running() > 0, "正常情况下有过渡");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(100);
  assert.equal(await running(), 0, "打开减少动态效果后侧栏没有还在走的过渡");

  // 设置页：每一行的结果都看得全。
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${app.url}/#settings`);
    await page.locator('.st-line[data-line="backup"] .st-res').waitFor();
    const cut = await page.locator(".st-line .st-res").evaluateAll((rows) => rows.map((row) => {
      if (row.closest('[data-line="backup"]')) row.textContent = "12-25 09:30 成功 · 1,234 个文件 · 压缩后 256.4 MB · 需打包 812.6 MB，低于 1 GiB 上限 · 上次生成的恢复包请确认已经存到磁盘";
      return row.scrollWidth > row.clientWidth || row.scrollHeight > row.clientHeight ? row.closest(".st-line").dataset.line : null;
    }).filter(Boolean));
    assert.deepEqual(cut, [], `${width} 宽没有被截断的行`);
  }
  console.log("product-fixes-browser: all passed");
} finally { await browser.close(); await app.close(); await rm(synthetic, { recursive: true, force: true }); }
