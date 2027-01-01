// 公共动效层（docs/design/ui-v14）：全部 16 个可打开的页面，运行中开启「减少动态效果」后动画立即全停、背景微尘清空且不再画；
// 关掉后恢复；减少动态效果下抽屉照常打开、焦点归还。
// 原来借知识仓库的三区读数核对，该页已删除；统计反馈、三区趋势与规则抽屉的断言随之去掉。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { PAGES } from "../src/pages.js";
import { seed } from "../src/store.js";
import { fixture } from "./fixture.mjs";
import { axe } from "./ui-v14-checks.mjs";

const app = await fixture(), browser = await chromium.launch(), errors = [];
await app.repository.write(seed(), { initialize: true });
// 运行中的动画（CSS 与 Web Animations）。
const running = () => document.getAnimations().filter((a) => a.playState === "running").map((a) => a.animationName || a.constructor.name);
// 背景微尘画布上有没有像素。
const motesInk = () => {
  const c = document.querySelector(".v14-motes");
  return !!c?.width && c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v);
};
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (e) => errors.push(e.message));
  for (const { id, label } of PAGES) {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(`${app.url}/#${id}`);
    await page.waitForFunction((id) => document.querySelector(`main.page-${id}`) && document.querySelector("main h1"), id);
    await page.waitForFunction(motesInk);
    // 侧栏切页时有 160 毫秒的文字变色（CSS 过渡），运行中切换不会打断它；等它过去再切换，其余没播完的动画照样要立即停。
    await page.waitForFunction(() => {
      const live = document.getAnimations().filter((a) => a.playState === "running");
      return live.length > 0 && !live.some((a) => a instanceof CSSTransition);
    });
    // 切换生效后数 9 帧（60 帧每秒约 150 毫秒）就看结果：动画要停，背景微尘要清空，不等它们自己结束。按帧数算，机器忙时不会误判。
    await page.evaluate(() => { window.__armed = false; });
    const left = page.evaluate(() => new Promise((done) => {
      const media = matchMedia("(prefers-reduced-motion: reduce)");
      window.__armed = true;
      media.addEventListener("change", async () => {
        for (let i = 0; i < 9; i++) await new Promise((r) => requestAnimationFrame(r));
        const c = document.querySelector(".v14-motes");
        const ink = !!c?.width && c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some(Boolean);
        done([...document.getAnimations().filter((a) => a.playState === "running").map((a) => a.animationName || a.constructor.name), ...(ink ? ["微尘"] : [])]);
      }, { once: true });
    }));
    await page.waitForFunction(() => window.__armed);
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.deepEqual(await left, [], `${label}：减少动态效果后动画没有立即停，或微尘没有清空`);
    // 停下之后连续 20 帧都不能再动、不能再画。
    const again = await page.evaluate(async () => {
      const seen = [];
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        for (const a of document.getAnimations()) if (a.playState === "running") seen.push(a.animationName || a.constructor.name);
        const c = document.querySelector(".v14-motes");
        if (c?.width && c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some(Boolean)) seen.push("微尘");
      }
      return [...new Set(seen)];
    });
    assert.deepEqual(again, [], `${label}：减少动态效果后又动起来`);
  }
  console.log(`PASS ${PAGES.length} 页运行中开启减少动态效果：动画全停，微尘清空不再画`);

  // 减少动态效果下抽屉照常打开，axe 通过，关闭后焦点回到打开它的按钮。
  await page.goto(`${app.url}/#settings`);
  const opener = page.locator("[data-line=knowledge]").getByRole("button", { name: "管理", exact: true });
  await opener.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "接入与授权", exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(running), [], "打开抽屉不产生动画");
  await axe(page, "知识开放抽屉");
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  assert.equal(await opener.evaluate((e) => e === document.activeElement), true, "关闭后焦点归还");
  // 关掉减少动态效果后，背景重新画起来。
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.waitForFunction(motesInk);
  console.log("PASS 减少动态效果下抽屉可用、焦点归还；关闭设置后背景恢复");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await app.close();
}
