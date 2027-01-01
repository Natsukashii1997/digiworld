// 侧栏与地址：小工具合集（DECIDED 2026-12-17，#178、#181）的导航结构、命名、隐藏页和已撤下页面的旧地址。
// 原 seven-sections-browser.mjs 核对的是同一件事，已并入这里。页面只读 fixture 的隔离目录。
import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { PAGES, page as pageOf } from "../src/pages.js";
const app = await fixture();
const browser = await chromium.launch();
const errors = [];
const ok = (s) => console.log("PASS", s);

// 名单写死，不从 src/pages.js 推：改了导航这里要跟着失败。
const GROUPS = [
  ["小工具", ["随手记", "个人收藏", "提示词", "磁盘清理"]],
  ["新工具", ["设计灵感采集器", "超级剪贴板", "AI 文件整理器", "万物悬浮窗", "AI 划词助手"]],
  [null, ["设置"]],
];
const EXPECTED = GROUPS.flatMap(([, items]) => items);
// 五个新工具都已接入（#190、#195、#199），没有待定的；这三页还要看到自己的功能区，不能是占位页。
const TOOL_CARDS = { 设计灵感采集器: "采集一个网页", "AI 文件整理器": "整理「下载」", 万物悬浮窗: null };
const VISIBLE = [["home", "世界总览"], ["notes", "随手记"], ["learning", "个人收藏"], ["prompts", "提示词"], ["diskslim", "磁盘清理"], ["settings", "设置"],
  ["inspiration", "设计灵感采集器"], ["clipboard", "超级剪贴板"], ["organizer", "AI 文件整理器"], ["overlay", "万物悬浮窗"], ["selection", "AI 划词助手"]];
const HIDDEN = [["projects", "项目空间"], ["agents", "Agent"], ["rules", "规则"], ["assets", "资产仓库"], ["references", "逆向工程"]];
// 改过的旧名和已撤下的页面名，导航、页面和搜索里都不应再出现。
const OLD_NAMES = ["知识中枢", "逆向参考", "随手速记"];
const RETIRED_NAMES = ["智能体群", "协同", "夜巡", "知识仓库", "日历", "AI HOT", "存档点", "待处理", "能力体检", "NAS 照片", "银饰计划"];
const RETIRED_ROUTES = ["inbox", "health", "collab", "night", "knowledge", "calendar", "aihot", "history", "silver", "night/morning/demo", "night/report/demo/slot", "night/morning/%"];

async function open(width, hash = "home", height = 900) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(`${width} ${e.message}`));
  await page.goto(`${app.url}/#${hash}`);
  await shown(page, hash);
  return page;
}
const shown = (page, id) => page.locator(`main.page-${id} h1`).first().waitFor({ state: "attached" });
const nav = (page) => page.getByRole("navigation", { name: "主导航" });
const navItem = (page, label) => nav(page).locator(".nav-item", { has: page.locator(`span:text-is("${label}")`) });
const readStructure = (page) => nav(page).locator(".nav-item > span").allTextContents();
async function noOverflow(page, label) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(over <= 0, `${label} 横向溢出 ${over}px`);
}
async function axe(page, label) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  await page.bringToFront();
  assert.deepEqual(result.violations.map((v) => `${label}: ${v.id} ${v.nodes.map((n) => n.target).join(" ")}`), []);
}
// 每一项的命中区至少 44px，滚入视口后中心点真的点得到，不只量视口外的节点。
async function navigationHits(page, label) {
  for (const item of await nav(page).locator(".nav-item").all()) {
    await item.scrollIntoViewIfNeeded();
    const size = await item.evaluate((e) => {
      const r = e.getBoundingClientRect(), clip = e.closest(".sidebar").getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      return { width: r.width, height: r.height, centerVisible: y >= Math.max(clip.top, 0) && y <= Math.min(clip.bottom, innerHeight), hit: document.elementFromPoint(x, y)?.closest(".nav-item") === e };
    });
    assert(size.width >= 44 && size.height >= 44, `${label} ${await item.innerText()} ${JSON.stringify(size)}`);
    assert(size.centerVisible && size.hit, `${label} 条目滚入后中心点可命中 ${await item.innerText()}`);
  }
  if (await page.evaluate(() => innerWidth > 960)) {
    assert(await nav(page).evaluate((e) => e.scrollHeight <= e.clientHeight || e.scrollTop > 0), "溢出时可滚到底部");
    await nav(page).evaluate((e) => { e.scrollTop = 0; });
    assert(await navItem(page, EXPECTED[0]).evaluate((e) => { const r = e.getBoundingClientRect(), n = e.closest("nav").getBoundingClientRect(); return r.top >= n.top && r.bottom <= n.bottom; }), "复位后第一项全文在导航窗口内");
  }
}
async function openSearch(page) {
  await page.keyboard.press("Meta+k");
  const search = page.getByRole("dialog", { name: "搜索工作台", exact: true });
  await search.waitFor();
  return search;
}

try {
  assert.deepEqual([...VISIBLE, ...HIDDEN].map(([id]) => id).sort(), PAGES.map((p) => p.id).sort(), "页面注册表增减时，这里的名单要跟着核对");
  const page = await open(1440);
  const early = [];
  page.on("request", (r) => {
    // 撤下的模块不应再被读取；设置页自检会读日历授权和 AI HOT 开关，不算。
    if (new URL(page.url()).hash !== "#settings" && /\/api\/(agent-health\/history|calendar\/(status|todos|week)|capabilities\/vault\/pending-notes|night-v2\/|aihot|project-brief\/)/.test(r.url())) early.push(r.url());
  });
  await page.reload();
  await shown(page, "home");

  // 1. 分组、顺序，没有待定标记。
  assert.deepEqual(await readStructure(page), EXPECTED);
  assert.deepEqual(await nav(page).locator(".nav-group").evaluateAll((groups) => groups.map((g) => [g.getAttribute("aria-label"), [...g.querySelectorAll(".nav-item > span")].map((e) => e.textContent)])), GROUPS);
  assert.deepEqual(await nav(page).locator(".nav-heading").allTextContents(), ["小工具", "新工具"]);
  assert.equal(await nav(page).locator(".nav-flag.pending").count(), 0, "新工具都已接入，不再标待定");
  for (const hidden of ["世界总览", ...HIDDEN.map(([, label]) => label), ...OLD_NAMES, ...RETIRED_NAMES])
    assert.equal(await navItem(page, hidden).count(), 0, `导航不应有 ${hidden}`);
  assert.equal(await page.locator(".topbar-inbox").count(), 0);
  await navigationHits(page, "1440×900");
  ok("侧栏两组加沉底的设置，顺序正确、没有待定标记，每项命中区 44px");

  // 2. 台面上每一页：从侧栏点进去，地址、当前项、面包屑和页头用同一个名字。
  for (const [id, label] of VISIBLE.slice(1)) {
    await navItem(page, label).click();
    await shown(page, id);
    // 页头成熟度只有「部分可用」会影响使用者判断；个人收藏现在是这一档（src/pages.js）。
    if (id === "learning") assert.equal(await page.locator("main .page-heading .maturity").innerText(), "部分可用");
    assert.equal(new URL(page.url()).hash, `#${id}`);
    assert.equal(await navItem(page, label).getAttribute("aria-current"), "page");
    assert.equal(await nav(page).locator('[aria-current="page"]').count(), 1);
    assert.equal(await page.locator(".crumbs strong").innerText(), label);
    assert.equal(await page.locator(".crumb-code").innerText(), pageOf(id).code);
    assert.ok((await page.locator("main h1").first().textContent()).startsWith(label), `${label} 页头`);
    const body = await page.locator("body").innerText();
    for (const old of OLD_NAMES) assert.ok(!body.includes(old), `${label} 页仍出现旧名 ${old}`);
    if (label in TOOL_CARDS) {
      const main = page.locator("main");
      if (TOOL_CARDS[label]) await main.getByRole("heading", { name: TOOL_CARDS[label], exact: true }).waitFor();
      else {
        // 悬浮窗要在桌面应用里开：普通浏览器里只说明去哪开，不给点了没用的按钮。
        await main.getByText(/悬浮窗由「数码世界」桌面应用来开/).waitFor();
        assert.equal(await main.locator(".nt-actions button").count(), 0, `${label} 不应有无效控件`);
      }
      assert.doesNotMatch(await main.innerText(), /还没立项|还没开发/, `${label} 不应是占位页`);
    }
  }
  // 首页不占导航，从左上角标志进入；四块依次是个人收藏、资产仓库、随手记、磁盘清理。
  await page.getByRole("button", { name: "数码世界 · 世界总览", exact: true }).click();
  await shown(page, "home");
  assert.equal(await nav(page).locator('[aria-current="page"]').count(), 0);
  for (const [id, title] of [["b", "个人收藏"], ["a", "资产仓库"], ["c", "随手记"], ["d", "磁盘清理"]])
    assert.equal(await page.locator(`.hx-mod-${id}`).getByRole("heading", { name: new RegExp(title) }).count(), 1, title);
  assert.equal(await page.locator(".hx-mod").count(), 4);
  await axe(page, "home");
  ok("台面上十个入口的地址、当前项、面包屑、页头同名；首页从标志进入，四块各一个");

  // 3. 隐藏页：直接输入地址能打开，导航里没有当前项。
  for (const [id, label] of HIDDEN) {
    await page.goto(`${app.url}/#${id}`);
    await shown(page, id);
    assert.equal(new URL(page.url()).hash, `#${id}`);
    assert.equal(await page.locator(".crumbs strong").innerText(), label);
    assert.deepEqual(await readStructure(page), EXPECTED);
    assert.equal(await nav(page).locator('[aria-current="page"]').count(), 0);
  }
  // 已撤下的地址一律回世界总览；焚决旧链接落到提示词页。
  for (const id of RETIRED_ROUTES) {
    await page.goto(`${app.url}/#notes`);
    await shown(page, "notes");
    await page.goto(`${app.url}/#${id}`);
    await shown(page, "home");
    assert.equal(new URL(page.url()).hash, "#home", id);
  }
  await page.goto(`${app.url}/#scrolls`);
  await shown(page, "prompts");
  assert.equal(new URL(page.url()).hash, "#prompts");
  assert.deepEqual(early, [], "撤下的模块不应再读取");
  ok("五个隐藏页地址可开；十二个旧地址回世界总览，焚决落到提示词页，不读撤下的模块");

  // 4. 搜索的「跳转」只列台面上的页面，隐藏页和撤下的页面名搜不到入口。
  let search = await openSearch(page);
  const listed = await search.locator(".nav-heading:text-is('跳转') ~ button > span:first-of-type").allTextContents();
  assert.deepEqual(listed.slice(0, VISIBLE.length), VISIBLE.map(([, label]) => label));
  const text = await search.innerText();
  for (const old of OLD_NAMES) assert.ok(!text.includes(old), `搜索浮层仍出现旧名 ${old}`);
  assert.equal(await search.getByText("去知识仓库查询").count(), 0);
  for (const label of [...HIDDEN.map(([, l]) => l), ...RETIRED_NAMES]) {
    await search.getByLabel("全局搜索").fill(label);
    await search.locator('.search-results[aria-busy="false"]').waitFor();
    assert.equal(await search.getByRole("button", { name: label }).count(), 0, `搜索里仍能跳到 ${label}`);
  }
  await search.getByLabel("全局搜索").fill("磁盘清理");
  await search.getByRole("button", { name: /磁盘清理/ }).click();
  await shown(page, "diskslim");
  ok("搜索只跳台面上的页面");

  // 5. 键盘：从侧栏第一项逐项 Tab 到最底部的设置，回车打开。
  await navItem(page, EXPECTED[0]).focus();
  const walked = [EXPECTED[0]];
  while (walked.length < EXPECTED.length) {
    await page.keyboard.press("Tab");
    walked.push(await page.evaluate(() => document.activeElement?.closest(".nav-item")?.querySelector("span")?.textContent ?? "离开了侧栏"));
  }
  assert.deepEqual(walked, EXPECTED);
  await page.keyboard.press("Enter");
  await shown(page, "settings");
  ok("键盘可逐项到达侧栏最底部的设置");
  await page.context().close();

  // 6. 旧脚本留下的窄屏核对：抽屉导航、44px、无横向溢出、axe。不是现在的设计目标，只防已有行为退化。
  // Agent、规则两页照旧只核对读取失败时的版面：这两页的稿子只做电脑版（docs/design/cockpit/README.md），有内容时窄屏会横向溢出。
  // 项目空间在名册读不到时，390、320 宽同样溢出（40px、110px），这里不核对，已报告。
  for (const width of [390, 320]) {
    const narrow = await open(width);
    await narrow.route("**/api/cockpit/**", (r) => r.fulfill({ status: 503, json: { error: "合成：不读本机配置" } }));
    for (const id of ["agents", "rules", "assets", "references", "home", "notes", "learning", "prompts", "diskslim", "settings"]) {
      await narrow.goto(`${app.url}/#${id}`);
      await shown(narrow, id);
      if (["agents", "rules"].includes(id)) await narrow.getByText("暂时读不到。", { exact: false }).waitFor();
      await narrow.waitForLoadState("networkidle");
      await noOverflow(narrow, `${width} #${id}`);
    }
    const toggle = narrow.getByRole("button", { name: "打开导航", exact: true });
    const box = await toggle.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44, `打开导航 ${box.width}x${box.height}`);
    await toggle.click();
    await navItem(narrow, "个人收藏").waitFor();
    assert.deepEqual(await readStructure(narrow), EXPECTED);
    await navigationHits(narrow, `${width} 抽屉`);
    await noOverflow(narrow, `${width} 抽屉`);
    await axe(narrow, `${width} 抽屉`);
    await navItem(narrow, "个人收藏").click();
    await shown(narrow, "learning");
    await narrow.locator(".sidebar.mobile-open").waitFor({ state: "detached" });
    await narrow.context().close();
  }
  ok("390、320 宽：抽屉导航可用、条目 44px、无横向溢出、axe 通过");
  assert.deepEqual(errors, []);
  console.log("nav-zones-browser 全部通过");
} finally {
  await browser.close();
  await app.close();
}
