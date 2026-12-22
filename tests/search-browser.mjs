// 搜索：⌘K 只搜随手记、收藏和提示词（DECIDED 2026-12-17），「提示词」页的页内搜索与分类芯片组合，
// 无结果提示与范围说明分开，搜索全程只读，以及 400 份提示词时输入到结果不超过 500 ms。
// 文件内容、文件路径、标签等命中位置的算法由 search.test.mjs 逐项核对。
import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { seed, makeAsset } from "../src/store.js";

function workspace() {
  const s = seed();
  const prompt = { category: "retro", ...makeAsset({
    type: "Prompt",
    title: "周报整理",
    description: "把零散记录整理成周报",
    content: "开头先列出三件最重要的事。然后写下风险与求助事项，最后附上下周计划。",
    tags: ["写作", "月结"],
  }) };
  // 标题和摘录里都带一段不能断词的长文件名。
  const longPath = { category: "dev", ...makeAsset({
    type: "Prompt",
    title: "格式检查 scripts/generate_monthly_summary_for_workbench.py",
    content: "filemarker 见 scripts/generate_monthly_summary_for_workbench.py",
  }) };
  const skill = makeAsset({
    type: "Skill",
    title: "周报技能",
    content: "",
    files: [{ path: "SKILL.md", text: true, data: "# 周报技能\nlint-marker" }],
  });
  const design = makeAsset({ type: "Design", title: "周报版式", content: "周报配色", design: { kind: "prompt" } });
  const archived = {
    ...makeAsset({ type: "Prompt", title: "旧周报模板", content: "周报 已停用" }),
    archived: true,
  };
  s.assets = [prompt, longPath, skill, design, archived];
  s.notes = [
    { id: "n1", text: "明天把周报流程改成两段式", at: "2026-09-29T00:00:00.000Z" },
  ];
  s.references = [
    { id: "r1", title: "写作手册", url: "https://example.com/guide", note: "关于周报结构的建议" },
  ];
  s.connections = { roots: [], projects: [], agents: [], github: { status: "", login: "", message: "", at: "" }, errors: [], truncated: false };
  s.connections.projects = [
    { id: "p1", name: "季度复盘", description: "汇总周报", kind: "Git", localPaths: ["/fixture/projects/review"], repoKey: "review", active: false },
  ];
  return s;
}

const browser = await chromium.launch();
const errors = [];
// fixture.close() 会关闭服务并删除临时主库；finally 中统一释放。
const opened = [];
async function session(state, viewport = { width: 1440, height: 1000 }) {
  const app = await fixture();
  opened.push(app);
  const connections = state.connections;
  delete state.connections;
  await app.repository.write(state, { initialize: true });
  if (connections) await app.repository.updateConnections(() => connections);
  const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
  opened.push(context);
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(app.url + "/#prompts");
  await page.locator(".asset-card").first().waitFor({ timeout: 60000 });
  return { app, page };
}
const palette = (page) => page.getByRole("dialog", { name: "搜索工作台" });
async function search(page, text) {
  if (!(await palette(page).count())) await page.keyboard.press("Meta+k");
  await page.getByLabel("全局搜索").fill(text);
  await page.locator('.search-results[aria-busy="false"]').waitFor();
}

try {
  const { app, page } = await session(workspace());
  const before = (await app.repository.read()).revision;

  // 提示词的正文、标签、多词命中与跳转。
  await search(page, "求助");
  const hit = palette(page).getByRole("button", { name: /周报整理/ });
  assert.match(await hit.innerText(), /正文/);
  assert.match(await hit.innerText(), /风险与求助事项/);
  await search(page, "月结");
  assert.match(
    await palette(page).getByRole("button", { name: /周报整理/ }).innerText(),
    /标签/,
  );
  await search(page, "风险 计划");
  await palette(page).getByRole("button", { name: /周报整理/ }).click();
  const detail = page.getByRole("dialog", { name: "资产详情" });
  await detail.getByRole("heading", { name: "周报整理" }).waitFor();
  assert.equal(new URL(page.url()).hash, "#prompts");
  await page.keyboard.press("Escape");
  await detail.waitFor({ state: "detached" });
  console.log("PASS ⌘K 正文、标签、多词命中并打开详情");

  // 只出现提示词与随手记两组；Skill、Design、参考、项目同样含「周报」但不出现，归档的提示词也不出现。
  await search(page, "周报");
  assert.deepEqual(
    await palette(page).locator(".nav-heading").allInnerTexts(),
    ["提示词 · 1", "随手记 · 1"],
  );
  for (const name of [/周报技能/, /周报版式/, /写作手册/, /季度复盘/, /旧周报模板/])
    assert.equal(await palette(page).getByRole("button", { name }).count(), 0, `${name} 不应出现`);
  await search(page, "LINT-marker");
  await palette(page).locator(".search-empty").waitFor();
  await search(page, "周报");
  const scope = palette(page).getByRole("note", { name: "搜索范围" });
  assert.equal(await palette(page).locator(".search-empty").count(), 0);
  assert.equal(await palette(page).getByText(/已归档/).count(), 0);
  assert.equal(await scope.getByRole("button").count(), 0);
  await palette(page).getByRole("button", { name: /明天把周报流程/ }).click();
  await page.waitForFunction(() => location.hash === "#notes");
  await page.locator('[data-note-id="n1"]').waitFor();
  await page.goto(app.url + "/#prompts");
  await page.locator(".asset-card").first().waitFor();
  console.log("PASS 只出提示词与随手记两组并可跳转；隐藏页面的内容和归档资产不出现");

  // 没有结果与范围说明分开。
  await search(page, "完全不存在的词");
  const empty = palette(page).locator(".search-empty");
  assert.equal(await empty.innerText(), "没有匹配“完全不存在的词”的记录。");
  assert.equal(await scope.locator(".search-empty").count(), 0);
  assert.match(await scope.innerText(), /搜索随手记、收藏和提示词的当前内容/);
  assert.match(await scope.innerText(), /不查历史版本、回收内容、私人会话或知识库正文/);
  await page.keyboard.press("Escape");
  console.log("PASS 无结果提示与搜索范围说明分开");

  // 页内搜索：正文命中、与分类芯片组合、清除筛选。搜索使用延迟值，按最终数量等待而不是立即计数。
  const cards = (n) =>
    page.waitForFunction(
      (n) => document.querySelectorAll(".asset-card").length === n,
      n,
    );
  const inline = page.getByLabel("在资产中搜索");
  const chips = page.getByRole("group", { name: "按分类筛选" });
  await cards(2);
  await inline.fill("求助");
  await cards(1);
  await page.getByRole("button", { name: "查看 周报整理", exact: true }).waitFor();
  await inline.fill("周报");
  await cards(1); // 归档的「旧周报模板」不计
  await inline.fill("");
  await cards(2);
  await chips.getByRole("button", { name: /^开发工程/ }).click();
  await cards(1);
  await page.getByRole("button", { name: /^查看 格式检查/ }).waitFor();
  // 芯片与关键词都不满足：说明原因、给出退出入口，不引导新建。
  await inline.fill("求助");
  const emptyState = page.locator(".empty");
  await emptyState.getByRole("heading", { name: "没有匹配的资产" }).waitFor();
  assert.match(await emptyState.innerText(), /没有资产同时匹配“求助”和当前筛选条件/);
  assert.equal(await page.getByRole("button", { name: "新建", exact: true }).count(), 1);
  await emptyState.getByRole("button", { name: "清除筛选" }).click();
  assert.equal(await inline.inputValue(), "");
  await cards(2);
  // 只有关键词不满足时同样说明；清除后回到全部。
  await inline.fill("不存在的内容");
  await emptyState.getByRole("heading", { name: "没有匹配的资产" }).waitFor();
  await emptyState.getByRole("button", { name: "清除筛选" }).click();
  await cards(2);
  assert.equal((await app.repository.read()).revision, before);
  console.log("PASS 页内搜索、分类组合、清除筛选；搜索与筛选全程不写主库");

  // 三种宽度：不溢出、44px、axe。
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await search(page, "周报");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    assert.ok(overflow <= 0, `${width} 页面溢出 ${overflow}`);
    // 长文件名：结果区内部不横向溢出，标题与摘录列保留至少 60% 行宽。
    await search(page, "格式检查 filemarker");
    const layout = await palette(page).evaluate((dialog) => {
      const results = dialog.querySelector(".search-results");
      const row = results.querySelector("button");
      return {
        inner: results.scrollWidth - results.clientWidth,
        hit: row.querySelector(".search-hit").getBoundingClientRect().width,
        row: row.getBoundingClientRect().width,
      };
    });
    assert.ok(layout.inner <= 0, `${width} 结果区溢出 ${layout.inner}`);
    assert.ok(layout.hit >= layout.row * 0.6, `${width} 标题列 ${layout.hit}/${layout.row}`);
    assert.match(
      await palette(page).getByRole("button", { name: /格式检查/ }).innerText(),
      /generate_monthly_summary_for_workbench\.py/,
    );
    await search(page, "周报");
    const rows = await palette(page).locator(".search-results button").all();
    assert.equal(rows.length, 2);
    for (const b of rows)
      assert.ok((await b.boundingBox()).height >= 44, `${width} 结果行小于 44px`);
    // 与 accessibility.mjs 相同，只检查 WCAG 2.x A/AA。
    const wcag = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
    const axe = await new AxeBuilder({ page }).withTags(wcag).analyze();
    assert.deepEqual(axe.violations.map((v) => v.id), [], `${width} 搜索浮层 axe`);
    await page.keyboard.press("Escape");
    await palette(page).waitFor({ state: "detached" });
    await inline.focus();
    const axeLib = await new AxeBuilder({ page }).withTags(wcag).analyze();
    assert.deepEqual(axeLib.violations.map((v) => v.id), [], `${width} 提示词页 axe`);
  }
  console.log("PASS 1440/390/320 无溢出、结果行 44px、axe 无违规");

  {
    // 大数据量：400 份提示词，每份正文 3.8 万字符（合计约 1520 万字符、UTF-8 约 22 MB）。
    const s = seed();
    const filler = "流程说明与检查点 lorem ipsum dolor sit amet ".repeat(1000);
    s.assets = Array.from({ length: 400 }, (_, i) =>
      makeAsset({
        type: "Prompt",
        title: `容量资产 ${i}`,
        content: filler + (i === 377 ? " 唯一标记-zeta " : "") + filler.slice(0, 2000),
        tags: [`组${i % 25}`],
      }),
    );
    const { page } = await session(s);
    // 在页面里计时：从写入搜索词到目标出现在画面上，不把测试进程自己的往返算进去。
    const measure = (label, text, done) =>
      page.getByLabel(label).evaluate(async (input, { text, done }) => {
        const ready = new Function(`return (${done})()`);
        const start = performance.now();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        while (!ready()) {
          if (performance.now() - start > 15000) return Infinity;
          await new Promise(requestAnimationFrame);
        }
        return Math.round(performance.now() - start);
      }, { text, done: String(done) });
    // 机器忙时单次会被别的进程拖慢，每轮重新加载页面（没有缓存），最多三轮，各项取最快一次。
    const best = {};
    const slow = () => Object.keys(best).length === 0 || Object.values(best).some((ms) => ms > 500);
    for (let round = 0; round < 3 && slow(); round++) {
      if (round) {
        await page.reload();
        await page.locator(".asset-card").first().waitFor({ timeout: 60000 }); // 22 MB 主库，机器忙时加载慢
      }
      await page.keyboard.press("Meta+k");
      await page.locator('.search-results[aria-busy="false"]').waitFor();
      const timings = {
        首次搜索: await measure("全局搜索", "唯一标记-zeta", () =>
          [...document.querySelectorAll(".search-results button .search-hit")].some((el) => el.textContent.includes("容量资产 377"))
          && [...document.querySelectorAll(".search-results .nav-heading")].some((el) => el.textContent.trim() === "提示词 · 1")),
        // 加一个标题里的词，命中位置随之变成「标题、正文」。
        再次搜索: await measure("全局搜索", "唯一标记-zeta 容量资产", () =>
          document.querySelector(".search-results .hit-where")?.textContent === "命中：标题、正文"),
      };
      await page.keyboard.press("Escape");
      await palette(page).waitFor({ state: "detached" });
      timings.页内搜索 = await measure("在资产中搜索", "唯一标记-zeta", () => document.querySelectorAll(".asset-card").length === 1);
      console.log(`第 ${round + 1} 轮耗时`, JSON.stringify(timings));
      for (const [label, ms] of Object.entries(timings)) best[label] = Math.min(best[label] ?? Infinity, ms);
    }
    for (const [label, ms] of Object.entries(best))
      assert.ok(ms <= 500, `${label} ${ms}ms > 500ms`);
    console.log("PASS 400 份提示词约 1520 万字符正文，输入到结果 ≤ 500 ms");
  }
  assert.deepEqual(errors, []);
} finally {
  for (const item of opened.reverse()) await item.close();
  await browser.close();
}
