// 项目空间两层（#134）浏览器回归：按真实名册的规模和结构（17 项：产品 10 其中冻结 4、支撑 5 其中冻结 2、附属件 2 其中冻结 1）合成，
// 查两层数量与顺序、冻结样式、附属件选中与档案屏、跨层方向键、Tab 能进每个按钮、分组与区域语义、支撑主板插针条与 GET Index 角标点击区（#139）、1440 / 390 无横向溢出、axe、控制台。
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { spaceFixture } from "./projects-space-fixture.mjs";

const PW = process.env.PLAYWRIGHT_MODULE || "/Users/nat/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright";
const { chromium } = createRequire(import.meta.url)(PW);
// 读截图像素用（和 playwright 同一套依赖；PR 139 审查 P3-04：插针条要查真画出来的像素，不只查计算样式）
const { PNG } = createRequire(import.meta.url)(join(PW, "../pngjs"));
const app = await spaceFixture({ staticRoot: process.env.WORKBENCH_TEST_STATIC_ROOT || join(import.meta.dirname, "../dist"), roster: { projects: [] } });
const P = app.paths;
const R = (id, name, type, path, category, extra = {}) => ({ id, name, type, path, category, ...extra });
await writeFile(app.rosterPath, JSON.stringify({ projects: [
  R("work-desk", "NiumaHome 牛马之家", "product", P.collab, "活跃", { github: "tester/collab" }),
  R("personal-ai-workbench", "DigiWorld 数码世界", "product", P.bare, "活跃"),
  R("trainee-hub", "TraineeHub 管培生工作台", "product", P.docs, "活跃"),
  R("agent-kit", "Agent Kit 协作底座", "infrastructure", P.bare, "活跃"),
  R("my-skills", "My Skills 自建技能库", "capability", P.docs, "活跃"),
  R("github-center", "GitHub Tidings 快速中心", "product", P.bare, "冻结"),
  R("digital-twin", "DigitalTwin 数字分身", "product", P.collab, "活跃", { github: "tester/collab" }),
  R("hermes-agent", "Hermes Agent 本体补丁", "infrastructure", P.leaky, "活跃", { parent: "digital-twin" }),
  R("carvomoto", "CarvoMOTO 汽配出海", "product", P.docs, "活跃"),
  R("postpane", "PostPane 驿窗", "product", P.bare, "活跃"),
  R("chatgpt-clipper", "ChatGPT Clipper 回答收藏器", "product", P.docs, "冻结"),
  R("disk-slim", "DiskSlim 磁盘瘦身", "product", P.bare, "冻结"),
  R("get-index", "GET Index 索引维护", "infrastructure", P.docs, "冻结", { parent: "obsidian-kb" }),
  R("little-steps", "Little Steps 育儿记录", "product", P.bare, "冻结"),
  R("obsidian-kb", "Obsidian KB 知识库", "infrastructure", P.docs, "冻结"),
  R("ui-system", "UI System 设计体系", "capability", P.bare, "冻结"),
  R("agent-autoloop", "Agent Autoloop 执行中台", "infrastructure", P.docs, "活跃"),
] }));
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {});
const errors = [];
const ok = (s) => console.log("PASS", s);
const PRODUCTS = ["work-desk", "personal-ai-workbench", "trainee-hub", "digital-twin", "carvomoto", "postpane", "github-center", "chatgpt-clipper", "disk-slim", "little-steps"];
const SUPPORT = ["agent-kit", "my-skills", "agent-autoloop", "obsidian-kb", "ui-system"];

async function open(width) {
  const context = await browser.newContext({ viewport: { width, height: 1000 } });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(app.url + "/#projects");
  await page.locator('[data-ps-cart="hermes-agent"]').waitFor();
  await page.locator(".g5-cart.wait").first().waitFor({ state: "detached" }).catch(() => {});
  return { page, context };
}
const pressed = (page) => page.locator("[data-ps-cart][aria-pressed=true]").getAttribute("data-ps-cart");
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// 支撑主板（#139 审查）：插针条随整条滚动内容铺满、每根走线都接到上沿；GET Index 的 44px 点击区整块在主板滚动区内、
// 不压知识库名字；点角标打开 GET Index 自己的档案，再点知识库名字回到知识库。
async function supportBoard(page, label) {
  await page.locator(".ps-rails").evaluate((el) => { el.scrollLeft = el.scrollWidth; });
  const b = await page.locator(".ps-rails").evaluate((el) => {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    const wires = [...el.querySelectorAll(".ps-rail .wire")].map((w) => {
      const x = w.getBoundingClientRect();
      return { x: x.left - r.left - el.clientLeft + el.scrollLeft, top: x.top - r.top - el.clientTop };
    });
    return { attach: cs.backgroundAttachment.split(",")[0].trim(), size: cs.backgroundSize.split(",")[0].trim(), sw: el.scrollWidth, cw: el.clientWidth, scrolled: el.scrollLeft, edge: el.querySelectorAll(".edge").length, wires };
  });
  assert.equal(b.attach, "local", `${label}：插针条随内容滚动`);
  assert.equal(b.size, "calc(100% - 48px) 6px");
  assert.equal(b.edge, 0, "不再用随视口定宽的插针条元素");
  assert.equal(b.wires.length, 5);
  assert.ok(b.wires.every((w) => w.x >= 24 && w.x <= b.sw - 24 && w.top >= 0 && w.top <= 6), `${label}：每根走线都落在插针条下（${JSON.stringify(b)}）`);
  // 确实滚到了最右端，下面的截图才是主板最右那一截（PR 139 审查 P3-05：不然滚动失效时会截到视口右侧、假通过）
  assert.ok(b.scrolled >= b.sw - b.cw - 1, `${label}：主板确实滚到最右端（${b.scrolled} / ${b.sw - b.cw}）`);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  // 滚到最右后，主板右端上沿那一截真画着插针：取上沿 6px 带里一行像素，亮暗交替（4px 亮、3px 暗）至少 8 次
  const box = await page.locator(".ps-rails").boundingBox();
  const shot = PNG.sync.read(await page.screenshot({ clip: { x: box.x + box.width - 24 - 80, y: box.y + 1, width: 80, height: 6 } }));
  const lum = (x, y) => { const i = (y * shot.width + x) * 4; return shot.data[i] + shot.data[i + 1] + shot.data[i + 2]; };
  const row = Array.from({ length: shot.width }, (_, x) => lum(x, Math.floor(shot.height / 2)));
  const mid = (Math.max(...row) + Math.min(...row)) / 2;
  const flips = row.slice(1).filter((v, x) => (v > mid) !== (row[x] > mid)).length;
  assert.ok(Math.max(...row) - Math.min(...row) > 30 && flips >= 8, `${label}：滚到最右，上沿插针真画在那里（亮暗交替 ${flips} 次）`);

  const get = page.locator('.ps-kidtag[data-ps-cart="get-index"]'), kb = page.locator('.ps-rail[data-ps-cart="obsidian-kb"]');
  await kb.scrollIntoViewIfNeeded();
  const g = await page.evaluate(() => {
    const rails = document.querySelector(".ps-rails"), btn = document.querySelector('.ps-kidtag[data-ps-cart="get-index"]');
    const nm = document.querySelector('.ps-rail[data-ps-cart="obsidian-kb"] .nm');
    const r = rails.getBoundingClientRect(), x = btn.getBoundingClientRect(), n = nm.getBoundingClientRect();
    const vTop = r.top + rails.clientTop, vBottom = vTop + rails.clientHeight;
    const hit = (px, py) => document.elementFromPoint(px, py)?.closest("[data-ps-cart]")?.dataset.psCart;
    // 名字和点击区重叠那一块（有的话）取中点：要归知识库
    const ox = [Math.max(x.left, n.left), Math.min(x.right, n.right)], oy = [Math.max(x.top, n.top), Math.min(x.bottom, n.bottom)];
    const cross = ox[1] > ox[0] && oy[1] > oy[0];
    return {
      h: x.height, inTop: x.top - vTop, inBottom: vBottom - x.bottom, cross,
      crossHit: cross ? hit((ox[0] + ox[1]) / 2, (oy[0] + oy[1]) / 2) : "obsidian-kb",
      nameEnd: hit(n.right - 2, n.top + n.height / 2), nameStart: hit(n.left + 2, n.top + n.height / 2),
      tagTop: hit(x.left + x.width / 2, x.top + 2), tagBottomRight: hit(x.right - 3, x.bottom - 2),
    };
  });
  assert.ok(g.h >= 44, `${label}：GET Index 点击区不小于 44px`);
  assert.ok(g.inTop >= -0.5 && g.inBottom >= -0.5, `${label}：点击区整块在主板滚动区内（${JSON.stringify(g)}）`);
  assert.deepEqual([g.nameStart, g.nameEnd, g.crossHit, g.tagTop, g.tagBottomRight], ["obsidian-kb", "obsidian-kb", "obsidian-kb", "get-index", "get-index"],
    `${label}：知识库名字（含和点击区重叠的那块）归知识库，点击区其余部分归 GET Index（${JSON.stringify(g)}）`);

  await get.locator(".tag").click();
  await page.locator("#ps-screen h2").filter({ hasText: "GET Index 索引维护" }).waitFor();
  assert.equal(await pressed(page), "get-index");
  assert.equal(await page.locator("[data-ps-cart][aria-pressed=true]").count(), 1);
  assert.equal(await page.getByRole("region", { name: "GET Index 索引维护 档案" }).count(), 1);
  await kb.locator(".nm").click();
  await page.locator("#ps-screen h2").filter({ hasText: "Obsidian KB 知识库" }).waitFor();
  assert.equal(await pressed(page), "obsidian-kb");
  ok(`${label}：插针条铺满主板、走线接上沿；GET Index 点击区在板内、点名字不会误点到它，点角标 / 点名字各开各的档案`);
}

try {
  {
    const { page, context } = await open(1440);
    // 两层：分组语义、数量与顺序（在做的在前、冻结的在后，层内按名册顺序）
    const products = page.getByRole("group", { name: /产品项目/ }), support = page.getByRole("group", { name: /支撑体系/ });
    assert.deepEqual(await products.locator(".g5-cart").evaluateAll((els) => els.map((e) => e.dataset.psCart)), PRODUCTS);
    assert.deepEqual(await support.locator(".ps-rail").evaluateAll((els) => els.map((e) => e.dataset.psCart)), SUPPORT);
    assert.deepEqual(await products.locator(".g5-cart.frozen").evaluateAll((els) => els.map((e) => e.dataset.psCart)), PRODUCTS.slice(6));
    assert.deepEqual(await support.locator(".ps-rail.frozen").evaluateAll((els) => els.map((e) => e.dataset.psCart)), ["obsidian-kb", "ui-system"]);
    assert.equal(await page.locator('[role="tablist"] [data-ps-cart], [role="tab"][data-ps-cart]').count(), 0, "项目按钮不再用页签语义");
    ok("两层分组：产品 10（冻结 4 排后）、支撑 5（冻结 2 排后），按名册顺序");

    // 冻结样式：虚线框、去色、角标；附属件挂在所属项目下，冻结的附属件自己标冻结
    const frozenCart = page.locator('[data-ps-cart="little-steps"]');
    assert.equal(await frozenCart.evaluate((el) => getComputedStyle(el).borderStyle), "dashed");
    assert.match(await frozenCart.evaluate((el) => getComputedStyle(el.querySelector(".board")).filter), /grayscale/);
    assert.equal(await frozenCart.locator(".ps-frozen-tag").textContent(), "冻结");
    assert.match(await frozenCart.getAttribute("aria-label"), /（冻结）/);
    const hermes = page.locator('[data-ps-cart="digital-twin"]').locator("xpath=..").locator('[data-ps-cart="hermes-agent"]');
    const get = page.locator('[data-ps-cart="obsidian-kb"]').locator("xpath=..").locator('[data-ps-cart="get-index"]');
    assert.equal(await hermes.count(), 1, "Hermes Agent 挂在数字分身下");
    assert.equal(await get.count(), 1, "GET Index 挂在知识库下");
    assert.equal(await page.locator('.g5-cart[data-ps-cart="hermes-agent"], .ps-rail[data-ps-cart="get-index"]').count(), 0, "附属件不单列");
    assert.match(await get.getAttribute("aria-label"), /（冻结）/);
    assert.equal(await get.evaluate((el) => getComputedStyle(el.querySelector(".tag")).borderStyle), "dashed", "冻结附属件角标用虚线框");
    ok("冻结附属件：读屏名字和虚线角标都标出冻结");

    // 支撑体系主板（#138）：五项一行等宽、芯片里是像素图标、文字三行；GET Index 是知识库右上角的角标，不另占一格
    const rails = await support.locator(".ps-rail").evaluateAll((els) => els.map((e) => {
      const r = e.getBoundingClientRect();
      return { id: e.dataset.psCart, top: Math.round(r.top), w: Math.round(r.width), glyph: !!e.querySelector(".chip svg.px"), en: e.querySelector(".nm").textContent, zh: e.querySelector(".zh").textContent };
    }));
    assert.equal(new Set(rails.map((r) => r.top)).size, 1, "五项在同一行");
    assert.ok(Math.max(...rails.map((r) => r.w)) - Math.min(...rails.map((r) => r.w)) <= 1, "五项等宽");
    assert.deepEqual(rails.map((r) => r.glyph), [true, true, true, true, true], "五项芯片里都是像素图标");
    assert.deepEqual(rails.map((r) => r.en), ["Agent Kit", "My Skills", "Agent Autoloop", "Obsidian KB", "UI System"]);
    assert.deepEqual(rails.map((r) => r.zh), ["协作底座", "自建技能库", "执行中台", "知识库冻结", "设计体系冻结"]);
    const kb = await page.locator('[data-ps-cart="obsidian-kb"]').boundingBox(), tag = await get.locator(".tag").boundingBox();
    assert.ok(tag.height <= 22 && tag.y < kb.y + 4 && tag.y + tag.height > kb.y - 4, "角标骑在知识库上边框上");
    assert.ok(tag.x + tag.width <= kb.x + kb.width && tag.x >= kb.x, "角标在知识库这一格里，不另占一格");
    ok("支撑主板：五项一行等宽、像素图标、三行文字；GET Index 是知识库上的角标");
    assert.doesNotMatch(await hermes.getAttribute("aria-label"), /冻结/, "活跃附属件不跟着标冻结");
    ok("冻结样式：卡带虚线框、去色、角标；活跃附属件不标冻结");

    await supportBoard(page, "1440");

    // 附属件点开：档案屏换成它自己，区域名跟着变；只有它是按下状态
    await hermes.click();
    await page.locator("#ps-screen h2").filter({ hasText: "Hermes Agent 本体补丁" }).waitFor();
    assert.equal(await pressed(page), "hermes-agent");
    assert.equal(await page.locator("[data-ps-cart][aria-pressed=true]").count(), 1);
    assert.equal(await page.getByRole("region", { name: "Hermes Agent 本体补丁 档案" }).count(), 1);
    ok("附属件选中：档案屏和区域名换成它自己，只有一个按下");

    // 方向键按可见顺序跨层走：最后一张产品卡 → 支撑主板第一项；附属件紧跟父项
    await page.locator('[data-ps-cart="little-steps"]').click();
    await page.keyboard.press("ArrowRight");
    assert.equal(await pressed(page), "agent-kit");
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.psCart), "agent-kit");
    await page.locator('[data-ps-cart="digital-twin"]').click();
    await page.keyboard.press("ArrowRight");
    assert.equal(await pressed(page), "hermes-agent");
    ok("方向键：跨层按可见顺序，附属件紧跟父项，焦点跟着走");

    // 方向键以焦点为基准：选中 A，Tab 把焦点挪到别的卡（不选中），按 → 落在焦点那张的下一张（审查 P2-05）
    await page.locator('[data-ps-cart="work-desk"]').click();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.psCart), "trainee-hub", "Tab 两下焦点到第三张");
    assert.equal(await pressed(page), "work-desk", "Tab 只挪焦点，不改选中");
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.psCart), "digital-twin");
    assert.equal(await pressed(page), "digital-twin");
    ok("方向键以拿着焦点的按钮为基准，不是当前选中的项目");

    // 拆两行名字时，原副标题进读屏名字（审查 P3-02）
    assert.match(await page.locator('[data-ps-cart="work-desk"]').getAttribute("aria-label"), /^NiumaHome 牛马之家（.+）：/);

    // Tab 能直接进到支撑层（没有 tabindex=-1 把整层挡在外面）
    assert.equal(await page.locator("[data-ps-cart][tabindex='-1']").count(), 0);
    await page.locator('[data-ps-cart="little-steps"]').focus();
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.psCart), "agent-kit", "从产品层 Tab 进到支撑层第一条");
    ok("Tab 顺序：产品层最后一张之后进支撑层第一条");

    // 尺寸、溢出、axe
    const small = await page.evaluate(() => [...document.querySelectorAll("[data-ps-cart]")]
      .map((el) => ({ id: el.dataset.psCart, h: el.getBoundingClientRect().height })).filter((r) => r.h < 44));
    assert.deepEqual(small, [], "项目按钮不小于 44px");
    assert.ok((await overflow(page)) <= 0, "1440 无横向溢出");
    const axe = await new AxeBuilder({ page }).include(".projects-space").analyze();
    assert.deepEqual(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ") + " " + (n.any[0]?.message || "")).join(" | ")}`), []);
    ok("1440：按钮不小于 44px、无横向溢出、axe 无违规");
    await context.close();
  }
  {
    const { page, context } = await open(390);
    assert.ok((await overflow(page)) <= 0, "390 无横向溢出");
    ok("390 无横向溢出");
    assert.ok(await page.locator(".ps-rails").evaluate((el) => el.scrollWidth > el.clientWidth), "390 下主板在板内横向滚动");
    await supportBoard(page, "390");
    await context.close();
  }
  assert.deepEqual(errors, []);
  ok("控制台没有错误");
} finally {
  await browser.close();
  await app.close();
}
