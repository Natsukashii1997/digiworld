// 用演示数据起一个临时实例，逐页截图（不读真实数据目录、不连正式 5178）。
// 用法（在仓库根目录，先 npm run build）：node docs/ui-handoff/2026-12-17-antigravity/tools/demo-shots.mjs <输出目录>
// 产出：home / notes / learning / prompts / diskslim / settings / float-notes / search / prompt-detail 各一张 1440×900 和整页图（浮动便签 368×600）。
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
const R = pathToFileURL(resolve(import.meta.dirname, "../../../..")).href;
const { fixture } = await import(R + "/tests/fixture.mjs");
const { seed } = await import(R + "/src/store.js");
const { syntheticNote } = await import(R + "/tests/collection-fixture.mjs");
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const out = process.argv[2] || "test-results/ui-handoff"; await mkdir(out, { recursive: true });
const home = await mkdtemp(join(tmpdir(), "uipack-home-"));
await mkdir(join(home, "Library/Application Support/disk-slim"), { recursive: true });
await mkdir(join(home, "Applications/DiskSlim.app"), { recursive: true });
await writeFile(join(home, "Library/Application Support/disk-slim/status.json"), JSON.stringify({ availableBytes: 86_400_000_000, totalBytes: 494_332_366_848, level: "low", panelOpen: false, updatedAt: new Date().toISOString(), version: 1 }));
const picture = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/5m8AAAAASUVORK5CYII=", "base64");
const app = await fixture({ discovery: { diskSlim: { home }, collection: { runOpen: async () => {}, fetchImpl: async () => new Response(picture, { headers: { "content-type": "image/png" } }), ocrRunner: async p => p.map(path => ({ path, text: "" })), analyzer: async () => ({ duration: 1, transcriptSegments: [] }) } } });
const s = seed();
const now = Date.now(), iso = d => new Date(now - d * 3600e3).toISOString();
s.notes = [
  ["周会要点", "1. 下周发布前先跑一遍回归\n2. 设计稿第二版周三前给到\n3. 文案统一用「收藏」不用「保存」", 1],
  ["读书摘记", "好的界面不需要说明书，它让下一步显而易见。", 5],
  ["灵感", "首页时钟可以在整点轻微闪一下，提醒喝水。", 26],
  ["待办", "整理桌面截图；把旧项目归档；给打印机换墨盒", 50],
  ["一个问题", "为什么同样的提示词，换个模型结果差这么多？记下三组对比。", 120],
].map(([title, text, h], i) => ({ id: "demo-note-" + i, type: "plain", title, text, at: iso(h) }));
await app.repository.write(s, { initialize: true });
const session = await fetch(app.url + "/api/session", { headers: { "X-Workbench-Client": "1" } }).then(r => r.json());
const api = (p, data) => fetch(app.url + "/api/collection" + p, { method: data ? "POST" : "GET", headers: { "X-Workbench-Token": session.token, ...(data ? { "Content-Type": "application/json" } : {}) }, body: data ? JSON.stringify(data) : undefined }).then(r => r.json());
const titles = ["三步做出好看的周报模板", "家用咖啡入门：手冲器具怎么选", "极简书桌布置分享", "做旅行攻略的表格方法", "UI 配色的 60-30-10 法则", "周末短途露营装备清单"];
for (let i = 0; i < titles.length; i++) {
  const op = crypto.randomUUID();
  await api("/notes/import", { note: syntheticNote(i + 1, { title: titles[i], author: { name: "演示作者" }, tags: ["演示"] }), operationId: op });
  for (let k = 0; k < 200; k++) { const r = await api("/operations/" + op); if (r.status !== "processing") break; await new Promise(r => setTimeout(r, 20)); }
}
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
const errors = [];
page.on("pageerror", e => errors.push(String(e).slice(0, 200)));
const shot = async (name, url, after) => {
  await page.goto("about:blank"); await page.goto(app.url + url);
  await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(2500);
  if (after) { await after(); await page.waitForTimeout(1200); }
  await page.screenshot({ path: `${out}/${name}.png` });
  await page.screenshot({ path: `${out}/${name}-full.png`, fullPage: true });
  console.log("shot", name);
};
for (const r of ["home", "notes", "learning", "prompts", "diskslim", "settings"]) await shot(r, "/#" + r);
await page.setViewportSize({ width: 368, height: 600 }); await shot("float-notes", "/?floatingNotes=1#/float"); await page.setViewportSize({ width: 1440, height: 900 });
await shot("search", "/#home", async () => { await page.keyboard.press("Meta+k"); });
await shot("prompt-detail", "/#prompts", async () => { await page.locator(".asset-card").first().click(); });
console.log("errors", errors.length, errors.slice(0, 3));
await browser.close(); await app.close?.();
// 只删本次建的两个临时目录（演示 home 与临时数据目录）。
await rm(home, { recursive: true, force: true }); if (app.directory) await rm(app.directory, { recursive: true, force: true });
process.exit(0);
