// 旧项目页详情里的 GitHub 面板：只读 gh、缓存刷新、无权限与未登录如实写未知、没有远程不查询。
// 首页的「今日项目简报」早已撤下（5361d68），接口由 project-brief.test.mjs 核对；这里保留文件名，只留仍在用的面板。
// 旧项目页（接力口令、收件、装备）只在地址带 ?projects-v16 时挂上。
// 合成 Git 仓库在临时目录现建；gh 用本地桩脚本（见 project-brief-fixture.mjs），不调用真实 GitHub。
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, lstat } from "node:fs/promises";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import { projectBriefFixture } from "./project-brief-fixture.mjs";
import { readOnlyGhArgs } from "../server/project-github.mjs";

const output = process.env.GUIJI_TEST_RESULTS || "test-results";
await mkdir(output, { recursive: true });
const app = await projectBriefFixture();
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
      } else out[p] = `${info.mtimeMs} ${createHash("sha256").update(await readFile(p)).digest("hex")}`;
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
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const statusCard = (page, name) =>
  page.getByRole("article", { name: `项目状态卡：${name}`, exact: true });
// 读档屏只有一块：先选卡带，再打开这盘的详情，返回详情里的 GitHub 一节。
async function openGithub(page, name) {
  await page.getByRole("tab", { name: new RegExp(name) }).click();
  await button(statusCard(page, name), "详情").click();
  return page.getByRole("dialog", { name, exact: true }).getByLabel("GitHub");
}
async function closeDetail(page) {
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
}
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
async function ghCallsReadOnly() {
  const calls = await app.gh.calls();
  for (const args of calls) assert.deepEqual(readOnlyGhArgs(args), args);
  return calls;
}

try {
  // 1. 没有在推进项目：不请求 GitHub 面板，不调用 gh；首页也不读项目简报。
  const page = await open(1440);
  const requests = [];
  page.on("request", (r) => {
    if (/\/api\/(project-brief|project-github)\//.test(r.url())) requests.push(r.url());
  });
  await page.reload();
  await page.getByRole("img", { name: "在推进 0", exact: true }).waitFor();
  await page.waitForLoadState("networkidle");
  await page.goto(`${app.url}/?projects-v16#home`);
  await page.locator(".hx-mod-d").waitFor();
  await page.waitForLoadState("networkidle");
  assert.equal(await page.getByText("今日项目简报").count(), 0);
  assert.deepEqual(requests, []);
  assert.deepEqual(await app.gh.calls(), []);
  ok("没有在推进项目时不查询 GitHub，首页不读项目简报");

  // 2. 三个在推进项目：详情里的 GitHub 面板。
  for (const name of ["协同项目", "泄露项目", "无协议项目"]) await app.mark(name);
  const before = await tree(app.paths.projects);
  await page.goto(`${app.url}/?projects-v16#projects`);
  await page.reload();
  const gh = await openGithub(page, "协同项目");
  await gh.getByText("tester/collab", { exact: true }).waitFor();
  await gh.getByText("打开的 PR · 2", { exact: true }).waitFor();
  const pr7 = gh.getByRole("link", { name: "#7 状态卡返修" });
  await pr7.waitFor();
  assert.equal(await pr7.getAttribute("href"), "https://github.com/tester/collab/pull/7");
  assert.equal(await pr7.getAttribute("target"), "_blank");
  assert.match(await pr7.getAttribute("rel"), /noopener/);
  await gh.getByRole("link", { name: "#5 很早的草稿（草稿）" }).waitFor();
  await gh.getByText("最近合并 · 2", { exact: true }).waitFor();
  await gh.getByRole("link", { name: /^#6 接入停滞雷达 · / }).waitFor();
  await gh.getByText("打开的 Issue · 1", { exact: true }).waitFor();
  await gh.getByRole("link", { name: "#3 状态卡在窄屏折行" }).waitFor();
  await gh.getByText("失败", { exact: true }).waitFor();
  await gh.getByRole("link", { name: /^CI · main · / }).waitFor();
  await gh.getByText(/^更新于 .+ · 本机 gh 只读查询$/).waitFor();
  await atLeast44(pr7, "PR 链接");
  await axe(page, "projects-github-1440");
  await page.getByRole("dialog").screenshot({ path: join(output, "projects-brief-github-card.png") });
  await closeDetail(page);
  await (await openGithub(page, "泄露项目")).getByText("未知 · 没有权限或仓库不存在", { exact: false }).waitFor();
  await closeDetail(page);
  await (await openGithub(page, "无协议项目")).getByText("没有 GitHub 远程，不查询 GitHub。").waitFor();
  await closeDetail(page);
  const calls = await ghCallsReadOnly();
  assert.ok(calls.length >= 6, `gh 调用 ${calls.length} 次`);
  ok("GitHub 面板显示打开的 PR、最近合并、Issue 与默认分支 CI，无权限显示未知，无远程不查询");

  // 3. gh 未登录：点刷新后如实显示“未知”和上次成功时间，不弹错误、不要求登录。
  await app.gh.mode("auth");
  await atLeast44(button(page, "刷新"), "刷新 GitHub");
  await button(page, "刷新").click();
  const unknown = await openGithub(page, "协同项目");
  await unknown.getByText(/^未知 · gh 未登录（上次成功查询：.+）$/).waitFor();
  assert.equal(await page.getByRole("alert").count(), 0);
  assert.doesNotMatch(await page.getByRole("dialog", { name: "协同项目", exact: true }).innerText(), /请.{0,6}登录|gh auth login/);
  await unknown.screenshot({ path: join(output, "projects-brief-github-unknown.png") });
  await closeDetail(page);
  await ghCallsReadOnly();
  ok("gh 未登录时面板显示未知，不报错、不要求登录");

  // 4. 390 宽（旧脚本留下的窄屏核对）：恢复登录后重读，无横向溢出、链接不小于 44px、axe 无违规。
  await app.gh.mode("ok");
  const narrow = await open(390, 844);
  await atLeast44(button(narrow, "刷新"), "390 刷新 GitHub");
  await button(narrow, "刷新").click();
  const ng = await openGithub(narrow, "协同项目");
  await atLeast44(ng.getByRole("link", { name: "#7 状态卡返修" }), "390 PR 链接");
  await noOverflow(narrow, "390 项目空间");
  await axe(narrow, "projects-github-390");
  ok("390 宽无横向溢出、44px、axe 无违规");

  // 5. 只读：全过程不修改项目文件（含 .git）。
  assert.deepEqual(await tree(app.paths.projects), before);
  ok("全过程未修改任何项目文件");
  assert.deepEqual(errors, []);
  ok("无页面脚本错误");
} finally {
  await browser.close();
  await app.close();
}
