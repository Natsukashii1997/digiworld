// 浏览器脚本的两条约定（#216），由本文件核对：
// 1. 测试夹具不读本机真实的 Agent 指令、规则、名册、my-skills 和日历；直接起服务的夹具都要用 isolated-host.mjs。
// 2. 浏览器脚本都在 browser-baseline.txt 里，名单里的文件都存在；不进名单的写在下面并说明原因。
import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readCockpitAgents } from "../server/cockpit-agents.mjs";
import { readCockpitRules } from "../server/cockpit-rules.mjs";
import { isolatedHost } from "./isolated-host.mjs";

const dir = import.meta.dirname;
const files = (await readdir(dir)).filter((name) => name.endsWith(".mjs"));
// 只给 node 测试用、不打开页面的夹具。
const NODE_ONLY = new Set(["model-learning-reverse-fixture.mjs", "savepoint-relay-desk-calendar-fixture.mjs"]);
const NOT_IN_BASELINE = new Map([
  ["project-catalog-live-browser.mjs", "连接正式的 5178，不在合成数据上运行"],
  // 下面四个记录已知的产品问题，现在不通过；产品修好后移进基线。
  ["cockpit-contrast-browser.mjs", "Agent 页、规则页的辅助文字对比度不足"],
  ["cockpit-narrow-browser.mjs", "Agent 页在 390、320 宽横向溢出"],
  ["narrow-fit-browser.mjs", "收藏操作条、新建便签按钮、项目空间与规则页在窄屏放不下"],
  ["notes-save-retry-browser.mjs", "随手记保存失败后当场重试存不上，由 #215 处理，合并后重跑"],
]);

test("隔离替身不读家目录里的 Agent 指令和规则；不带替身时读得到，说明这条测试有效", async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "isolated-host-")));
  const real = process.env.HOME;
  try {
    const home = join(base, "home");
    await mkdir(join(home, ".claude"), { recursive: true });
    await writeFile(join(home, ".claude", "CLAUDE.md"), "# 哨兵指令\n\n## 1. 哨兵章节\n不应出现。\n");
    process.env.HOME = home;
    assert.match(JSON.stringify(await readCockpitAgents()), /哨兵章节/);
    const host = isolatedHost(join(base, "server"));
    assert.doesNotMatch(JSON.stringify(await host.cockpitAgents()), /哨兵/);
    assert.doesNotMatch(JSON.stringify(await host.cockpitRules()), /哨兵/);
    assert.ok((await host.cockpitAgents()).agents.every((agent) => agent.instructions.state !== "ok"));
    await assert.rejects(host.calendarHelper.run(), /禁止宿主日历/);
    for (const path of [host.projectsSpace.rosterPath, host.mySkills.home]) assert.ok(path.startsWith(join(base, "server")));
  } finally {
    if (real === undefined) delete process.env.HOME; else process.env.HOME = real;
    await rm(base, { recursive: true, force: true });
  }
});

test("直接起服务的浏览器夹具和脚本都用了隔离替身", async () => {
  const missing = [];
  for (const name of files) {
    if (name.endsWith(".test.mjs") || NODE_ONLY.has(name)) continue;
    const text = await readFile(join(dir, name), "utf8");
    if (text.includes("startServer(") && !text.includes("...isolatedHost(")) missing.push(name);
  }
  assert.deepEqual(missing, [], "在 discovery 最前面展开 ...isolatedHost(<临时目录>)");
});

test("浏览器脚本都在回归基线里，基线里的文件都存在", async () => {
  const listed = (await readFile(join(dir, "browser-baseline.txt"), "utf8")).split("\n").filter((line) => line.startsWith("tests/")).map((line) => line.slice("tests/".length));
  assert.equal(new Set(listed).size, listed.length, "基线有重复行");
  assert.deepEqual(listed.filter((name) => !files.includes(name)), [], "基线里的文件不存在");
  assert.deepEqual([...NOT_IN_BASELINE.keys()].filter((name) => !files.includes(name) || listed.includes(name)), [], "例外名单过时：文件已不存在，或已经进了基线");
  // accessibility.mjs、history-capacity.mjs 这类不带 -browser 后缀、自己打开浏览器的脚本也算。
  const scripts = [];
  for (const name of files.filter((name) => !name.endsWith(".test.mjs")))
    if (name.endsWith("-browser.mjs") || (await readFile(join(dir, name), "utf8")).includes("chromium.launch(")) scripts.push(name);
  assert.deepEqual(scripts.filter((name) => !listed.includes(name) && !NOT_IN_BASELINE.has(name)), [], "加进 tests/browser-baseline.txt，或在这里写明不进基线的原因");
});
