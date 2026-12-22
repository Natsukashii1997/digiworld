// 四种宽度下的资产工具条（提示词页、资产仓库）、各页「?」帮助圈、首页静止蛋的原像素；只用临时工作台，减少动态效果。
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { rasterEgg } from "../src/partner-lcd.js";

const out = process.env.GUIJI_TEST_RESULTS || "test-results/ui-user-258";
await mkdir(out, { recursive: true });
const app = await fixture();
const browser = await chromium.launch();
const errors = [];

async function helpRing(page, selector, dialogName) {
  const button = page.locator(selector);
  const ring = await button.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const pseudo = getComputedStyle(element, "::before");
    return { width: rect.width, height: rect.height, inset: pseudo.left, border: pseudo.borderTopWidth };
  });
  assert.deepEqual(ring, { width: 44, height: 44, inset: "8px", border: "1px" });
  await button.click();
  await page.getByRole("dialog", { name: dialogName }).waitFor();
  await page.getByRole("dialog", { name: dialogName }).getByRole("button", { name: /关闭/ }).last().click();
  await page.getByRole("dialog", { name: dialogName }).waitFor({ state: "detached" });
}

async function staticEgg(page) {
  const actual = await page.locator(".hx-device .lcd-stage canvas").evaluate((canvas) => {
    const ctx = canvas.getContext("2d");
    const cells = [];
    for (let row = 0; row < 15; row++) for (let col = 0; col < 14; col++) {
      const x = Math.floor((col + 0.5) * canvas.width / 14);
      const y = Math.floor((row + 0.5) * canvas.height / 15);
      const pixel = ctx.getImageData(x, y, 1, 1).data;
      if (pixel[0] > 150 && pixel[1] > 80 && pixel[3] > 100)
        cells.push(`${col},${row}`);
    }
    return cells.sort();
  });
  const egg = rasterEgg(0);
  const originY = 14 - egg.bottom;
  const expected = [...egg.cells]
    .filter(([, shade]) => shade >= 5)
    .map(([key]) => {
      const [x, y] = key.split(",").map(Number);
      return `${7 + x},${originY + y}`;
    }).sort();
  assert.deepEqual(actual, expected, "首页静止蛋应使用获确认的 12×14 原轮廓");
}

try {
  for (const width of [1440, 1024, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on("pageerror", (error) => errors.push(`${width}: ${error.message}`));
    // 「提示词」是台面上的页面；资产仓库整页隐藏，直接输入地址仍能打开（DECIDED 2026-12-17）。
    for (const route of ["prompts", "assets"]) {
      await page.goto(`${app.url}/#${route}`);
      await page.locator(`main.page-${route} .asset-card`).first().waitFor();
      const geometry = await page.evaluate(() => {
        const rect = (selector) => {
          const element = document.querySelector(selector);
          if (!element) return null;
          const r = element.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, cy: (r.top + r.bottom) / 2 };
        };
        return {
          types: rect(".asset-toolbar > .filter-tabs"),
          search: rect(".asset-heading-actions .inline-search"),
          create: rect(".asset-heading-actions button"),
          options: rect(".asset-toolbar > .toolbar-right"),
          result: rect(".collection-meta"),
          overflow: document.documentElement.scrollWidth - innerWidth,
        };
      });
      const where = `${route}@${width}`;
      assert.ok(Math.abs(geometry.search.cy - geometry.create.cy) < 24, `${where} 搜索与新建同排`);
      assert.equal(!!geometry.types, route === "assets", `${where} 类型页签只在资产仓库出现`);
      if (geometry.types && width >= 1180)
        assert.ok(Math.abs(geometry.types.cy - geometry.options.cy) < 24, `${where} 类型与控制项同排`);
      assert.ok(geometry.result.top >= Math.max(geometry.types?.bottom || 0, geometry.options.bottom) + 8, `${where} 结果数不得压到工具条`);
      assert.ok(geometry.overflow <= 0, `${where} 页面横向溢出 ${geometry.overflow}px`);
      assert.match(await page.locator(".collection-meta").innerText(), /当前结果\s*·\s*2/);
      await helpRing(page, `.page-${route} .page-help`, route === "prompts" ? "提示词 · 这页怎么用" : "资产仓库 · 这页怎么用");
      const titles = page.locator(".asset-card h3");
      await page.getByLabel("排序方式").selectOption("name");
      const sorted = await titles.allInnerTexts();
      assert.deepEqual(sorted, [...sorted].sort((a, b) => a.localeCompare(b, "zh-CN")), `${where} 按名称排序`);
      // 只有网格一种视图，没有切换按钮。
      assert.equal(await page.locator(".asset-grid").count(), 1);
      assert.equal(await page.getByRole("group", { name: "视图模式" }).count(), 0);
      assert.equal(await page.getByRole("button", { name: /^(网格视图|列表视图)$/ }).count(), 0);
      assert.equal(await page.locator(".asset-grid.list-layout").count(), 0);
      await page.getByLabel("在资产中搜索").fill("不存在的合成关键词");
      assert.match(await page.locator(".collection-meta").innerText(), /当前结果\s*·\s*0/);
      await page.getByLabel("在资产中搜索").fill("");
      assert.match(await page.locator(".collection-meta").innerText(), /当前结果\s*·\s*2/);
      if (route === "assets") {
        const skills = page.getByRole("group", { name: "资产类型" }).getByRole("button", { name: /^Skill/ });
        await skills.click();
        assert.equal(await skills.getAttribute("aria-pressed"), "true");
        await page.getByText("读不到 my-skills", { exact: true }).waitFor();
      }
      await page.screenshot({ path: join(out, `${route}-${width}.png`), fullPage: true });
    }

    for (const [route, selector, title] of [
      ["settings", ".settings-v16 .page-help", "设置 · 这页怎么用"],
      ["notes", ".notes-v16 .sn-help", "这页怎么用"],
      ["learning", ".page-learning .page-help", "收藏怎么用"],
    ]) {
      await page.goto(`${app.url}/#${route}`);
      await page.locator(selector).waitFor();
      await helpRing(page, selector, title);
      await page.screenshot({ path: join(out, `${route}-${width}.png`), fullPage: true });
    }

    await page.goto(`${app.url}/#home`);
    await page.locator(".hx-device .lcd-stage canvas").waitFor();
    await staticEgg(page);
    if (width === 320) {
      const compact = await page.evaluate(() => {
        const week = document.querySelector(".hx-dow .en");
        const title = document.querySelector(".hx-mod-d h2");
        const lineHeight = parseFloat(getComputedStyle(week).lineHeight) ||
          parseFloat(getComputedStyle(week).fontSize) * 1.4;
        return { weekHeight: week.getBoundingClientRect().height, lineHeight,
          titleWidth: title.clientWidth, titleScrollWidth: title.scrollWidth };
      });
      assert.ok(compact.weekHeight <= compact.lineHeight + 1, "320px 周数应保持一行");
      assert.ok(compact.titleScrollWidth <= compact.titleWidth + 1, "320px 第 4 块标题不得侵入右侧入口");
    }
    await page.screenshot({ path: join(out, `home-${width}.png`), fullPage: true });
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log("PASS 四种宽度：提示词与资产仓库的工具条、结果数、排序和搜索，五页帮助圈，首页静止蛋原像素");
} finally {
  await browser.close();
  await app.close();
}
