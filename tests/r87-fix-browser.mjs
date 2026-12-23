// R87-B1～B5 返修回归（docs/agents/handoffs/2026-09-30-codex-review-87.md），按现在的页面核对：
// B1 复制液晶不超出按钮；B2 液晶装饰失败后收尾干净、可再次演出；B3 减少动态效果时计数与版本号直接显示新值；
// B5 首页暴龙机 C 键（位置、44px、键盘可用、真的让伙伴动、直接点屏幕仍可用）。
// B4（A 键切到待处理条数的数字屏）随首页改版删除：A 键现在打开提示词页，由 digital-world-ui.test.mjs 核对。
import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import { contextFixture } from "./context-fixture.mjs";
import { makeAsset } from "../src/store.js";
const app = await contextFixture();
// 旧 Skill 的「复制本机安装口令」已随交付接口下线（#111），第三类换成设计 Prompt；工作流不在资产仓库网格里（#93），从首页打开。
const stored = await app.repository.read();
// 首页列表只放 5 条，去掉旧 Skill 让工作流排得进去。
await app.repository.write({ ...stored, assets: [...stored.assets.filter((a) => a.type !== "Skill"), makeAsset({ type: "Design", title: "合成封面设计", content: "16 色像素风封面", design: { kind: "prompt" } })] }, { expectedRevision: stored.revision });
const browser = await chromium.launch({ headless: true });
const errors = [];
const open = (options = {}) =>
  browser.newContext({
    viewport: { width: 1440, height: 1000 },
    permissions: ["clipboard-read", "clipboard-write"],
    ...options,
  });
const watch = (page) => {
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(20000);
  return page;
};
const tab = (page, name) => page.getByRole("group", { name: "资产类型" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
const COPY = [
  ["home", /^打开资产：从灵感到上线/, "复制流程说明"],
  ["Prompt", /查看 把模糊想法/, "复制全文"],
  ["Design", /查看 合成封面设计/, "复制全文"],
];
// 液晶只停留 1.3 秒，机器忙时从外面轮询会错过；改由页面里的观察器在它出现的当下记下位置和大小。
const recordLcd = (page) =>
  page.addInitScript(() => {
    window.__lcd = [];
    new MutationObserver((records) => {
      for (const node of records.flatMap((r) => [...r.addedNodes])) {
        const canvas = node.nodeType === 1 && node.matches(".transfer-lcd") && node.querySelector("canvas");
        const button = canvas && canvas.closest("button");
        if (!button) continue; // 装饰失败时覆盖层刚挂上就被收走，不算演出
        const b = button.getBoundingClientRect(), r = canvas.getBoundingClientRect();
        window.__lcd.push({
          inside: r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5,
          canvas: Math.round(r.width),
          button: Math.round(b.width),
        });
      }
    }).observe(document, { subtree: true, childList: true });
  });
// 等第 n 次液晶出现并收尾，返回它出现时的几何。
const lcdShown = async (page, n = 1) => {
  await page.waitForFunction((n) => window.__lcd.length >= n, n);
  await page.locator(".transfer-lcd").waitFor({ state: "detached", timeout: 4000 });
  return page.evaluate((n) => window.__lcd[n - 1], n);
};

const failures = [];
async function check(name, fn) {
  try {
    await fn();
    console.log("PASS", name);
  } catch (e) {
    failures.push(name);
    console.log("FAIL", name, "—", e.stack);
  }
}

try {
  // B1：详情里的复制按钮（卡片上的复制按钮液晶铺满整张卡片，已记为疑似产品问题，见 #216）在桌面和窄屏上，TRANSFER OK 画布都完整落在按钮内
  await check("B1 工作流、Prompt 与设计详情的复制按钮在 1440/390 宽度下 TRANSFER OK 都完整显示", async () => {
    for (const width of [1440, 390]) {
      const context = await open({ viewport: { width, height: 900 } });
      const page = watch(await context.newPage());
      await recordLcd(page);
      for (const [type, asset, label] of COPY) {
        await page.goto(`${app.url}/?t=${type}#${type === "home" ? "home" : "assets"}`);
        if (type !== "home") await tab(page, type);
        await page.getByRole("button", { name: asset }).click();
        await page.getByRole("button", { name: label, exact: true }).click();
        const fit = await lcdShown(page);
        assert.ok(fit.inside, `${width}px ${type}「${label}」画布 ${fit.canvas}px 超出按钮 ${fit.button}px`);
        assert.ok(fit.canvas >= 80, "画布有实际大小");
      }
      await context.close();
    }
  });

  // B2：液晶画布拿不到绘图上下文时，两种动效模式都要收尾复原，恢复后还能再次演出
  await check("B2 装饰失败后覆盖层、状态类与运行锁全部收尾，下一次复制可再演出", async () => {
    for (const reducedMotion of ["no-preference", "reduce"]) {
      const context = await open({ reducedMotion });
      const page = watch(await context.newPage());
      await recordLcd(page);
      await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        window.__breakLcd = true;
        HTMLCanvasElement.prototype.getContext = function (...args) {
          return window.__breakLcd && this.closest?.(".transfer-lcd") ? null : original.apply(this, args);
        };
      });
      await page.goto(app.url + "/#assets");
      await page.getByRole("button", { name: /查看 把模糊想法/ }).click();
      const copy = page.getByRole("button", {
        name: "复制全文",
        exact: true,
      });
      await copy.click();
      // 复制成功后按钮先进入演出，再因画布失败收尾；等使用记录落库后核对没有残留。
      await page.getByText("使用记录已保存", { exact: true }).waitFor();
      await page.waitForFunction(() => !document.querySelector(".transfer-lcd, .transfer-spark, button.is-transferring, button.is-transferred"), undefined, { timeout: 2300 });
      assert.equal(await page.locator("button.is-transferring, button.is-transferred").count(), 0);
      assert.equal(await copy.innerText(), "复制全文");
      await page.evaluate(() => (window.__breakLcd = false));
      const shown = await page.evaluate(() => window.__lcd.length);
      await copy.click();
      const again = await lcdShown(page, shown + 1);
      assert.ok(again.inside && again.canvas > 0, `${reducedMotion}：恢复后应能再次演出`);
      await context.close();
    }
  });

  // B3：减少动态效果时，数字直接显示新值：不出现旧数字，也不触发滚动与轻弹
  await check("B3 减少动态效果：计数、REV、版本号直接显示新值，无旧数、无轻弹", async () => {
    const context = await open({ reducedMotion: "reduce" });
    const page = watch(await context.newPage());
    await page.goto(app.url + "/#assets");
    await page.evaluate(() => {
      window.__rolled = 0;
      new MutationObserver(() => {
        if (document.querySelector(".odo-old, .is-rolling")) window.__rolled++;
      }).observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["class"],
      });
    });
    const navCount = page.locator(".nav-item", { hasText: "提示词" }).locator(".nav-count");
    const before = Number(await navCount.innerText());
    await page.getByRole("button", { name: "新建", exact: true }).click();
    await page.getByRole("radio", { name: "Prompt", exact: true }).click();
    await page.getByLabel("名称", { exact: true }).fill("减动画计数");
    await page.getByLabel("提示词全文").fill("第一版");
    await page.getByRole("button", { name: "保存资产", exact: true }).click();
    await page.waitForFunction((n) => [...document.querySelectorAll(".nav-item")].some((el) => el.textContent.includes("提示词") && Number(el.querySelector(".nav-count")?.innerText) === n), before + 1);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "查看 减动画计数", exact: true }).click();
    await page.getByRole("button", { name: "编辑资产", exact: true }).click();
    await page.getByLabel("提示词全文").fill("第二版");
    await page.getByRole("button", { name: "保存新版本", exact: true }).click();
    await page.waitForFunction(() => document.querySelector(".detail-version")?.innerText.replace(/\s/g, "") === "v2.0");
    assert.equal(await page.evaluate(() => window.__rolled), 0, "减少动态效果时出现了旧数字或滚动");
    await context.close();
  });

  // B5：C 机身键在左侧圆键位置，真实按钮、44px、键盘可用，按下后伙伴真的动
  await check("B5 C 机身键可点、可键盘操作、44px，保留直接点屏幕", async () => {
    const context = await open();
    const page = watch(await context.newPage());
    await page.clock.install({ time: new Date("2026-12-20T10:00:00+08:00") });
    await page.goto(app.url + "/#home");
    const c = page.getByRole("button", { name: "C 键：戳一下数码蛋", exact: true });
    const box = await c.boundingBox();
    const screen = await page.locator(".digivice-lcd").boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44, "C 键至少 44px");
    assert.ok(box.x + box.width / 2 < screen.x, "C 键在屏幕左侧");
    // 用受控时钟一拍一拍（50 毫秒）地推进动画，不受机器快慢影响，戳一次就该看见动作。
    // 首页的蛋每 80 拍一轮：静置 44 拍，再左右晃、轻跳、落地压扁。只有静置段能连续 12 拍画面不变；
    // 在那之后再空看 12 拍、戳、看 10 拍，加起来仍在 44 拍以内，看到的变化只能来自戳这一下。
    await page.clock.pauseAt(new Date("2026-12-20T10:30:00+08:00"));
    const beat = async () => {
      await page.clock.runFor(50);
      return page.locator(".digivice-lcd canvas").evaluate((canvas) => {
        const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
        let hash = 0, egg = 0;
        for (let i = 0; i < data.length; i += 4) {
          hash = (Math.imul(hash, 31) + (data[i] << 24 | data[i + 1] << 16 | data[i + 2] << 8 | data[i + 3])) | 0;
          if (data[i] > 200 && data[i + 1] > 70 && data[i + 1] < 170 && data[i + 2] < 90 && data[i + 3] > 20) egg++;
        }
        return egg ? String(hash) : "没有画出伙伴";
      });
    };
    const pokeMoves = async (press, name) => {
      await page.clock.runFor(5000); // 先走完一整轮多，上一次戳的动作和余影都已结束
      let shape = await beat(), still = 0, moved = false;
      for (let i = 0; i < 200 && !(moved && still >= 12); i++) {
        const now = await beat();
        if (now === shape) still++;
        else [shape, still, moved] = [now, 0, true];
      }
      assert.ok(moved && still >= 12 && shape !== "没有画出伙伴", `${name}前没有等到静置段`);
      for (let i = 0; i < 12; i++) assert.equal(await beat(), shape, "没有人戳时，静置段里伙伴不动");
      await press();
      const after = [];
      for (let i = 0; i < 10; i++) after.push(await beat());
      assert.ok(after.some((s) => s !== shape), `${name}后伙伴没有动`);
    };
    await pokeMoves(async () => { await c.focus(); await page.keyboard.press("Enter"); }, "键盘按 C 键");
    await pokeMoves(() => page.getByRole("button", { name: "戳一下数码蛋", exact: true }).click(), "直接点屏幕");
    await page.clock.resume();
    assert.deepEqual(
      (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations,
      [],
    );
    await context.close();
  });

  assert.deepEqual(failures, [], `失败：${failures.join("、")}`);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await app.close();
}
