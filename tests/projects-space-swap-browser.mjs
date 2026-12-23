// 项目空间：技能使用在后台统计完，页面 15 秒内自己换上结果。机器忙时不通过，等产品处理后再进基线。
// 换上之前要重读全部项目，每次都用 diskutil 核实目录；被多个进程同时调用时它会超过产品的 2.5 秒限时，实测这一步等过 32 秒。
// 拆自 projects-space-browser.mjs，步骤、起点和 15 秒上限都不变；那里只要求 60 秒内换上。
import { join } from "node:path";
import { chromium } from "playwright";
import { spaceFixture } from "./projects-space-fixture.mjs";

const app = await spaceFixture({ staticRoot: join(import.meta.dirname, "../dist") }), browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.goto(app.url + "/#projects");
  const screen = page.locator("#ps-screen");
  await screen.getByRole("heading", { name: /协同项目/ }).waitFor();
  const from = Date.now();
  await screen.locator(".g7-field").filter({ hasText: "近 30 天没有调用技能的会话" }).waitFor({ timeout: 15000 });
  console.log(`统计完自己换上 ${Date.now() - from}ms`);
} finally { await browser.close(); await app.close(); }
