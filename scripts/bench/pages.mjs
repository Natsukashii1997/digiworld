// 换页请求测量（#174 批 0）：无头浏览器打开首页，再依次换到各页，记每一步发出的 /api 请求条数、字节数，
// 以及其中 /api/collection/notes 的条数和字节数。只记数字，不打印响应内容。
// 用法：node scripts/bench/pages.mjs [地址=http://127.0.0.1:5178]
import { chromium } from "playwright";
const base = process.argv[2] || "http://127.0.0.1:5178";
const routes = ["projects", "agents", "rules", "assets", "learning", "notes", "references", "settings", "home"];
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {});
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
let log = [];
page.on("response", async (res) => {
  const url = new URL(res.url());
  if (!url.pathname.startsWith("/api/")) return;
  let size = 0;
  try { size = (await res.body()).length; } catch {}
  log.push({ path: url.pathname, size });
});
const settle = async () => { await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(1500); };
const report = (label) => {
  const all = log.reduce((n, x) => n + x.size, 0), coll = log.filter((x) => x.path === "/api/collection/notes");
  console.log(label.padEnd(12), "api", String(log.length).padStart(3), "条", String(all).padStart(9), "字节 | 整份收藏列表",
    coll.length, "次", String(coll.reduce((n, x) => n + x.size, 0)).padStart(8), "字节");
  const total = { n: log.length, bytes: all, coll: coll.length, collBytes: coll.reduce((n, x) => n + x.size, 0) };
  log = [];
  return total;
};
await page.goto(base + "/#home");
await settle();
const sum = { n: 0, bytes: 0, coll: 0, collBytes: 0 };
const add = (t) => { for (const k in sum) sum[k] += t[k]; };
add(report("打开首页"));
for (const r of routes) {
  await page.evaluate((h) => { location.hash = "#" + h; }, r);
  await settle();
  add(report("换到 " + r));
}
console.log("合计".padEnd(12), "api", sum.n, "条", sum.bytes, "字节 | 整份收藏列表", sum.coll, "次", sum.collBytes, "字节");
await browser.close();
