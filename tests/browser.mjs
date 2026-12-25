import {enterNew175,replace175,visible175} from "./notes-editor-helpers175.mjs";
import {openReferenceTools} from './reverse-v16-helpers.mjs';
import { fixture } from "./fixture.mjs";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, writeFile, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { zipSync, strToU8, unzipSync, strFromU8 } from "fflate";
import { openSettingsDrawer } from "./settings-entry.mjs";
import { readSkillZip } from "../src/skill-package.js";
import { makeAsset } from "../src/store.js";
import { readCockpitAgents } from "../server/cockpit-agents.mjs";
// 小工具合集（#178）主路径回归：台面上的页面，加上隐藏但直接输入地址仍能打开的页面。
// 名册、Agent 配置都是临时目录里的合成内容，不读本机真实数据。
const synthetic = await realpath(await mkdtemp(join(tmpdir(), "browser-main-")));
const agentHome = join(synthetic, "home");
await mkdir(join(agentHome, ".claude"), { recursive: true });
await writeFile(join(agentHome, ".claude", "CLAUDE.md"), "# 合成指令\n\n## 1. 合成章节\n只用于浏览器测试。\n");
for (const name of ["作品集", "知识编译器"]) await mkdir(join(synthetic, name));
const rosterPath = join(synthetic, "projects.json");
await writeFile(rosterPath, JSON.stringify({ projects: [
  { id: "portfolio", name: "作品集", path: join(synthetic, "作品集") },
  { id: "compiler", name: "知识编译器", path: join(synthetic, "知识编译器") },
] }));
const app = await fixture({ discovery: {
  projectsSpace: { rosterPath },
  cockpitAgents: () => readCockpitAgents({ home: agentHome }),
} });
const require = createRequire(import.meta.url);
const { chromium } = require(
  process.env.PLAYWRIGHT_MODULE ||
    "/Users/nat/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright",
);
await mkdir("test-results", { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  reducedMotion: "reduce",
  permissions: ["clipboard-read", "clipboard-write"],
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const passed = [];
const ok = (s) => {
  passed.push(s);
  console.log("PASS", s);
};
const go = async (id) => {
  await page.goto(app.url + "/#" + id);
  await page.locator(`main.page-${id} h1`).first().waitFor({ state: "attached" });
};
const cards = () => page.locator(".asset-card");
const nav = page.getByRole("navigation", { name: "主导航" });
const close = async () =>
  page.getByRole("button", { name: "关闭", exact: true }).first().click();
try {
  await go("prompts");
  // 演示数据仍是六份；「提示词」页只放其中两份 Prompt，没有类型页签。
  await cards().first().waitFor();
  assert.equal((await app.repository.read()).assets.filter((a) => !a.archived).length, 6);
  assert.equal(await cards().count(), 2);
  assert.equal(await page.getByRole("group", { name: "资产类型" }).count(), 0);
  assert.deepEqual(await nav.locator(".nav-item > span").allTextContents(), [
    "随手记", "个人收藏", "提示词", "磁盘清理",
    "设计灵感采集器", "超级剪贴板", "AI 文件整理器", "万物悬浮窗", "AI 划词助手", "设置",
  ]);
  await page.screenshot({
    path: "test-results/01-prompts-desktop.png",
    fullPage: true,
  });
  // 资产仓库不进导航，直接输入地址仍能打开：三个页签，默认 Prompt；Skill 页只读 my-skills，不显示演示 Skill。
  await go("assets");
  const types = page.getByRole("group", { name: "资产类型" });
  await cards().first().waitFor();
  assert.deepEqual((await types.getByRole("button").allTextContents()).map((t) => t.replace(/\s+/g, "")), ["Prompt2", "Design0", "Skill0"]);
  assert.equal(await cards().count(), 2);
  await types.getByRole("button", { name: /^Skill/ }).click();
  await page.getByText("读不到 my-skills", { exact: true }).waitFor();
  assert.equal(await cards().count(), 0);
  await types.getByRole("button", { name: /^Design/ }).click();
  await page.getByText("还没有符合条件的资产", { exact: true }).waitFor();
  assert.equal(await cards().count(), 0);
  ok("冷启动：提示词页两份 Prompt、侧栏只有台面上的工具；资产仓库三页签直接输入地址可开");
  await go("prompts");
  const chips = page.getByRole("group", { name: "按分类筛选" });
  await chips.getByRole("button", { name: /^思考决策\s*1$/ }).click();
  assert.deepEqual(await cards().locator("h2").allInnerTexts(), ["把模糊想法，变成清晰问题"]);
  await chips.getByRole("button", { name: /^全部\s*2$/ }).click();
  assert.equal(await cards().count(), 2);
  // 置顶项排第一、数量行计数；取消后恢复原顺序，不影响后续步骤。
  const order = await cards().locator("h2").allInnerTexts();
  const last = order.at(-1);
  await page.getByRole("button", { name: `置顶 ${last}`, exact: true }).click();
  await page.getByRole("button", { name: `取消置顶 ${last}`, exact: true }).waitFor();
  assert.deepEqual(await cards().locator("h2").allInnerTexts(), [last, ...order.slice(0, -1)]);
  assert.match(await page.locator(".collection-meta").innerText(), /置顶 1/);
  await page.getByRole("button", { name: `取消置顶 ${last}`, exact: true }).click();
  await page.getByRole("button", { name: `置顶 ${last}`, exact: true }).waitFor();
  assert.deepEqual(await cards().locator("h2").allInnerTexts(), order);
  assert.doesNotMatch(await page.locator(".collection-meta").innerText(), /置顶/);
  // 搜索覆盖标题和正文：「复盘」命中标题，「补充背景」只出现在另一份的正文里。
  await page.getByLabel("在资产中搜索").fill("复盘");
  assert.deepEqual(await cards().locator("h2").allInnerTexts(), ["一次真正有用的复盘"]);
  await page.getByLabel("在资产中搜索").fill("补充背景");
  assert.deepEqual(await cards().locator("h2").allInnerTexts(), ["把模糊想法，变成清晰问题"]);
  await page.getByLabel("在资产中搜索").fill("");
  assert.equal(await cards().count(), 2);
  ok("分类、置顶和搜索过滤");
  await page.getByRole("button", { name: "新建", exact: true }).click();
  // 新建只给 Prompt / Design：自建 Skill 以 my-skills 为准，这里不再收录 ZIP。
  assert.deepEqual(await page.getByRole("radiogroup", { name: "资产类型" }).getByRole("radio").allInnerTexts(), ["Prompt", "设计"]);
  await page.getByRole("radio", { name: "Prompt", exact: true }).click();
  await page.getByLabel("名称", { exact: true }).fill("测试：我的提示词");
  await page.getByLabel("一句话说明").fill("验证创建、版本和持久化");
  await page.getByLabel("提示词全文").fill("这是第一版。");
  await page.getByLabel("标签", { exact: true }).fill("测试，个人");
  await page.getByRole("button", { name: "保存资产", exact: true }).click();
  await page
    .getByRole("button", { name: "查看 测试：我的提示词", exact: true })
    .waitFor();
  await page.reload();
  await page
    .getByRole("button", { name: "查看 测试：我的提示词", exact: true })
    .click();
  assert.match(await page.locator(".content-preview").innerText(), /第一版/);
  ok("Prompt 创建并刷新后保留");
  await page.getByRole("button", { name: "复制全文", exact: true }).click();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    "这是第一版。",
  );
  ok("全文复制真实写入剪贴板");
  await page.getByRole("button", { name: "编辑资产", exact: true }).click();
  await page.getByLabel("提示词全文").fill("这是第二版。");
  await page.getByRole("button", { name: "保存新版本", exact: true }).click();
  await page.getByRole("button", { name: "历史 2", exact: true }).click();
  await page.getByRole("button", { name: "恢复此版本", exact: true }).click();
  await page
    .getByRole("button", { name: "确认恢复为新版本", exact: true })
    .click();
  await page.getByRole("button", { name: "历史 3", exact: true }).waitFor();
  await page.getByRole("button", { name: "内容预览", exact: true }).click();
  assert.equal(
    await page.locator(".content-preview").innerText(),
    "这是第一版。",
  );
  await page.screenshot({
    path: "test-results/02-asset-drawer.png",
    fullPage: false,
  });
  ok("编辑追加版本，历史恢复生成第三版");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "资产详情" }).waitFor({ state: "detached" });
  await page.getByRole('button',{name:'删除 测试：我的提示词',exact:true}).waitFor();
  await page.getByRole('button',{name:'查看 测试：我的提示词',exact:true}).waitFor();
  ok("资产卡提供直接删除入口，历史版本仍可查看");
  // 旧 Skill 的 ZIP 收录入口已下线（#111、#93），历史数据保留：往测试主库放一份早先收录的完整包，从首页打开只读详情再导出。
  const packageBytes = zipSync({
    "sample/SKILL.md": strToU8("# Sample\n完整包测试"),
    "sample/references/中文.md": strToU8("参考文件"),
    "sample/assets/binary.bin": new Uint8Array([0, 1, 2, 255]),
  });
  const legacy = makeAsset({ type: "Skill", title: "测试完整 Skill", ...readSkillZip(packageBytes) });
  await app.repository.updateAssets((assets) => [...assets, legacy], { expectedRevision: (await app.repository.read()).revision });
  await go("home");
  await page.reload();
  await page.locator(".hx-mod-a").getByRole("button", { name: /测试完整 Skill/ }).first().click();
  const legacyDetail = page.getByRole("dialog", { name: "资产详情" });
  await legacyDetail.getByRole("region", { name: "只读收录" }).waitFor();
  assert.equal(await legacyDetail.getByRole("button", { name: "编辑资产", exact: true }).count(), 0);
  assert.equal(await legacyDetail.getByRole("button", { name: /复制/ }).count(), 0);
  const downloaded = page.waitForEvent("download");
  await legacyDetail.getByRole("button", { name: "导出 ZIP", exact: true }).click();
  const d = await downloaded;
  const bytes = await readFile(await d.path());
  const output = unzipSync(bytes);
  assert.equal(Object.keys(output).length, 3);
  assert.equal(strFromU8(output["sample/references/中文.md"]), "参考文件");
  assert.deepEqual(
    Array.from(output["sample/assets/binary.bin"]),
    [0, 1, 2, 255],
  );
  await close();
  await legacyDetail.waitFor({ state: "detached" });
  ok("旧 Skill 只读详情导出 ZIP：中文路径与二进制文件完整往返");
  await go("notes");
  await enterNew175(page);
  await replace175(page,"一个值得保留的想法。");
  await page.getByRole("button", { name: "贴上" }).click();
  await page
    .getByRole("status")
    .filter({ hasText: "已保存本地随手记" })
    .waitFor();
  await page.getByText("一个值得保留的想法。", { exact: true }).waitFor();
  await page.reload();
  await page.getByText("一个值得保留的想法。", { exact: true }).waitFor();
  const savedNote = (await app.repository.read()).notes.find((n) => n.text === "一个值得保留的想法。");
  await page.locator(`[data-note-id="${savedNote.id}"] .sn-body`).click();
  await replace175(page,"修改后的想法。");
  await page.getByRole("button", { name: "保存修改", exact: true }).click();
  await page.getByText("修改后的想法。", { exact: true }).waitFor();
  ok("随手记创建、编辑、刷新持久化");
  // 项目空间不进导航，直接输入地址可开；项目只来自名册，打开和刷新都不改本机登记。
  const connectionsBefore = JSON.stringify((await app.repository.read()).connections || null);
  await go("projects");
  const carts = page.locator("[data-ps-cart]");
  await carts.first().waitFor();
  assert.deepEqual(await carts.evaluateAll((els) => els.map((e) => e.dataset.psCart)), ["portfolio", "compiler"]);
  await page.locator('[data-ps-cart="compiler"]').click();
  await page.getByRole("region", { name: "知识编译器 档案", exact: true }).waitFor();
  await page.screenshot({
    path: "test-results/03-projects.png",
    fullPage: true,
  });
  await page.reload();
  await carts.first().waitFor();
  assert.equal(await carts.count(), 2);
  assert.equal(JSON.stringify((await app.repository.read()).connections || null), connectionsBefore);
  await page.getByRole("button", { name: "设置", exact: true }).last().click();
  await page.locator("main.page-settings").waitFor();
  await openSettingsDrawer(page, "项目设置");
  const projectDrawer = page.getByRole("dialog", { name: "项目空间设置", exact: true });
  assert.equal(await projectDrawer.getByLabel("本地项目目录（每行一个绝对路径）").count(), 0, "扫描目录已下线");
  assert.match(await projectDrawer.innerText(), /名册/);
  await close();
  ok("项目空间按名册列出、选中看档案，刷新不改本机登记；设置里不再有扫描目录");
  await go("agents");
  const roster = page.getByRole("tablist", { name: "选择 Agent" });
  await roster.waitFor();
  assert.equal(await roster.getByRole("tab").count(), 4);
  await page.getByRole("region", { name: "Claude Code 档案" }).waitFor();
  assert.match(await page.getByLabel("Claude Code 全局指令全文").innerText(), /只用于浏览器测试/);
  await roster.getByRole("tab", { name: /Codex/ }).click();
  await page.getByRole("region", { name: "Codex 档案" }).waitFor();
  await page.getByText(/未知：本机读不到\s*~\/\.codex\/AGENTS\.md/).waitFor();
  await page.screenshot({ path: "test-results/04-agents.png", fullPage: true });
  ok("Agent 只读档案：四个 Agent，读到的指令照实显示，读不到的写未知");
  // 夜巡、知识库、版本归档、日历的独立页面已删除：旧地址回世界总览。
  for (const id of ["night", "knowledge", "history", "calendar"]) {
    await page.goto(app.url + "/#" + id);
    await page.reload();
    await page.locator("main.page-home h1").waitFor({ state: "attached" });
    assert.equal(new URL(page.url()).hash, "#home", id);
  }
  await go("settings");
  await openSettingsDrawer(page, "知识与 MCP");
  const knowledgeDrawer = page.getByRole("dialog", { name: "知识开放", exact: true });
  await knowledgeDrawer.getByText("尚未连接来源", { exact: true }).waitFor();
  await page.screenshot({
    path: "test-results/06-knowledge.png",
    fullPage: true,
  });
  await close();
  ok("已删除页面的旧地址回世界总览；未连接知识来源在设置里如实显示");
  await go("references");
  await openReferenceTools(page);
  await page.getByRole("button", { name: "保存参考", exact: true }).click();
  await page.getByRole("dialog").getByLabel("标题", { exact: true }).fill("Apple 设计参考");
  await page.getByLabel("来源链接").fill("https://www.apple.com/");
  await page.getByLabel("好在哪里（选填）").fill("留白与排版层级");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "保存参考", exact: true })
    .click();
  const saved = page.getByRole("link", { name: /Apple 设计参考/ });
  await saved.waitFor();
  assert.equal(await saved.getAttribute("href"), "https://www.apple.com/");
  assert.match(await saved.getAttribute("rel"), /noreferrer/);
  await page.locator("details.rf-tools").getByText("留白与排版层级", { exact: true }).waitFor();
  ok("参考资料本地保存与安全链接");
  await page.keyboard.press("Meta+k");
  // 隐藏页面的内容不进搜索：演示 Skill 搜不到，Prompt 搜得到。
  await page.getByLabel("全局搜索").fill("有依据的深度研究");
  await page.getByText("没有匹配“有依据的深度研究”的记录。", { exact: true }).waitFor();
  await page.getByLabel("全局搜索").fill("我的提示词");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /测试：我的提示词/ })
    .click();
  await page.getByRole("dialog", { name: "资产详情" }).waitFor();
  assert.equal(new URL(page.url()).hash, "#prompts");
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("dialog").count(), 0);
  ok("全局搜索快捷键、详情跳转、Escape 关闭");
  await go("settings");
  // 应用内模型连接已下线（#111），自检行里没有它；其余 7 行照实列出。
  await page.getByText("自检完成 · 7 项", { exact: true }).waitFor();
  assert.deepEqual((await page.locator("[data-line]").evaluateAll((els) => els.map((e) => e.dataset.line))).sort(),
    ["ai", "aihot", "backup", "calendar", "daemon", "knowledge", "scan"]);
  assert.equal(await page.getByRole("region", { name: "真实模型连接", exact: true }).count(), 0);
  await openSettingsDrawer(page,"数据与备份");
  assert.equal(await page.getByRole("button", { name: "移除示例", exact: true }).count(), 0);
  const beforeHideDemos = await app.repository.read();
  await app.repository.write({ ...beforeHideDemos, assets: beforeHideDemos.assets.map(asset => asset.demo ? { ...asset, archived: true } : asset) });
  await go("prompts");
  await page.reload();
  await page.getByRole("button", { name: "查看 测试：我的提示词", exact: true }).waitFor();
  assert.equal(await cards().count(), 1);
  ok("设置自检行与数据抽屉；旧示例归档后不进入提示词列表");
  const fresh = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const mobile = await fresh.newPage();
  mobile.on("pageerror", (e) => errors.push(e.message));
  await mobile.goto(app.url + "/#prompts");
  await mobile.getByRole("heading", { name: /^提示词/ }).waitFor();
  await mobile.screenshot({
    path: "test-results/07-prompts-mobile.png",
    fullPage: true,
  });
  for (const id of [
    "home",
    "notes",
    "learning",
    "prompts",
    "diskslim",
    "settings",
    "assets",
    "agents",
    "projects",
    "references",
  ]) {
    await mobile.goto(app.url + "/#" + id);
    await mobile.locator(`main.page-${id} h1`).first().waitFor({ state: "attached" });
    assert.equal(
      await mobile.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
      `overflow: ${id}`,
    );
  }
  await mobile.getByRole("button", { name: "打开导航" }).click();
  await mobile.getByRole("button", { name: /^提示词/ }).click();
  await mobile.getByRole("button", { name: "新建", exact: true }).click();
  assert.equal(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await mobile.screenshot({
    path: "test-results/08-create-mobile.png",
    fullPage: false,
  });
  await mobile.keyboard.press("Escape");
  ok("390px 窄屏：十个页面无横向溢出，移动导航与弹窗可用");
  await go("prompts");
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByLabel("名称", { exact: true }).fill("未保存的草稿");
  await page.keyboard.press("Meta+k");
  assert.equal(await page.getByRole("dialog").count(), 1);
  assert.equal(
    await page.getByLabel("名称", { exact: true }).inputValue(),
    "未保存的草稿",
  );
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(
      () => !!document.activeElement.closest("[role=dialog]"),
    ),
    true,
  );
  await page.keyboard.press("Escape");
  ok("编辑弹窗内 Cmd+K 不叠开搜索，焦点保留在单一弹窗");
  await go("notes");
  // 随手记同一时间只让一个窗口编辑：第二个窗口说明原因、不能新建；第一个窗口照常保存。
  const second = await context.newPage();
  second.on("pageerror", (e) => errors.push(e.message));
  await second.goto(app.url + "/#notes");
  await second.getByText(/这个入口正在另一窗口编辑/).waitFor();
  assert.equal(await second.getByRole("button", { name: "新建普通便签", exact: true }).isDisabled(), true);
  await enterNew175(page);
  await replace175(page,"主标签新增：必须保留");
  await page.getByRole("button", { name: "贴上" }).click();
  const kept = page.locator(".sn[data-note-id]").filter({ hasText: "主标签新增：必须保留" });
  await kept.waitFor();
  // 第一个窗口离开后由第二个窗口接手；它编辑期间同一条便签在别处改过：保存被拒绝，不覆盖对方，自己的输入可以找回。
  await go("prompts");
  await second.reload();
  await second.locator(".sn[data-note-id]").filter({ hasText: "主标签新增：必须保留" }).locator(".sn-body").click();
  await replace175(second,"旧内容未保存：不能覆盖");
  const elsewhere = await app.repository.read();
  await app.repository.write({
    ...elsewhere,
    notes: elsewhere.notes.map((n) => n.text === "主标签新增：必须保留" ? { ...n, text: "别处已更新：必须保留" } : n),
  }, { expectedRevision: elsewhere.revision });
  await second.getByRole("button", { name: "保存修改", exact: true }).click();
  await second.getByRole("alert").filter({ hasText: "这项内容已在别处修改，当前输入已保留，请核对后再保存。" }).waitFor();
  await second.getByRole("alert").filter({ hasText: "保存结果待核对，输入仍保留" }).waitFor();
  await second.getByRole("button", { name: "返回失败输入", exact: true }).click();
  assert.equal(await visible175(second), "旧内容未保存：不能覆盖");
  const afterConflict = (await app.repository.read()).notes.map((n) => n.text);
  assert.ok(afterConflict.includes("别处已更新：必须保留"));
  assert.ok(!afterConflict.some((text) => text.includes("不能覆盖")));
  // 提示里没有内部错误；草稿已留在本机，切到别的页面不会被拦下，回来输入还在。
  assert.ok(!(await second.getByRole("alert").allInnerTexts()).some((text) => /JSON|structuredClone|HTML\w*Element/.test(text)));
  await second.locator(".nav-item", { hasText: "提示词" }).click();
  await second.waitForURL(/#prompts/);
  await second.locator(".nav-item", { hasText: "随手记" }).click();
  await second.waitForURL(/#notes/);
  await second.getByRole("alert").filter({ hasText: "这条记录已被其他页面修改或删除，当前输入已保留" }).waitFor();
  assert.equal(await visible175(second), "旧内容未保存：不能覆盖");
  await second.close();
  // 编辑权用浏览器锁交接，等关掉的窗口放开后第一个窗口再进来：没保存成的输入和冲突说明都要接得回来。
  await page.waitForFunction(async () => !(await navigator.locks.query()).held.some((lock) => lock.name.endsWith(":notes")));
  await go("notes");
  await page.getByRole("alert").filter({ hasText: "这条记录已被其他页面修改或删除，当前输入已保留" }).waitFor();
  assert.equal(await visible175(page), "旧内容未保存：不能覆盖");
  // 没有这份草稿的浏览器看到的是别处保存的内容。
  const clean = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const wall = await clean.newPage();
  await wall.goto(app.url + "/#notes");
  await wall.locator(".sn[data-note-id]").filter({ hasText: "别处已更新：必须保留" }).waitFor();
  assert.equal(await wall.locator(".sn[data-note-id]").filter({ hasText: "不能覆盖" }).count(), 0);
  await clean.close();
  // 冲突提示里的两个按钮，鼠标点一次就生效。先「用别处的」：放弃自己的输入，主库不变。
  const theirs = page.locator(".sn[data-note-id]").filter({ hasText: "别处已更新：必须保留" });
  await page.getByRole("button", { name: "用别处的", exact: true }).click();
  await page.getByRole("textbox", { name: "随手记内容", exact: true }).waitFor({ state: "detached" });
  await theirs.waitFor();
  assert.deepEqual((await app.repository.read()).notes.map((n) => n.text), afterConflict);
  // 再制造一次冲突，点「另存为新便签」：别处内容不动，自己的输入另存一条。
  await theirs.locator(".sn-body").click();
  await replace175(page, "冲突后另存的输入");
  const again = await app.repository.read();
  await app.repository.write({
    ...again,
    notes: again.notes.map((n) => n.text === "别处已更新：必须保留" ? { ...n, text: "别处又更新：必须保留" } : n),
  }, { expectedRevision: again.revision });
  await page.getByRole("button", { name: "保存修改", exact: true }).click();
  await page.getByRole("button", { name: "返回失败输入", exact: true }).click();
  await page.getByRole("button", { name: "另存为新便签", exact: true }).click();
  await page.getByRole("textbox", { name: "随手记内容", exact: true }).waitFor({ state: "detached" });
  await page.locator(".sn[data-note-id]").filter({ hasText: "冲突后另存的输入" }).waitFor();
  const afterFork = (await app.repository.read()).notes.map((n) => n.text);
  assert.equal(afterFork.length, afterConflict.length + 1);
  assert.ok(afterFork.includes("别处又更新：必须保留") && afterFork.includes("冲突后另存的输入"));
  ok("第二个窗口不能同时编辑；同一条被别处改过时拒绝覆盖，对方内容保留，未保存的输入换窗口也能找回；「用别处的」「另存为新便签」点一次就生效");
  await go("references");
  await openReferenceTools(page);
  await page.getByRole("button", { name: "保存参考", exact: true }).click();
  await page.getByRole("dialog").getByLabel("标题", { exact: true }).fill("存储失败验证");
  await page.getByLabel("来源链接").fill("https://example.com");
  await page.route("**/api/workspace", (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "保存失败：模拟磁盘不可写" }),
        })
      : route.continue(),
  );
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "保存参考", exact: true })
    .click();
  await page.getByRole("alert").filter({ hasText: "保存失败" }).waitFor();
  assert.equal(await page.getByRole("dialog").count(), 1);
  assert.equal(await page.getByRole("dialog").getByLabel("标题", { exact: true }).inputValue(), "存储失败验证");
  assert.equal(
    await page.getByRole("status").filter({ hasText: "请填写有效" }).count(),
    0,
  );
  ok("存储故障显示真实原因，不关闭表单或误报链接错误");
  assert.deepEqual(errors, []);
  ok("所有验证路径无浏览器 JavaScript 异常");
  await writeFile(
    "test-results/browser-report.json",
    JSON.stringify({ at: new Date().toISOString(), passed, errors }, null, 2),
  );
} finally {
  await browser.close();
  await app.close();
  await rm(synthetic, { recursive: true, force: true });
}
