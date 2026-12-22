// 批次 3 留下的设置部分：AI HOT 网络访问抽屉、日历与提醒事项授权（#172 改写）。
// 日历页、夜巡页和模型连接入口都已删除，对应断言随页面去掉；日历授权说明现在只在设置抽屉里，在这里核对。
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fixture } from "./fixture.mjs";
import { batch3Data, batch3Stub, batch3Routes } from "./ui-v14-batch3-fixture.mjs";
import { geometry, axe, motion } from "./ui-v14-checks.mjs";
import { capabilitySwitch } from "./settings-entry.mjs";
const { chromium } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_MODULE ||
    "/Users/nat/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright",
);
const browser = await chromium.launch(), errors = [], calls = [];
const root = ".settings-v16", network = "允许访问 aihot.news 公开接口";
const button = (p, name) => p.getByRole("button", { name, exact: true });
const saves = () => calls.filter((url) => url.endsWith("/api/aihot/settings")).length;
let app, stub;
async function setup(long = false, options = {}) {
  await app?.close();
  const data = batch3Data(long);
  stub = batch3Stub(data, options);
  app = await fixture({ discovery: {
    calendarHelper: { platform: "darwin", run: stub.run },
    aihotFetch: async () => { throw new Error("合成测试禁止外网"); },
  } });
  await app.repository.write(data.state, { initialize: true });
}
async function open(width) {
  const context = await browser.newContext({ viewport: { width, height: 1000 }, timezoneId: "Asia/Shanghai", reducedMotion: "reduce" });
  const p = await context.newPage();
  p.setDefaultTimeout(10000);
  p.on("pageerror", (e) => errors.push(String(e)));
  p.on("request", (r) => calls.push(r.url()));
  await batch3Routes(p);
  await p.goto(app.url + "/#settings");
  await p.locator(root).waitFor();
  return p;
}
async function focusCycle(p) {
  const controls = p.getByRole("dialog")
    .locator('button:not(:disabled),a[href],input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex="0"]');
  await controls.last().focus();
  await p.keyboard.press("Tab");
  assert.equal(await controls.first().evaluate((e) => e === document.activeElement), true, "Tab 回环");
  await controls.first().focus();
  await p.keyboard.press("Shift+Tab");
  assert.equal(await controls.last().evaluate((e) => e === document.activeElement), true, "Shift+Tab 回环");
}
const calendarEntry = (p) => p.locator("[data-line=calendar]").getByRole("button", { name: "系统设置", exact: true });

try {
  for (const long of [false, true]) {
    await setup(long);
    for (const width of [320, 390, 1440]) {
      const p = await open(width);
      await capabilitySwitch(p, "aihot").waitFor();
      await geometry(p, root, `${width} 设置 long=${long}`);
      await axe(p, `${width} 设置`);
      // 开关只打开抽屉；抽屉内焦点回环，Escape 关闭后回到开关。
      await capabilitySwitch(p, "aihot").click();
      assert.equal(await p.getByRole("dialog").count(), 1);
      await button(p, network).waitFor();
      await geometry(p, ".drawer", `${width} 配置网络访问`);
      await axe(p, `${width} 配置网络访问`);
      await focusCycle(p);
      await p.keyboard.press("Escape");
      assert.equal(await p.getByRole("dialog").count(), 0);
      assert.equal(await capabilitySwitch(p, "aihot").evaluate((e) => document.activeElement === e), true, "抽屉关闭焦点回归");
      if (!long && width === 390) await motion(p, root, geometry);
      await p.context().close();
    }
  }
  console.log("PASS 设置页与网络访问抽屉：长短内容三宽逐元素、44px、axe、焦点回环与回归、运行中 reduce");

  await setup();
  let p = await open(390);
  await capabilitySwitch(p, "aihot").click();
  const toggle = button(p, network), before = saves();
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  assert.equal(saves(), before, "切开关仅改草稿");
  await button(p, "保存 AI HOT 设置").click();
  await p.locator(".toast.tone-success").waitFor();
  assert.equal(saves(), before + 1);
  await button(p, "关闭提示").click();
  for (const key of ["Tab", "Shift+Tab"]) {
    await p.locator("body").evaluate((e) => { e.tabIndex = -1; e.focus(); });
    await p.keyboard.press(key);
    assert.equal(await p.getByRole("dialog").evaluate((e) => e.contains(document.activeElement)), true, "提示外焦点重新进入抽屉");
  }
  // 保存后关抽屉会重读一次；这次读取失败时，不拿刚才的配置冒充当前状态。
  const line = p.locator("[data-line=aihot]");
  await p.route("**/api/aihot", (r) => r.fulfill({ status: 503, json: { error: "合成刷新失败" } }));
  await p.keyboard.press("Escape");
  await line.getByText(/合成刷新失败/).waitFor();
  assert.equal(await line.getByText(/允许访问|关闭访问/).count(), 0, "旧配置不冒充当前状态");
  assert.equal(saves(), before + 1, "刷新失败不写入");
  await geometry(p, root, "缓存后刷新失败");
  await axe(p, "缓存后刷新失败");
  await p.unroute("**/api/aihot");
  await p.reload();
  await capabilitySwitch(p, "aihot").waitFor();
  assert.equal(await capabilitySwitch(p, "aihot").getAttribute("aria-checked"), "false", "保存关闭持久存在");
  await capabilitySwitch(p, "aihot").click();
  assert.equal(await toggle.getAttribute("aria-pressed"), "false", "保存关闭持久存在");
  await p.context().close();

  // 读取失败：不冒充当前状态，不写入。
  p = await open(320);
  await p.route("**/api/aihot", (r) => r.fulfill({ status: 503, json: { error: "合成配置读取失败" } }));
  await p.reload();
  const failed = p.locator("[data-line=aihot]");
  await failed.getByText(/合成配置读取失败/).waitFor();
  assert.equal(await failed.getByText(/允许访问|关闭访问/).count(), 0, "没读到时不下结论");
  assert.equal(await capabilitySwitch(p, "aihot").isDisabled(), true, "读不到配置时开关不可用");
  await geometry(p, root, "配置读取失败");
  await axe(p, "配置读取失败");
  assert.equal(saves(), before + 1, "读取失败不写入");
  await p.context().close();
  console.log("PASS 网络访问：切换只改草稿，保存一次并持久；读取失败如实显示且不写入");

  // 日历授权：打开设置和抽屉都不申请、不写入；尚未授权时点按钮才申请一次，已拒绝时不给申请按钮。
  for (const access of ["notDetermined", "denied"]) {
    await setup(false, { calendar: access, reminders: access });
    p = await open(320);
    await calendarEntry(p).click();
    const dialog = p.getByRole("dialog");
    await dialog.locator(".cal-permission").waitFor();
    assert.match(await dialog.innerText(), access === "denied" ? /已拒绝/ : /尚未授权/);
    await geometry(p, ".drawer", "日历授权 " + access);
    await axe(p, "日历授权 " + access);
    const asks = () => stub.calls.filter((c) => c.command === "request-access").length;
    assert.equal(asks(), 0, "打开不申请权限");
    const ask = button(dialog, "授权日历与提醒事项");
    if (access === "denied") assert.equal(await ask.count(), 0, "已拒绝时只指向系统设置");
    else {
      await ask.click();
      await dialog.getByText("日历：已授权 · 提醒事项：已授权", { exact: true }).waitFor();
      assert.equal(asks(), 1, "点击后只申请一次");
    }
    assert.equal(stub.writes().length, 0, "授权不写日历");
    await p.context().close();
  }
  console.log("PASS 日历与提醒事项授权：打开不申请，点击才申请一次，已拒绝时指向系统设置，全程不写日历");

  assert.equal(calls.some((url) => /\/api\/(?:schedule|night)(?:\/|$)/.test(url)), false, "无夜巡执行请求");
  assert.deepEqual(errors, []);
  console.log("ui-v14-batch3-browser PASS");
} finally {
  await browser.close();
  await app?.close();
}
