// 资产仓库与资产详情的版式（派单 155 C03、C08）：连续英文长标题完整显示；复制与编辑按钮同一行、互不压住；
// 逐元素无溢出、44px、axe、运行中切到减少动态效果后画面稳定。
// C01 知识三区与 C07 能力体检的页面已删除（2026-12-17 小工具合集、#74 新 Agent 页），对应断言随之去掉。
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { seed, makeAsset, current } from "../src/store.js";
import { geometry, axe, motion, settle } from "./ui-v14-checks.mjs";

const output = process.env.GUIJI_TEST_RESULTS || "test-results/ui-dispatch155";
await mkdir(output, { recursive: true });
const browser = await chromium.launch(), errors = [], failed = [];
const button = (root, name) => root.getByRole("button", { name, exact: true });
let app;
async function checked(label, fn) {
  try { await fn(); console.log("PASS", label); }
  catch (e) { failed.push({ label, message: e.message }); console.error("FAIL", label, e.message); }
}
async function open(width, route) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  const p = await context.newPage();
  p.setDefaultTimeout(20000);
  p.on("pageerror", (e) => errors.push(e.message));
  await context.route("**/*", (r) => {
    assert.equal(new URL(r.request().url()).origin, new URL(app.url).origin, "仅隔离 fixture 同源");
    return r.continue();
  });
  await p.goto(`${app.url}/#${route}`);
  await p.locator("main h1").first().waitFor();
  await settle(p);
  return p;
}
// 标题逐行都要落在标题框内：既不横向溢出，也不被裁掉一行。只量文字本身；荧光笔底色（.ac2-hl）左右各多出 3px 是装饰。
async function completeTitle(p, title) {
  const heading = p.locator(".asset-card h3").filter({ hasText: title }).first();
  assert.equal(await heading.innerText(), title, "主卡标题全文保留");
  const m = await heading.evaluate((e) => {
    const range = document.createRange();
    range.selectNodeContents(e.querySelector(".ac2-hl").firstChild);
    const r = e.getBoundingClientRect();
    return { box: { left: r.left, right: r.right, top: r.top, bottom: r.bottom }, clientWidth: e.clientWidth, scrollWidth: e.scrollWidth,
      clientHeight: e.clientHeight, scrollHeight: e.scrollHeight, lines: [...range.getClientRects()].map((x) => ({ left: x.left, right: x.right, top: x.top, bottom: x.bottom })) };
  });
  assert.ok(m.scrollWidth <= m.clientWidth + 3, `连续英文标题横向溢出 ${m.scrollWidth}>${m.clientWidth}`);
  assert.ok(m.scrollHeight <= m.clientHeight + 1, `标题纵向裁切 ${m.scrollHeight}>${m.clientHeight}`);
  assert.ok(m.lines.length > 1, "长标题应折行");
  for (const line of m.lines)
    assert.ok(line.left >= m.box.left - 0.5 && line.right <= m.box.right + 0.5 && line.top >= m.box.top - 0.5 && line.bottom <= m.box.bottom + 0.5, "每行全文在标题框内");
}
// 卡片区逐元素不越界、不横向裁切。卡片上的置顶、删除小图标与次数数字按 #93 定稿的小尺寸，不套 44px 与纵向裁切检查。
async function insideViewport(p, label) {
  assert.deepEqual(await p.evaluate(() => {
    const bad = document.documentElement.scrollWidth > innerWidth ? ["整页横向越界"] : [];
    for (const e of document.querySelectorAll(".page-assets *")) {
      if (e.closest("svg,.sr-only,.ac2-hl") || !e.checkVisibility({ checkOpacity: true })) continue;
      const r = e.getBoundingClientRect(), s = getComputedStyle(e), name = `${e.tagName}.${[...e.classList].join(".")}`;
      if (!r.width || !r.height) continue;
      if (!e.parentElement.closest(".filter-tabs-row") && (r.left < -0.5 || r.right > innerWidth + 0.5)) bad.push(`${name} 边界 ${r.left}..${r.right}`);
      if (["hidden", "clip"].includes(s.overflowX) && e.scrollWidth > e.clientWidth + 1) bad.push(`${name} 横向裁切`);
    }
    return bad;
  }), [], label);
}
try {
  app = await fixture({ discovery: { readAgentContents: async () => assert.fail("本专项不读真实 Agent"), skillSourceReader: async () => assert.fail("本专项不读来源") } });
  // 标题直接拼接 4 个 EnglishWithoutSpaces，不能加自然空格规避。
  const long = makeAsset({ type: "Prompt", title: "合成个人版" + "EnglishWithoutSpaces".repeat(4), content: "合成正文" });
  const longer = makeAsset({ type: "Prompt", title: "合成长标题EnglishWithoutSpaces".repeat(4), content: "合成正文" });
  const prompt = makeAsset({ type: "Prompt", title: "合成提示词", content: "合成正文" });
  const design = makeAsset({ type: "Design", title: "合成设计", content: "16 色像素风封面", design: { kind: "prompt" } });
  const workflow = makeAsset({ type: "Workflow", title: "合成部署流程", content: "先核对再交付", references: [{ assetId: prompt.id, versionId: current(prompt).id }] });
  await app.repository.write({ ...seed(), assets: [long, longer, prompt, design, workflow] }, { initialize: true });
  const baseline = (await app.repository.read()).assets;
  for (const width of [320, 390, 1440]) {
    const p = await open(width, "assets");
    await p.locator(".asset-card").first().waitFor();
    await checked(`C03 ${width} 连续英文长标题`, async () => {
      for (const asset of [long, longer]) await completeTitle(p, current(asset).title);
      await insideViewport(p, `assets${width}`);
      for (const part of [".asset-toolbar", ".asset-heading-actions"]) await geometry(p, part, `assets${width} ${part}`);
      await axe(p, `assets${width}`);
    });
    await p.screenshot({ path: join(output, `assets-${width}.png`) });
    // 工作流不在资产仓库网格里（#93），从首页「资产仓库」列表打开；旧 Skill 已没有复制安装口令的入口（#111）。
    for (const [asset, copyName] of [[prompt, "复制全文"], [design, "复制全文"], [workflow, "复制流程说明"]]) {
      if (asset === workflow) {
        await p.goto(`${app.url}/#home`);
        await button(p, "打开资产：" + current(asset).title).click();
      } else {
        await p.getByRole("group", { name: "资产类型" }).getByRole("button", { name: new RegExp(`^${asset.type}`) }).click();
        await button(p, "查看 " + current(asset).title).click();
      }
      const d = p.getByRole("dialog", { name: "资产详情", exact: true });
      await button(d, copyName).waitFor();
      await settle(p);
      await checked(`C08 ${asset.type} ${width} 复制与编辑同行`, async () => {
        const copy = await button(d, copyName).boundingBox(), edit = await button(d, "编辑资产").boundingBox();
        assert.ok(copy && edit);
        assert.ok(Math.abs(copy.y + copy.height / 2 - edit.y - edit.height / 2) <= 1, "编辑笔与复制入口在同一行");
        assert.ok(copy.x + copy.width <= edit.x, "编辑笔不压复制按钮");
        assert.ok(edit.width >= 44 && edit.height >= 44, "编辑笔 44px");
        await geometry(p, "[role=dialog]", `${asset.type} 详情 ${width}`);
        await axe(p, `${asset.type} 详情 ${width}`);
        if (width === 1440) await motion(p, "[role=dialog]");
      });
      await p.screenshot({ path: join(output, `detail-${asset.type}-${width}.png`) });
      await p.emulateMedia({ reducedMotion: "reduce" });
      await p.keyboard.press("Escape");
      await d.waitFor({ state: "detached" });
    }
    await p.context().close();
  }
  assert.deepEqual((await app.repository.read()).assets, baseline, "只看版式，不改资产");
  assert.deepEqual(app.calls, { projects: 0, agents: 0 }, "没有真实发现扫描");
  assert.deepEqual(errors, []);
  assert.deepEqual(failed, [], "所有断言必须通过");
} finally {
  await browser.close();
  await app?.close();
}
