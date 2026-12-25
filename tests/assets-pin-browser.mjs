// 置顶、卡片计次、「最常用」排序、顶栏 ⌘K 搜索、新建对话框类型一行、规则的像素图标。
// 主路径在台面上的「提示词」页（DECIDED 2026-12-17）；资产仓库直接输入地址打开，核对置顶在 Design 页签同样有效。
import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { seed, current, makeAsset } from "../src/store.js";
const app = await fixture();
const state = seed();
const DAY = 864e5;
const make = (type, title, daysAgo, extra = {}) => {
  const a = makeAsset({ type, title, content: "合成正文", ...extra });
  a.createdAt = a.versions[0].at = new Date(Date.now() - daysAgo * DAY).toISOString();
  return a;
};
// 四份提示词，待置顶的那份更新最早、名称也排不到最前；另有两份设计、一份规则。
state.assets = [
  make("Prompt", "把经验留在知识里", 30),
  make("Prompt", "代码评审清单", 3),
  { ...make("Prompt", "把模糊想法变成清晰问题", 2), favorite: true },
  make("Prompt", "把会议记录整理成纪要", 1),
  make("Design", "合成设计甲", 9, { design: { kind: "prompt" } }),
  make("Design", "合成设计乙", 1, { design: { kind: "prompt" } }),
  make("Rule", "合成协同规则", 1, { content: "## 入口\n先读 CURRENT.md。" }),
];
const initial = await app.repository.write(state, { initialize: true });
const browser = await chromium.launch();
const errors = [];
const passed = [];
const ok = (s) => {
  passed.push(s);
  console.log("PASS", s);
};
const byTitle = (title) =>
  initial.assets.find((a) => current(a).title === title);
const oldest = byTitle("把经验留在知识里");
const prompt = byTitle("代码评审清单");
const design = byTitle("合成设计甲");
const rule = byTitle("合成协同规则");
const favored = initial.assets.filter((a) => a.favorite);
assert.equal(favored.length, 1);

async function open(width, height = 1000) {
  const context = await browser.newContext({
    viewport: { width, height },
    reducedMotion: "reduce",
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on("pageerror", (e) => errors.push(`${width} ${e.message}`));
  await page.goto(app.url + "/#prompts");
  await page.locator(".asset-card").first().waitFor();
  return page;
}
const button = (page, name) => page.getByRole("button", { name, exact: true });
const firstTitle = (page) => page.locator(".asset-card h3").first().innerText();
const titles = (page) => page.locator(".asset-card h3").allInnerTexts();
const size = async (locator) => {
  const box = await locator.boundingBox();
  assert.ok(box, "控件不可见");
  return box;
};
async function assertMinSize(locator, name, minimum = 44) {
  const { width, height } = await size(locator);
  assert.ok(width >= minimum && height >= minimum, `${name} 点击区域 ${width}x${height}，应至少 ${minimum}px`);
}
const cardOf = (page, a) =>
  page.locator(".asset-card", { has: button(page, `查看 ${current(a).title}`) });
// 卡片次数形如「1次」；数字会滚动，等到终值再读。
const waitUses = (page, a, n) =>
  cardOf(page, a).locator(".ac2-uses").filter({ hasText: new RegExp(`^${n}\\s*次$`) }).waitFor();
async function axe(page, label) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  assert.deepEqual(
    result.violations.map((v) => `${label}: ${v.id} ${v.nodes.map((n) => n.target).join(" ")}`),
    [],
  );
}

try {
  const page = await open(1440);
  // 收藏入口已去掉；历史数据里 favorite=true 的资产不会被当成置顶。
  assert.equal(await page.getByRole("button", { name: "只看收藏" }).count(), 0);
  assert.equal(await page.getByText("从未使用", { exact: true }).count(), 0);
  for (const a of favored)
    assert.equal(
      await button(page, `置顶 ${current(a).title}`).getAttribute("aria-pressed"),
      "false",
    );
  assert.match(await page.locator(".collection-meta").innerText(), /当前结果 · 4/);
  assert.doesNotMatch(await page.locator(".collection-meta").innerText(), /置顶/);
  ok("去掉收藏；favorite=true 不等于置顶");

  // 排序菜单顺序；没有置顶时各排序都不会把最早那份排到第一。
  const sorts = ["recent", "most", "used", "name"];
  assert.deepEqual(
    await page.getByLabel("排序方式").locator("option").allInnerTexts(),
    ["最近更新", "最常用", "最近使用", "名称排序"],
  );
  for (const sort of sorts) {
    await page.getByLabel("排序方式").selectOption(sort);
    assert.notEqual(await firstTitle(page), current(oldest).title, `未置顶 · ${sort}`);
  }
  ok("排序菜单：最近更新、最常用、最近使用、名称排序");

  // 置顶一份：在全部、所在分类、所有排序下都排第一，刷新后保持。
  const pin = button(page, `置顶 ${current(oldest).title}`);
  await assertMinSize(pin, "置顶按钮", 30); // 原来要求 32；9acb852（#93）起是 30×30，12-25 常浩同意按现状登记，已知未达标（DECIDED.md）。这里只防继续变小，32 的要求留在 small-controls-browser.mjs。
  await pin.click();
  const unpin = button(page, `取消置顶 ${current(oldest).title}`);
  await unpin.waitFor();
  assert.equal(await unpin.getAttribute("aria-pressed"), "true");
  const pinnedOf = async (a) =>
    (await app.repository.read()).assets.find((x) => x.id === a.id).pinned;
  assert.equal(await pinnedOf(oldest), true, "界面显示已置顶时主库已写入");
  assert.match(await page.locator(".collection-meta").innerText(), /当前结果 · 4 · 置顶 1/);
  for (const sort of sorts) {
    await page.getByLabel("排序方式").selectOption(sort);
    assert.equal(await firstTitle(page), current(oldest).title, `全部 · ${sort}`);
  }
  // 同一分类（复盘与知识）里另有一份更新更晚的，置顶项仍排第一。
  const chips = page.getByRole("group", { name: "按分类筛选" });
  await page.getByLabel(`${current(prompt).title} 的分类`).selectOption({ label: "复盘与知识" });
  await chips.getByRole("button", { name: /^复盘与知识\s*2$/ }).click();
  assert.equal(await page.locator(".asset-card").count(), 2);
  for (const sort of sorts) {
    await page.getByLabel("排序方式").selectOption(sort);
    assert.equal(await firstTitle(page), current(oldest).title, `分类 · ${sort}`);
  }
  await page.reload();
  await page.locator(".asset-card").first().waitFor();
  assert.equal(await page.locator(".asset-card").count(), 4);
  assert.equal(await firstTitle(page), current(oldest).title);
  assert.equal(
    await button(page, `取消置顶 ${current(oldest).title}`).getAttribute("aria-pressed"),
    "true",
  );
  ok("置顶后在全部与分类、所有排序下都排第一，刷新后保持");

  // 卡片计次：在详情复制一次后 +1，读屏文字同步。
  await waitUses(page, prompt, 0);
  await button(page, `查看 ${current(prompt).title}`).click();
  await button(page, "复制全文").click();
  await page.getByText("使用记录已保存", { exact: true }).waitFor();
  await page.waitForFunction(
    () => !document.querySelector(".asset-usage button:disabled"),
  );
  await button(page, "关闭").click();
  await page.getByRole("dialog", { name: "资产详情" }).waitFor({ state: "hidden" });
  await waitUses(page, prompt, 1);
  assert.equal(await cardOf(page, prompt).getByText("使用 1 次", { exact: true }).count(), 1);
  ok("复制一次后卡片数字 +1");

  // 置顶项之间按使用次数降序：再置顶已用过一次的，它排到先置顶的前面。
  await button(page, `置顶 ${current(prompt).title}`).click();
  await button(page, `取消置顶 ${current(prompt).title}`).waitFor();
  assert.deepEqual((await titles(page)).slice(0, 2), [
    current(prompt).title,
    current(oldest).title,
  ]);
  assert.match(await page.locator(".collection-meta").innerText(), /置顶 2/);
  ok("置顶项之间按使用次数降序");

  // 最常用：取消全部置顶后，按次数降序（它不是最近更新的，也不是名称第一）。
  await button(page, `取消置顶 ${current(prompt).title}`).click();
  await button(page, `置顶 ${current(prompt).title}`).waitFor();
  await button(page, `取消置顶 ${current(oldest).title}`).click();
  await button(page, `置顶 ${current(oldest).title}`).waitFor();
  assert.notEqual(await firstTitle(page), current(prompt).title);
  await page.getByLabel("排序方式").selectOption("most");
  assert.equal(await firstTitle(page), current(prompt).title);
  ok("最常用排序");

  // 资产仓库的 Design 页签：不分类，置顶同样生效，且只影响本页签。
  await page.goto(app.url + "/#assets");
  const tabs = page.getByRole("group", { name: "资产类型" });
  await tabs.getByRole("button", { name: /^Design\s*2$/ }).click();
  await button(page, `置顶 ${current(design).title}`).waitFor();
  assert.equal(await firstTitle(page), "合成设计乙");
  await button(page, `置顶 ${current(design).title}`).click();
  await button(page, `取消置顶 ${current(design).title}`).waitFor();
  assert.deepEqual(await titles(page), [current(design).title, "合成设计乙"]);
  await tabs.getByRole("button", { name: /^Prompt\s*4$/ }).click();
  assert.doesNotMatch(await page.locator(".collection-meta").innerText(), /置顶/);
  ok("Design 页签置顶生效，不带到 Prompt 页签");

  // 规则不在网格里，从首页列表打开详情：封面与类型角标都是像素图。
  assert.equal(await button(page, `查看 ${current(rule).title}`).count(), 0);
  await page.goto(app.url + "/#home");
  await button(page, `打开资产：${current(rule).title}`).click();
  const ruleDetail = page.getByRole("dialog", { name: "资产详情", exact: true });
  await ruleDetail.waitFor();
  assert.equal(await ruleDetail.locator(".cover svg.pixel.cover-glyph").count(), 1);
  assert.equal(await ruleDetail.locator(".detail-type svg.pixel").count(), 1);
  await page.keyboard.press("Escape");
  await ruleDetail.waitFor({ state: "detached" });
  await page.goto(app.url + "/#prompts");
  await page.locator(".asset-card").first().waitFor();
  ok("规则详情封面与类型角标均为像素图标");

  // 顶栏搜索：展开为可读搜索入口，至少 44px，紧挨着「快速记录」。
  const search = page.locator(".topbar").getByRole("button", { name: "搜索", exact: true });
  await assertMinSize(search, "顶栏搜索按钮");
  assert.match(await search.innerText(), /搜索工作台/);
  assert.match(await search.innerText(), /⌘K/);
  assert.equal(
    await search.evaluate((el) => el.nextElementSibling?.getAttribute("aria-label")),
    "快速记录",
  );
  await search.click();
  await page.getByRole("dialog", { name: "搜索工作台" }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "搜索工作台" }).waitFor({ state: "hidden" });
  await page.keyboard.press("Meta+k");
  await page.getByRole("dialog", { name: "搜索工作台" }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "搜索工作台" }).waitFor({ state: "hidden" });
  ok("顶栏搜索：完整提示 + ⌘K，至少 44px，点击与 ⌘K 都能打开浮层");

  // 带置顶卡片时的无障碍扫描。
  await button(page, `置顶 ${current(oldest).title}`).click();
  await button(page, `取消置顶 ${current(oldest).title}`).waitFor();
  await axe(page, "prompts");

  // 新建资产：只给 Prompt / 设计两类（#93），同一行。
  await button(page, "新建").click();
  const types = page.getByRole("radiogroup", { name: "资产类型" }).getByRole("radio");
  assert.deepEqual(await types.allInnerTexts(), ["Prompt", "设计"]);
  const tops = [];
  for (let i = 0; i < 2; i++) tops.push(Math.round((await size(types.nth(i))).y));
  assert.equal(new Set(tops).size, 1, `类型按钮不在同一行：${tops.join(",")}`);
  await axe(page, "create-dialog");
  await page.keyboard.press("Escape");
  ok("新建只给两类且同一行；axe 无违规");

  // 390 宽：无横向溢出，搜索仍至少 44px、置顶 30px。
  const narrow = await open(390, 844);
  assert.equal(
    await narrow.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    0,
  );
  await assertMinSize(
    narrow.locator(".topbar").getByRole("button", { name: "搜索", exact: true }),
    "窄屏搜索按钮",
  );
  await assertMinSize(button(narrow, `取消置顶 ${current(oldest).title}`), "窄屏置顶按钮", 30);
  await button(narrow, "新建").click();
  assert.equal(
    await narrow.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    0,
  );
  await axe(narrow, "narrow");
  ok("390 宽无横向溢出");

  assert.deepEqual(errors, []);
  console.log(`assets-pin-browser: ${passed.length} passed`);
} finally {
  await browser.close();
  await app.close();
}
