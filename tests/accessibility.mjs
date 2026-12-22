// 逐页核对现在所有能打开的页面（src/pages.js 登记的全部 16 页：台面页、待定占位页、只能用地址打开的隐藏页）：
// axe（WCAG 2.1 A/AA）、标题层级、五种桌面宽度的横向溢出与内容区居中、页面脚本错误，另加几个常用弹层。
// 原 visual.mjs 的逐页截图、溢出、宽屏留白和顶栏标题核对已并入这里；截图存到 GUIJI_TEST_RESULTS（缺省 test-results/accessibility）。
// Agent、规则、项目空间读的都是临时目录里的合成内容，不读本机真实配置。
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { settle } from "./ui-v14-checks.mjs";
import { seed } from "../src/store.js";
import { PAGES } from "../src/pages.js";
import { readCockpitAgents } from "../server/cockpit-agents.mjs";
import { readCockpitRules } from "../server/cockpit-rules.mjs";

const out = process.env.GUIJI_TEST_RESULTS || "test-results/accessibility";
await mkdir(out, { recursive: true });
const synthetic = await realpath(await mkdtemp(join(tmpdir(), "accessibility-")));
const home = join(synthetic, "home");
await mkdir(join(home, ".claude"), { recursive: true });
await writeFile(join(home, ".claude", "CLAUDE.md"), "# 合成指令\n\n## 1. 合成章节\n只用于浏览器测试。\n\n## 9. 合成偏好\n共用出处：Vault P-08\n");
await mkdir(join(synthetic, "作品集"));
const rosterPath = join(synthetic, "projects.json");
await writeFile(rosterPath, JSON.stringify({ projects: [{ id: "portfolio", name: "作品集", path: join(synthetic, "作品集") }] }));
const app = await fixture({ discovery: {
  projectsSpace: { rosterPath },
  cockpitAgents: () => readCockpitAgents({ home }),
  cockpitRules: () => readCockpitRules({ home, git: async () => null }),
} });
const state = seed();
state.notes = [{ id: "a11y-note", type: "plain", title: "合成便签", text: "只用于浏览器测试的正文。", at: "2026-12-01T00:00:00.000Z" }];
await app.repository.write(state, { initialize: true });

// 每页读完数据后才出现的内容。等到它再核对，不拿骨架屏冒充。
const READY = {
  home: (p) => p.locator(".hx-mod-d .hx-module-body > *").first(),
  projects: (p) => p.locator("[data-ps-cart=portfolio]"),
  agents: (p) => p.getByRole("region", { name: "Claude Code 档案" }),
  rules: (p) => p.getByRole("heading", { name: "问题与变更" }),
  assets: (p) => p.locator(".asset-card").first(),
  prompts: (p) => p.locator(".asset-card").first(),
  notes: (p) => p.locator('[data-note-id="a11y-note"]'),
  learning: (p) => p.getByRole("heading", { name: "暂无收藏" }),
  settings: (p) => p.getByText(/^自检完成 · 7 项$/),
  diskslim: (p) => p.getByRole("heading", { name: "磁盘空间" }),
  selection: (p) => p.getByRole("heading", { name: "怎么用" }),
};
// 现有的标题跳级，已报告、未改产品（跳级不违反 WCAG A/AA）。多一处或少一处都会失败，修好后从这里删掉。
const KNOWN_SKIPS = { agents: ["h1→h3", "h2→h4"], assets: ["h1→h3"], prompts: ["h1→h3"], notes: ["h1→h3"] };
// Agent、规则两页的辅助文字用 --faint（#5d6987），对比度不够，已报告、未改产品：断言单独放在 cockpit-contrast-browser.mjs（现在不通过）。
// 这里只放行这两页的这一种颜色，别的颜色、别的规则照样失败；修好后把这个例外和那个脚本一起删掉。
const CONTRAST_PENDING = ["agents", "rules"];
const WIDTHS = [2560, 1920, 1440, 1280, 1024];

const browser = await chromium.launch();
const problems = [], reports = [];
async function scan(page, name) {
  await settle(page);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  await page.bringToFront();
  const pending = (v, n) => CONTRAST_PENDING.includes(name) && v.id === "color-contrast" && n.any[0]?.data?.fgColor === "#5d6987";
  const violations = result.violations.map((v) => ({ ...v, nodes: v.nodes.filter((n) => !pending(v, n)) })).filter((v) => v.nodes.length).map((v) => `${v.id} ${v.nodes.map((n) => n.target.join(" ")).join(" , ")}`);
  reports.push({ name, violations });
  problems.push(...violations.map((v) => `${name}：axe ${v}`));
}
async function overflow(page, name) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (extra > 0) problems.push(`${name}：横向溢出 ${extra}px`);
}
// 内容区在上限内铺满内容列，超过上限时左右空白相等，不能只剩右侧空档。
async function centered(page, name) {
  const gap = await page.evaluate(() => {
    const side = document.querySelector(".sidebar").getBoundingClientRect().right;
    const main = document.querySelector(".main-content").getBoundingClientRect();
    const max = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--content-max"));
    return { max, left: main.left - side, right: innerWidth - main.right, expected: Math.max(0, (innerWidth - side - max) / 2) };
  });
  assert.ok(gap.max > 0, "读不到内容区上限 --content-max");
  if (Math.abs(gap.left - gap.expected) > 2 || Math.abs(gap.right - gap.expected) > 2) problems.push(`${name}：内容区左右空白 ${Math.round(gap.left)}/${Math.round(gap.right)}，应为 ${Math.round(gap.expected)}`);
}
// 只有一个 h1 且排在最前；往下不跳级。
async function headings(page, id) {
  const levels = await page.locator("main").locator("h1,h2,h3,h4,h5,h6").evaluateAll((els) => els.filter((e) => e.checkVisibility()).map((e) => [Number(e.tagName[1]), e.textContent.trim()]));
  if (levels.filter(([n]) => n === 1).length !== 1 || levels[0]?.[0] !== 1) problems.push(`${id}：应只有一个 h1 且排在最前，实际 ${JSON.stringify(levels.slice(0, 4))}`);
  const skips = levels.flatMap(([n, text], i) => (i && n > levels[i - 1][0] + 1 ? [`h${levels[i - 1][0]}→h${n}`] : []));
  const found = [...new Set(skips)].join("、"), known = (KNOWN_SKIPS[id] ?? []).join("、");
  if (found !== known) problems.push(`${id}：标题跳级「${found}」，已知清单是「${known}」`);
}

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on("pageerror", (e) => problems.push(`页面脚本错误：${e.message}`));
  const go = async (id) => {
    await page.goto(`${app.url}/#${id}`);
    await page.locator(`main.page-${id} h1`).first().waitFor({ state: "attached" });
    await READY[id]?.(page).waitFor();
    await page.waitForLoadState("networkidle");
  };
  for (const { id } of PAGES) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await go(id);
    await scan(page, id);
    await headings(page, id);
    await page.screenshot({ path: join(out, `${id}-1440.png`), fullPage: true });
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      await overflow(page, `${id} ${width}`);
      await centered(page, `${id} ${width}`);
    }
  }
  assert.equal(reports.length, 16, "16 个页面都核对过");
  await page.setViewportSize({ width: 1440, height: 900 });

  // 弹层：同样核对 axe 与横向溢出。
  const layer = async (name, target) => {
    await target.waitFor();
    await scan(page, name);
    await overflow(page, name);
    await page.screenshot({ path: join(out, `${name}.png`) });
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  await go("prompts");
  await button("新建").click();
  await layer("弹层-新建资产", page.getByRole("dialog"));
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await button("查看 一次真正有用的复盘").click();
  await layer("弹层-资产详情", page.getByRole("dialog", { name: "资产详情" }));
  await button("编辑资产").first().click();
  await layer("弹层-编辑资产", page.getByRole("dialog", { name: /编辑资产/ }));
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: /编辑资产/ }).waitFor({ state: "detached" });
  if (await page.getByRole("dialog").count()) await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.getByLabel("在资产中搜索").fill("不存在的关键词");
  await layer("状态-搜索无结果", page.getByText("没有匹配的资产", { exact: true }));
  await page.keyboard.press("Meta+k");
  await page.getByLabel("全局搜索").fill("复盘");
  await layer("弹层-搜索工作台", page.getByRole("dialog", { name: "搜索工作台" }).getByRole("button", { name: /一次真正有用的复盘/ }));
  await page.keyboard.press("Escape");
  await go("settings");
  await button("导入备份").click();
  await layer("弹层-数据与备份", page.getByRole("dialog", { name: "数据与备份" }));
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });

  // 只用键盘选 Agent：Tab 到得了每一项，回车后选中状态与档案一起换。
  await go("agents");
  const codex = page.getByRole("tab", { name: /Codex/ });
  await page.getByRole("tab", { name: /Claude Code/ }).focus();
  await page.keyboard.press("Tab");
  assert.equal(await codex.evaluate((e) => e === document.activeElement), true, "Tab 从 Claude Code 到 Codex");
  await page.keyboard.press("Enter");
  await page.getByRole("region", { name: "Codex 档案" }).waitFor();
  assert.equal(await codex.getAttribute("aria-selected"), "true");
  assert.equal(await page.getByRole("tab", { selected: true }).count(), 1);

  // 顶栏临界宽度（D-UI1）：标题单行、完整位于顶栏内，不被搜索框挤压。
  await go("home");
  for (const width of [640, 641, 700, 768, 960, 961, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const m = await page.evaluate(() => {
      const bar = document.querySelector(".topbar").getBoundingClientRect(), title = document.querySelector(".topbar .crumbs strong");
      const r = title.getBoundingClientRect(), style = getComputedStyle(title), line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.6;
      return { inside: r.height > 0 && r.top >= bar.top && r.bottom <= bar.bottom, oneLine: r.height <= line * 1.5, whole: title.scrollWidth <= title.clientWidth + 1 };
    });
    if (!m.inside || !m.oneLine || !m.whole) problems.push(`${width} 顶栏标题 ${JSON.stringify(m)}`);
  }
  await writeFile(join(out, "report.json"), JSON.stringify({ reports, problems }, null, 2));
  if (problems.length) throw new Error(`${problems.length} 处不通过\n${problems.join("\n")}`);
  console.log(`PASS ${PAGES.length} 页与 6 个弹层状态：axe、标题层级、键盘选 Agent、${WIDTHS.join("/")} 宽无横向溢出且内容区居中、顶栏标题完整、无页面脚本错误`);
} finally {
  await browser.close();
  await app.close();
  await rm(synthetic, { recursive: true, force: true });
}
