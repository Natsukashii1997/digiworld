// 浏览器脚本的两条约定（#216），由本文件核对：
// 1. 测试夹具不读本机真实的 Agent 指令、规则、名册、my-skills 和日历，不用本机登录的 gh，不连外网；直接起服务的夹具都要用 isolated-host.mjs。
// 2. 能单独运行的脚本（带 -browser 后缀，或没有别的文件引用）都在 browser-baseline.txt 里，名单里的文件都存在；
//    不进名单的写在下面并说明原因。
import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readCockpitAgents } from "../server/cockpit-agents.mjs";
import { readCockpitRules } from "../server/cockpit-rules.mjs";
import { isolatedHost } from "./isolated-host.mjs";
import { fixture } from "./fixture.mjs";

const dir = import.meta.dirname;
const files = (await readdir(dir)).filter((name) => name.endsWith(".mjs"));
// 只给 node 测试用、不打开页面的夹具。
const NODE_ONLY = new Set(["model-learning-reverse-fixture.mjs", "savepoint-relay-desk-calendar-fixture.mjs"]);
const NOT_IN_BASELINE = new Map([
  ["project-catalog-live-browser.mjs", "连接正式的 5178，不在合成数据上运行"],
  // 下面十三个现在不通过（其中三个只在机器忙时不通过），断言留着；产品修好后移进基线，定为不修就删掉。
  ["settings-ai-line-browser.mjs", "设置页自检「AI 接入」一行在 1440、1280 宽被截成省略号（#200 起）"],
  ["notes-selection-browser.mjs", "随手记选中一段字后，页面重绘会丢掉选区，炼入变成整条"],
  ["notes-copy-ime-browser.mjs", "中文输入未完成时点复制，偶尔冒出未捕获错误"],
  ["cockpit-contrast-browser.mjs", "Agent 页、规则页的辅助文字对比度不足"],
  ["cockpit-narrow-browser.mjs", "1280 以下：Agent 页、名册读不到时的项目空间在 390、320 宽横向溢出，修不修待定"],
  ["collection-drop-busy-browser.mjs", "个人收藏上一次收藏没收尾时再拖入一张，会被忽略且没有提示"],
  ["projects-space-swap-browser.mjs", "项目空间统计完技能使用后 15 秒内换上，机器忙、diskutil 变慢时做不到"],
  ["projects-heading-browser.mjs", "项目空间旧页去掉「在推进」标题后，存档标题从 h1 跳到 h3"],
  ["backup-wait-browser.mjs", "生成完整备份时整个本机服务停住，机器忙时一步超过 12 秒"],
  ["notes-reconnect-retry-browser.mjs", "悬浮便签资料位置不符时点重试，会把原草稿再写 2 次本机草稿区"],
  ["search-reload-browser.mjs", "每次打开搜索都重读整个主库，22 MB 时机器一忙就超过 500 毫秒"],
  ["small-controls-browser.mjs", "资产页、新建设计、随手记有小于 44×44 的控件，没有登记依据，改产品还是登记待定"],
  ["narrow-fit-browser.mjs", "1280 以下：收藏操作条、新建便签按钮、项目空间的名册读取失败提示、规则页放不下，修不修待定"],
]);

// 早就没有文件引用的旧助手，不是可以运行的脚本；新文件不要往这里加。
const UNUSED = ["agent-audit-fixture.mjs", "capability-fixture.mjs", "fake-native.mjs", "floating-notes-preview.mjs", "source-audit-fixture.mjs"];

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
    await assert.rejects(host.aihotFetch(), /禁止外网/);
    await assert.rejects(host.inspiration.worker(), /禁止外网/);
    await assert.rejects(host.githubCli(["api", "--method", "GET", "--hostname", "github.com", "repos/tester/collab"]), "没有可用的 gh");
    assert.equal((await host.repoVisibility("tester/collab")).state, "unknown");
    for (const path of [host.projectsSpace.rosterPath, host.mySkills.home]) assert.ok(path.startsWith(join(base, "server")));
  } finally {
    if (real === undefined) delete process.env.HOME; else process.env.HOME = real;
    await rm(base, { recursive: true, force: true });
  }
});

test("fixture() 起的服务不返回家目录里的 Agent 指令和规则", async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "fixture-home-")));
  const real = process.env.HOME;
  let app;
  try {
    await mkdir(join(base, ".claude"), { recursive: true });
    await writeFile(join(base, ".claude", "CLAUDE.md"), "# 哨兵指令\n\n## 1. 哨兵章节\n不应出现。\n");
    process.env.HOME = base;
    app = await fixture();
    const session = await (await fetch(`${app.url}/api/session`, { headers: { "x-workbench-client": "1" } })).json();
    for (const path of ["/api/cockpit/agents", "/api/cockpit/rules"]) {
      const response = await fetch(app.url + path, { headers: { "x-workbench-token": session.token } });
      assert.equal(response.status, 200, path);
      assert.doesNotMatch(await response.text(), /哨兵/, path);
    }
  } finally {
    if (real === undefined) delete process.env.HOME; else process.env.HOME = real;
    await app?.close();
    await rm(base, { recursive: true, force: true });
  }
});

test("直接起服务的浏览器夹具和脚本都用了隔离替身", async () => {
  const missing = [];
  for (const name of files) {
    if (name.endsWith(".test.mjs") || NODE_ONLY.has(name)) continue;
    const text = await readFile(join(dir, name), "utf8");
    // 每次 startServer 都要有一处展开在 discovery 最前面；展开在别处不起作用。
    const starts = text.match(/startServer\(/g)?.length ?? 0, isolated = text.match(/discovery:\s*\{\s*(?:\/\/[^\n]*\n\s*)*\.\.\.isolatedHost\(/g)?.length ?? 0;
    if (starts > isolated) missing.push(`${name}：起服务 ${starts} 处，隔离 ${isolated} 处`);
  }
  assert.deepEqual(missing, [], "在 discovery 最前面展开 ...isolatedHost(<临时目录>)");
});

test("浏览器脚本都在回归基线里，基线里的文件都存在", async () => {
  const listed = (await readFile(join(dir, "browser-baseline.txt"), "utf8")).split("\n").filter((line) => line.startsWith("tests/")).map((line) => line.slice("tests/".length));
  assert.equal(new Set(listed).size, listed.length, "基线有重复行");
  assert.deepEqual(listed.filter((name) => !files.includes(name)), [], "基线里的文件不存在");
  assert.deepEqual([...NOT_IN_BASELINE.keys()].filter((name) => !files.includes(name) || listed.includes(name)), [], "例外名单过时：文件已不存在，或已经进了基线");
  // accessibility.mjs、history-capacity.mjs 这类不带 -browser 后缀的靠「没有别的文件引用」认出来，不看它怎么打开浏览器。
  const texts = new Map(await Promise.all(files.map(async (name) => [name, await readFile(join(dir, name), "utf8")])));
  const used = (name) => [...texts].some(([other, text]) => other !== name && [`"./${name}"`, `'./${name}'`].some((ref) => text.includes(ref)));
  const scripts = files.filter((name) => !name.endsWith(".test.mjs") && !UNUSED.includes(name) && (name.endsWith("-browser.mjs") || !used(name)));
  assert.deepEqual(scripts.filter((name) => !listed.includes(name) && !NOT_IN_BASELINE.has(name)), [], "加进 tests/browser-baseline.txt，或在这里写明不进基线的原因");
});
