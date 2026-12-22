// 规则模板装入情况的只读展示（#172 改写）：装入、升级、撤回的写入界面和接口都已下线（DECIDED 2026-11-20，#167 删实现），
// 项目详情里的「已装入的规则模板」还在用。装入记录用 tests/fixtures/agent-skill-records.json：下线前的代码在合成项目里真实跑出的
// 操作记录，由 seededServer 原样落盘，不走已下线的写接口。
import { createRequire } from "node:module";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
import { ids, records, RETIRED_POSTS, seededServer } from "./agent-skill-fixture.mjs";
import { current } from "../src/store.js";
const { chromium } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_MODULE ||
    "/Users/nat/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright",
);
const server = await seededServer();
const browser = await chromium.launch({ headless: true });
try {
  // seededServer 的合成名册默认不存在；写进三个合成项目，路径与旧记录里的一致。
  await writeFile(join(server.root, "no-roster.json"), JSON.stringify({
    projects: ["p1", "p2", "p3"].map((id) => ({ id, name: "合成项目" + id, path: join(server.root, "projects", id) })),
  }));
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [], retired = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname.replace(/^\/api/, "");
    if (RETIRED_POSTS.includes(path)) retired.push(path);
  });
  const before = await server.app.repository.read();
  const rules = page.getByRole("region", { name: "已装入的规则模板", exact: true });
  const installsRoute = "**/api/rule-templates/installs";
  async function openProject(id) {
    await page.locator(`[data-ps-cart="${id}"]`).click();
    await page.getByRole("region", { name: `合成项目${id} 档案`, exact: true }).getByRole("button", { name: "详情", exact: true }).click();
    await rules.waitFor();
  }
  async function closeProject() {
    await page.keyboard.press("Escape");
    await rules.waitFor({ state: "detached" });
  }
  // 每行：规则名、文件、版本；「可升级」只在装入版本不是最新版时出现。
  const rows = () => rules.getByRole("listitem").evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim()));
  const ruleTitle = current(records.state.assets.find((a) => a.id === ids.ruleR1)).title;
  const pendingTitle = current(records.state.assets.find((a) => a.id === ids.ruleR2)).title;

  // D-R3：记录还在读取时，不能说成没有装入。
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route(installsRoute, async (route) => { await held; await route.continue(); });
  await page.goto(server.app.url + "/#projects");
  await openProject("p1");
  await rules.getByText("正在读取装入记录").first().waitFor();
  assert.equal(await rules.getByText(/还没有通过工作台装入/).count(), 0);
  assert.equal(await rules.getByRole("listitem").count(), 0);
  release();
  await rules.getByRole("listitem").first().waitFor();
  await page.unroute(installsRoute);
  console.log("PASS D-R3 读取中如实显示，不当作没有装入");

  // D-R7：项目详情显示装入的模板、文件与版本；撤回后回到旧版的那份提示可升级，已是最新版的不提示。
  const p1 = (await rows()).sort();
  assert.equal(p1.length, 2);
  assert.ok(p1[0].startsWith(`${ruleTitle} AGENTS.md · v1.0`) && p1[0].endsWith("可升级"), p1[0]);
  assert.ok(p1[1].startsWith(`${ruleTitle} CLAUDE.md · v2.0`) && !p1[1].includes("可升级"), p1[1]);
  assert.match(await rules.innerText(), /只读 · 来自本机写入记录/);
  assert.equal(await rules.getByRole("button").count(), 0, "只读：没有装入、升级或撤回按钮");
  await closeProject();
  await openProject("p2");
  const p2 = (await rows()).sort();
  assert.equal(p2.length, 2);
  assert.ok(p2.some((row) => row.startsWith(`${ruleTitle} AGENTS.md · v2.0`)), p2.join("\n"));
  assert.ok(p2.some((row) => row.startsWith(`${pendingTitle} CLAUDE.md · 尚无已完成的写入`) && row.includes("v1.0 的写入未确认完成")), p2.join("\n"));
  await closeProject();
  await openProject("p3");
  await rules.getByText("这个项目还没有通过工作台装入规则模板。", { exact: true }).waitFor();
  console.log("PASS D-R7 项目详情显示已装模板、文件、版本、可升级与未确认的写入；没装过的如实说没有");

  // D-R3：读取失败如实显示，不说成没有装入；重新读取后恢复。
  await page.route(installsRoute, (route) =>
    route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "记录暂不可读" }) }));
  await page.reload();
  await openProject("p1");
  await rules.getByRole("alert").filter({ hasText: "装入记录读取失败：记录暂不可读。这不代表项目没有装入规则。" }).waitFor();
  assert.equal(await rules.getByText(/还没有通过工作台装入/).count(), 0);
  await page.unroute(installsRoute);
  // 重读期间显示读取中，不沿用失败或旧列表下结论。
  let releaseRetry;
  const heldRetry = new Promise((resolve) => { releaseRetry = resolve; });
  await page.route(installsRoute, async (route) => { await heldRetry; await route.continue(); });
  await rules.getByRole("button", { name: "重新读取装入记录", exact: true }).click();
  await rules.getByText("正在读取装入记录").first().waitFor();
  assert.equal(await rules.getByRole("alert").count(), 0);
  assert.equal(await rules.getByRole("listitem").count(), 0);
  releaseRetry();
  await rules.getByRole("listitem").first().waitFor();
  assert.deepEqual((await rows()).sort(), p1);
  await page.unroute(installsRoute);
  console.log("PASS D-R3 读取失败如实显示并可重试；重读期间不沿用旧结果");

  assert.deepEqual(await server.app.repository.read(), before, "查看不改主库");
  assert.deepEqual(retired, [], "页面不调用已下线的写接口");
  assert.deepEqual(errors, []);
  console.log("rule-templates-fix-browser PASS");
} finally {
  await browser.close();
  await server.close();
}
