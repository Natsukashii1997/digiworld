// 设置 →「知识开放」抽屉（知识仓库页已删除，2026-12-17 小工具合集）：界面上的开关经真实 MCP 调用核对是否真的生效。
// 1. 个人说明 MCP：默认拒绝；本人确认后能读、越界路径仍拒绝；三份接入配置示例用实际地址；Agent 提交的建议只入待处理；关闭后立即拒绝。
// 2. 知识源：默认不可检索；开放并排除后只返回允许的内容；非法排除目录报错且草稿保留；关闭后不可检索。
// 3. 飞书来源：默认关闭，说明同机访问范围，不给排除文件夹输入框；未核验时不能被 Agent 检索，打开设置不请求飞书账号。
// 保存失败、未知结果锁定与重新读取见 settings-knowledge-browser；目录重新确认见 knowledge-reconfirm-browser。
// 全部用合成目录与隔离服务，逐文件核对来源目录不变。
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { knowledge193Fixture, profile193 } from "./knowledge-v16-fixture.mjs";
import { createFeishuKnowledgeFiles, feishuPrincipalIdentity } from "../server/knowledge-feishu.mjs";
import { openSettingsDrawer } from "./settings-entry.mjs";
import { axe, geometry } from "./ui-v14-checks.mjs";

const output = process.env.GUIJI_TEST_RESULTS || "test-results/knowledge-v16";
await mkdir(output, { recursive: true });
const feishuCalls = [];
const app = await knowledge193Fixture({ feishuKnowledge: createFeishuKnowledgeFiles({
  principal: async () => { feishuCalls.push("principal"); return feishuPrincipalIdentity("cli_aacf58ab61b85beb", "ou_synthetic_visual"); },
  cli: async (args) => { feishuCalls.push(args.join(" ")); throw new Error("合成测试不应访问飞书"); },
}) });
const browser = await chromium.launch(), errors = [];

async function sourcesDigest() {
  const out = [];
  for (const entry of await readdir(join(app.base, "sources"), { withFileTypes: true, recursive: true }))
    if (entry.isFile()) {
      const path = join(entry.parentPath, entry.name);
      out.push(`${path} ${createHash("sha256").update(await readFile(path)).digest("hex")}`);
    }
  return out.sort();
}
async function mcp(name, args) {
  const response = await fetch(app.mcpUrl, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
  return (await response.json()).result;
}
const search = async (query) => {
  const r = await mcp("search_knowledge", { query });
  return r.isError ? [] : r.structuredContent.results;
};

try {
  const before = await sourcesDigest();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (e) => errors.push(e.message));
  const dialog = page.getByRole("dialog");
  const b = (name) => dialog.getByRole("button", { name, exact: true });
  const openDrawer = async () => { await openSettingsDrawer(page, "知识与 MCP"); await b("接入与授权").waitFor(); };
  const closeDrawer = async () => { await page.keyboard.press("Escape"); await dialog.waitFor({ state: "detached" }); };
  const sourceRow = (name) => dialog.locator(".st-row").filter({ has: page.getByRole("button", { name: `管理知识源 ${name}`, exact: true }) });

  // 1. 个人说明 MCP
  await page.goto(`${app.url}/#settings`);
  await openDrawer();
  await b("接入与授权").click();
  const profile = dialog.getByRole("region", { name: "个人说明", exact: true });
  await profile.getByText("未开启", { exact: true }).waitFor();
  assert.equal(await b("开启 MCP 读取").isDisabled(), true, "未勾选确认不能开启");
  assert.equal((await mcp("read_profile", {})).isError, true, "默认不允许 Agent 读取个人说明");
  await profile.locator(".mcp-url").waitFor();
  assert.equal(await profile.locator(".mcp-url").innerText(), app.mcpUrl);
  const examples = profile.getByRole("region", { name: "接入配置示例", exact: true });
  for (const [agent, pattern] of [["Codex", /\[mcp_servers\.workbench-profile\]/], ["Claude Code", /claude mcp add --transport http/], ["Hermes", /mcp_servers:/]]) {
    const text = await examples.getByRole("article", { name: agent, exact: true }).locator("pre").innerText();
    assert.match(text, pattern, `${agent} 配置写法`);
    assert.ok(text.includes(app.mcpUrl), `${agent} 配置示例使用实际 MCP 地址`);
  }
  await examples.getByText(/工作台不会自动修改任何 Agent 配置/).waitFor();
  await profile.getByLabel("我确认允许本机 Agent 通过 MCP 读取“个人上下文”正文").check();
  await b("开启 MCP 读取").click();
  await b("关闭 MCP 读取").waitFor();
  await profile.getByText("MCP 读取已开启", { exact: true }).waitFor();
  assert.equal((await mcp("read_profile", {})).structuredContent.files[0].content, profile193);
  assert.equal((await mcp("read_profile", { path: "方法/接力提示词.md" })).isError, true, "个人说明以外的路径仍拒绝");
  assert.deepEqual(await search("接力"), [], "开放个人说明不等于开放知识源");
  const proposed = await mcp("propose_profile_change", { path: "个人上下文/关于我.md", original: "结论先行。", proposed: "先结论，再依据。", reason: "合成验证", proposer: "Codex" });
  assert.equal(proposed.isError, false);
  assert.deepEqual((await app.workspace()).profileProposals.map((p) => p.status), ["pending"]);
  assert.equal(await app.original(), profile193, "建议不直接改原文");
  await geometry(page, "[role=dialog]", "个人说明 MCP");
  await axe(page, "个人说明 MCP");
  await page.screenshot({ path: join(output, "profile-mcp-1440.png") });
  // 刷新后仍是开启，并如实显示待处理条数；关闭立即生效。
  await page.reload();
  await openDrawer();
  await b("接入与授权").click();
  assert.match(await profile.locator(".profile-pending").innerText(), /^1 条/);
  await b("关闭 MCP 读取").click();
  await b("开启 MCP 读取").waitFor();
  assert.equal((await mcp("read_profile", {})).isError, true, "关闭后立即拒绝");
  await closeDrawer();
  console.log("PASS 个人说明 MCP：确认后真实可读、越界拒绝、配置示例用实际地址、建议只入待处理、关闭立即拒绝");

  // 2. 知识源范围
  await openDrawer();
  await sourceRow("我的 Vault").getByText("关闭", { exact: true }).waitFor();
  await b("管理知识源 我的 Vault").click();
  const excluded = dialog.getByLabel("排除文件夹（每行一个相对目录）", { exact: true });
  const share = dialog.getByRole("checkbox", { name: "开放知识给 Agent", exact: true });
  const agree = dialog.getByRole("checkbox", { name: "我已核对知识开放与排除范围", exact: true });
  assert.equal(await share.isChecked(), false);
  for (const bad of [" 排除 ", "../外部"]) {
    await share.check();
    await excluded.fill(bad);
    assert.equal(await b("保存知识范围").isDisabled(), true, "改动后要重新确认");
    await agree.check();
    await b("保存知识范围").click();
    await dialog.getByRole("alert").filter({ hasText: "排除目录应是可见的来源内相对文件夹" }).waitFor();
    assert.equal(await excluded.inputValue(), bad, "失败保留草稿");
  }
  assert.deepEqual(await search("接力"), [], "保存失败不开放");
  await excluded.fill("排除");
  await agree.check();
  await b("保存知识范围").click();
  await page.getByText("知识范围已保存", { exact: true }).waitFor();
  const results = await search("接力");
  assert.deepEqual(results.map((r) => r.path), ["方法/接力提示词.md"], "只返回已开放来源里未排除的内容");
  const note = await mcp("read_note", { sourceId: results[0].sourceId, path: results[0].path, expectedSha256: results[0].sha256 });
  assert.equal(note.isError, false);
  assert.match(JSON.stringify(note.structuredContent), /接力提示词0/);
  assert.equal((await mcp("read_note", { sourceId: results[0].sourceId, path: "排除/私密.md", expectedSha256: results[0].sha256 })).isError, true, "排除目录不能直接读");
  assert.equal((await mcp("read_profile", {})).isError, true, "开放知识源不等于开放个人说明");
  await geometry(page, "[role=dialog]", "知识源范围");
  await axe(page, "知识源范围");
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const boxes = await dialog.locator(".kh-policy .confirm-line,.kh-policy textarea,.kh-policy button").evaluateAll((els) => els.map((e) => ({ w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height })));
    assert.ok(boxes.length > 0 && boxes.every((box) => box.w >= 44 && box.h >= 44), `知识权限控件44px ${width} ${JSON.stringify(boxes)}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `知识源范围 ${width} 无横向溢出`);
  }
  await closeDrawer();
  await openDrawer();
  await sourceRow("我的 Vault").getByText("已开放", { exact: true }).waitFor();
  await sourceRow("我的 Vault").getByText(/1 个排除目录/).waitFor();
  await sourceRow("研究资料").getByText("关闭", { exact: true }).waitFor();
  await b("管理知识源 我的 Vault").click();
  await share.uncheck();
  await agree.check();
  await b("保存知识范围").click();
  await assertSharing("我的 Vault", false);
  assert.deepEqual(await search("接力"), [], "关闭后立即检索不到");
  await closeDrawer();
  console.log("PASS 知识源：默认关闭、非法排除目录报错并留草稿、开放后真实 MCP 只见允许内容、排除与关闭生效");

  // 3. 飞书来源
  const state = await app.workspace();
  const connected = await app.call("/knowledge/feishu/connect", { name: "合成飞书", wikiUrl: "https://feishu.cn/wiki/wikcnVisualRoot12345", confirmed: true, expectedRevision: state.revision });
  assert.equal(connected.status, 200);
  await page.reload();
  await openDrawer();
  await sourceRow("合成飞书").getByText("关闭", { exact: true }).waitFor();
  await b("管理知识源 合成飞书").click();
  await dialog.getByText(/^默认关闭。仅开放已核验的这个 Wiki 节点及其子树中的可读 Docx/).waitFor();
  await dialog.getByText(/同机可连接本机知识 MCP 的其他进程也可能读取此源/).waitFor();
  assert.equal(await excluded.count(), 0, "飞书来源没有本地排除文件夹");
  await axe(page, "飞书来源");
  assert.deepEqual(feishuCalls, [], "打开设置不请求飞书账号");
  await share.check();
  await agree.check();
  assert.equal(await share.isChecked(), true, "提交的确实是「开放」");
  const refused = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/knowledge/policy");
  await b("保存知识范围").click();
  assert.equal((await refused).status(), 409, "服务端拒绝开放未核验的飞书范围");
  await dialog.getByRole("alert").filter({ hasText: "飞书范围尚未核验，不能开放给 Agent" }).waitFor();
  // 拒绝已经返回之后再读主库，才说明没有开放（开放状态本来就是关，不能只看它是关）。
  assert.equal((await app.workspace()).connections.knowledgeSources.find((s) => s.name === "合成飞书").agentSharing, false);
  assert.deepEqual(feishuCalls, [], "未核验来源在请求飞书之前就被拒绝");
  console.log("PASS 飞书来源：默认关闭、说明同机访问范围、无排除文件夹、未核验不能开放且不请求账号");

  assert.deepEqual(await sourcesDigest(), before, "全程不改来源目录");
  assert.deepEqual(errors, []);
  await context.close();

  // 主库是唯一依据：界面保存完成后，来源的开放状态应变为期望值。
  async function assertSharing(name, expected) {
    for (const until = Date.now() + 20000; Date.now() < until; await new Promise((r) => setTimeout(r, 100)))
      if ((await app.workspace()).connections.knowledgeSources.find((s) => s.name === name).agentSharing === expected) return;
    assert.fail(`${name} 的开放状态没有变成 ${expected}`);
  }
} finally {
  await browser.close();
  await app.close();
}
