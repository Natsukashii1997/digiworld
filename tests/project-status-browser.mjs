// 路线 v3 切片 2.1/2.2：在推进标记、读档屏、停滞判断、停滞阈值与安全体检，全程不改项目文件。
// 项目空间第二版后，旧项目页（接力口令、收件、装备）只在地址带 ?projects-v16 时挂上；本回归守的是旧组件。
// 合成 Git 仓库在临时目录现建（见 project-status-fixture.mjs）；GitHub 可见性用模拟适配器，不依赖真实账号。
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, lstat } from "node:fs/promises";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import { projectStatusFixture } from "./project-status-fixture.mjs";

const output = process.env.GUIJI_TEST_RESULTS || "test-results";
await mkdir(output, { recursive: true });
const app = await projectStatusFixture();
const browser = await chromium.launch();
const errors = [];
const ok = (s) => console.log("PASS", s);

async function tree(dir) {
  const out = {};
  async function walk(d) {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const info = await lstat(p);
      if (e.isDirectory()) {
        out[p] = `dir ${info.mtimeMs}`;
        await walk(p);
      } else
        out[p] = `${info.mtimeMs} ${createHash("sha256").update(await readFile(p)).digest("hex")}`;
    }
  }
  await walk(dir);
  return out;
}
async function open(width, height = 1000) {
  const context = await browser.newContext({
    viewport: { width, height },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on("pageerror", (e) => errors.push(`${width} ${e.message}`));
  await page.goto(`${app.url}/?projects-v16#projects`);
  await page.locator("main.page-projects h1").waitFor();
  return page;
}
const button = (page, name) => page.getByRole("button", { name, exact: true });
const card = (page, name) =>
  page.getByRole("article", { name: `项目状态卡：${name}`, exact: true });
// 读档屏只有一块：先选卡带，再看这盘的状态卡。
async function pick(page, name) {
  await page.getByRole("tab", { name: new RegExp(name) }).click();
  await card(page, name).waitFor();
  return card(page, name);
}
// 目录身份要跑 diskutil，产品限时 2.5 秒，机器忙时会如实报「项目目录无法核实」。这里核对的是核实之后的内容：没核实就点刷新重读。
const unverified = (body) => !body || (body.items || []).some((i) => i.current?.message === "项目目录无法核实");
const nextInspect = (page) => page.waitForResponse((r) => r.url().endsWith("/api/project-status/inspect")).then((r) => r.json()).catch(() => null);
async function verified(page, action) {
  await page.waitForLoadState("networkidle");
  let read = nextInspect(page);
  await action();
  for (let i = 0; i < 20 && unverified(await read); i++) {
    read = nextInspect(page);
    await button(page, "刷新").click();
  }
}
async function activityOf(name) {
  for (let i = 0; ; i++) {
    const { body } = await app.call("/project-status/inspect", {});
    if (i >= 20 || !unverified(body)) return body.items.find((item) => item.name === name).activity.state;
  }
}
const slot = (page, name) => page.locator(".pj-cs").filter({ hasText: name }).locator(".pj-cs-save");
async function atLeast44(locator, name) {
  const box = await locator.boundingBox();
  assert.ok(box, `${name} 不可见`);
  assert.ok(
    box.width >= 44 && box.height >= 44,
    `${name} 点击区域 ${box.width}x${box.height}，应至少 44px`,
  );
}
async function axe(page, label) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  assert.deepEqual(
    result.violations.map(
      (v) => `${label}: ${v.id} ${v.nodes.map((n) => n.target).join(" ")}`,
    ),
    [],
  );
}
async function noOverflow(page, label) {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(extra <= 0, `${label} 横向溢出 ${extra}px`);
}
async function mark(name) {
  const ws = await app.workspace();
  const r = await app.call("/project-status/mark", {
    projectId: await app.projectId(name),
    active: true,
    revision: ws.revision,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
}

try {
  const before = await tree(app.paths.projects);
  const page = await open(1440);

  // 1. 没有在推进项目时：只显示空提示，不发体检请求。
  const inspects = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/project-status/inspect")) inspects.push(r.url());
  });
  await page.reload();
  await page.getByRole("img", { name: "在推进 0", exact: true }).waitFor();
  await page.getByRole("button", { name: "空存档 1，前往项目列表", exact: true }).waitFor();
  await page.waitForLoadState("networkidle");
  assert.equal(await page.locator(".pj-screen").count(), 0);
  await page.getByRole("button", { name: "空存档 1，前往项目列表", exact: true }).click();
  await page.waitForFunction(() => document.activeElement?.classList.contains("pj-library"));
  assert.equal(inspects.length, 0);
  ok("没有在推进项目时不读取项目文件，点空存档把焦点带到项目列表");

  // 2. 在项目详情里标为在推进 → 状态卡逐项显示 CURRENT 协作状态表。
  await page.locator(".project-discovery-row").filter({ hasText: "协同项目" }).click();
  const toggle = button(page, "标为在推进");
  await atLeast44(toggle, "在推进开关");
  await axe(page, "project-drawer");
  await toggle.click();
  await button(page, "取消在推进").waitFor();
  assert.equal(await button(page, "取消在推进").getAttribute("aria-pressed"), "true");
  assert.equal(
    (await app.workspace()).connections.projects.find((p) => p.name === "协同项目").active,
    true,
  );
  await page.keyboard.press("Escape");
  const collab = card(page, "协同项目");
  await collab.waitFor();
  await verified(page, () => button(page, "刷新").click());
  await button(collab,"详情").click();const cd=page.getByRole("dialog",{name:"协同项目",exact:true});
  for (const text of [
    "P-20260930-12",
    "Codex（认领12：状态卡复核）",
    "Claude 读回 12 并合入",
    "Codex 认领12",
    "docs/handoffs/12.md",
  ])
    await cd.getByText(text, { exact: true }).waitFor();
  await cd.getByText("7 天内有更新").waitFor();
  await cd.getByText("未发现问题").waitFor();
  await cd.getByText("私有", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await slot(page, "协同项目").innerText(), "SLOT 01");
  assert.equal(await collab.locator(".sc-head .en").first().innerText(), "LOAD · SLOT 01");
  ok("标为在推进后状态卡与 CURRENT 表头逐项一致");

  // 3. 另两个合成仓库：无 CURRENT 的停滞标红；跟踪 .env 的体检有问题。
  await mark("无协议项目");
  await mark("泄露项目");
  await verified(page, () => page.reload());
  const bare = await pick(page, "无协议项目");
  await button(bare, "详情").click();
  const bd = page.getByRole("dialog", { name: "无协议项目", exact: true });
  await bd.getByText("未装协同协议").waitFor();
  await bd.getByText("没有远程").waitFor();
  await page.keyboard.press("Escape");
  await bare.getByText("读不到 CURRENT", { exact: false }).first().waitFor();
  assert.equal(await bare.locator(".pj-give").count(), 0, "读不到 CURRENT 时不给交出口令");
  assert.doesNotMatch(await bare.getAttribute("class"), /stalled/);
  const leaky = await pick(page, "泄露项目");
  await button(leaky, "详情").click();
  const ld = page.getByRole("dialog", { name: "泄露项目", exact: true });
  await ld.getByText("3 项问题").waitFor();
  await ld.getByText("2 个被跟踪：.env、data/app.sqlite").waitFor();
  await ld.getByText("1 个", { exact: true }).waitFor();
  await ld.getByText("公开", { exact: true }).waitFor();
  assert.doesNotMatch(await leaky.getAttribute("class"), /stalled/);
  await ld.screenshot({ path: join(output, "project-status-safety-issues.png") });
  await page.keyboard.press("Escape");
  // 屏上只数红色的两项（敏感文件、公开仓库），未提交改动是黄灯；详情里三项都算问题。
  await leaky.getByRole("button", { name: "体检：2 项要处理，打开详情", exact: true }).waitFor();
  ok("无 CURRENT 如实显示未装协同协议与未知，体检识别被跟踪的 .env 与公开远程");
  await page.getByRole("region", { name: "在推进项目" }).screenshot({ path: join(output, "project-status-1440-active-list.png") });

  // 4. 停滞阈值可在页面调整并保存，服务端按新阈值重新判断；没有 CURRENT 的项目始终不标停滞。
  await pick(page, "无协议项目");
  await button(page,"项目空间设置").click();const settings=page.getByRole("dialog",{name:"项目空间设置",exact:true});
  const days = settings.getByLabel("停滞阈值（天）");
  await atLeast44(days, "停滞阈值输入框");
  await atLeast44(button(page, "刷新"), "刷新按钮");
  await days.fill("40");
  await atLeast44(button(page, "保存阈值"), "保存阈值按钮");
  await button(page, "保存阈值").click();
  await page.getByText("停滞阈值已保存为 40 天",{exact:true}).waitFor();
  assert.equal(await activityOf("无协议项目"),"active");
  assert.doesNotMatch(await bare.getAttribute("class"), /stalled/);
  assert.equal((await app.workspace()).connections.projectStallDays, 40);
  await days.fill("7");
  await button(page, "保存阈值").click();
  await page.getByText("停滞阈值已保存为 7 天",{exact:true}).waitFor();
  assert.equal(await activityOf("无协议项目"),"stalled");assert.doesNotMatch(await bare.getAttribute("class"),/stalled/);await page.keyboard.press("Escape");
  ok("停滞阈值调整后保存并重新判断");
  await axe(page, "projects-1440");
  ok("axe 项目空间 1440 无违规");

  // 5. 390 宽（旧脚本留下的窄屏核对）：无横向溢出，控件不小于 44px。
  const narrow = await open(390, 844);
  await verified(narrow, () => button(narrow, "刷新").click());
  await button(await pick(narrow, "泄露项目"), "详情").click();
  const nd = narrow.getByRole("dialog", { name: "泄露项目", exact: true });
  await nd.getByText("3 项问题").waitFor();
  await noOverflow(narrow, "390 项目详情");
  await axe(narrow, "projects-detail-390");
  await narrow.keyboard.press("Escape");
  await nd.waitFor({ state: "detached" });
  await atLeast44(button(narrow, "刷新"), "390 刷新");
  await button(narrow, "项目空间设置").click();
  await noOverflow(narrow, "390 项目空间");
  await atLeast44(button(narrow, "保存阈值"), "390 保存阈值");
  await axe(narrow, "projects-390");
  ok("390 宽无横向溢出、44px、axe 无违规");

  // 6. 只读：全过程项目文件（含 .git）逐字节不变。
  assert.deepEqual(await tree(app.paths.projects), before);
  ok("全过程未修改任何项目文件");
  assert.deepEqual(errors, []);
  ok("无页面脚本错误");
} finally {
  await browser.close();
  await app.close();
}
