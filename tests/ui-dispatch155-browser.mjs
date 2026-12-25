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
// 资产页登记的小尺寸控件，数值取自 src/assets-v2.css（都由提交 9acb852 引入，只做电脑版），12-25 常浩同意按现状登记，已知未达标（DECIDED.md）：这里只防继续变小，44px 的要求留在 small-controls-browser.mjs。其余控件仍要 44px。
const SMALL = [
  [".ac2-chip", 44, 36], // 分类筛选：第 12 行 min-height 36px
  [".ac2-acts .pin-button", 30, 30], // 卡片置顶：第 128–133 行 30×30px
  [".ac2-acts .asset-delete", 30, 30], // 卡片删除：第 128–133 行 30×30px
  [".ac2-cat select", 44, 22], // 卡片分类标签：第 153–176 行，透明下拉铺满标签，标签由 3px 上下内边距加一行小字撑高
  [".asset-copy-labeled", 44, 36], // 卡片「复制全文」：第 228 行 min-height 36px
];
// 标题逐行都要落在标题框内：既不横向溢出，也不被裁掉一行。
// 荧光笔底色 .ac2-hl 左右各多铺 3px（src/assets-v2.css 第 189–190 行：内边距 3px、外边距 -3px），会算进 scrollWidth；
// 量的时候把这两项一起去掉，文字位置不变（下面核对行数和高度没变），量到的就只是文字本身。
async function completeTitle(p, title) {
  const heading = p.locator(".asset-card h3").filter({ hasText: title }).first();
  assert.equal(await heading.innerText(), title, "主卡标题全文保留");
  const m = await heading.evaluate((e) => {
    const mark = e.querySelector(".ac2-hl"), range = document.createRange();
    range.selectNodeContents(mark.firstChild);
    const lines = () => range.getClientRects().length, before = [lines(), e.scrollHeight];
    Object.assign(mark.style, { padding: "0", margin: "0" });
    const same = before[0] === lines() && before[1] === e.scrollHeight, r = e.getBoundingClientRect();
    const result = { same, box: { left: r.left, right: r.right, top: r.top, bottom: r.bottom }, clientWidth: e.clientWidth, scrollWidth: e.scrollWidth,
      clientHeight: e.clientHeight, scrollHeight: e.scrollHeight, lines: [...range.getClientRects()].map((x) => ({ left: x.left, right: x.right, top: x.top, bottom: x.bottom })) };
    mark.removeAttribute("style");
    return result;
  });
  assert.equal(m.same, true, "去掉荧光笔底色后折行不变");
  assert.ok(m.scrollWidth <= m.clientWidth + 1, `连续英文标题横向溢出 ${m.scrollWidth}>${m.clientWidth}`);
  assert.ok(m.scrollHeight <= m.clientHeight + 1, `标题纵向裁切 ${m.scrollHeight}>${m.clientHeight}`);
  assert.ok(m.lines.length > 1, "长标题应折行");
  for (const line of m.lines)
    assert.ok(line.left >= m.box.left - 0.5 && line.right <= m.box.right + 0.5 && line.top >= m.box.top - 0.5 && line.bottom <= m.box.bottom + 0.5, "每行全文在标题框内");
}
// 整个资产页：逐元素不越界、不裁切，控件 44px（登记的小控件按登记尺寸）。
// 唯一例外是滚轮计数的数字格 .odo-digit：src/interaction.css 第 171–177 行裁切溢出，字号 28px、行高也是 28px（src/assets-v2.css 第 101 行），
// 字体自带的行框 30px 比格子高 2px，会被算成纵向裁切。先单独核对只差这 2px、数字笔画高度放得下，再让它不参加整页检查。
async function wholePage(p, label) {
  const digits = await p.locator(".page-assets .odo-digit").evaluateAll((els) => els.map((e) => {
    const pen = document.createElement("canvas").getContext("2d"), s = getComputedStyle(e);
    pen.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const ink = pen.measureText(e.textContent);
    return { over: e.scrollHeight - e.clientHeight, ink: ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent, height: e.clientHeight, wide: e.scrollWidth - e.clientWidth };
  }));
  assert.ok(digits.length > 0, `${label} 有使用次数`);
  for (const d of digits) assert.ok(d.over <= 2 && d.wide <= 1 && d.ink > 0 && d.ink <= d.height - 4, `${label} 次数数字被裁 ${JSON.stringify(d)}`);
  const skip = await p.addStyleTag({ content: ".page-assets .odo-digit{opacity:0!important}" });
  try { await geometry(p, ".page-assets", label, SMALL); }
  finally { await skip.evaluate((e) => e.remove()); }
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
      await wholePage(p, `assets${width}`);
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
        if (width !== 320) await motion(p, "[role=dialog]"); // 390 是原来就查的宽度，1440 是电脑版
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
