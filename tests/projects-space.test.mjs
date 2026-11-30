// 项目空间第二版第 1 批（issue #8）：名册、CURRENT 顶节、issue 拆分、未推送数、30 天提交、聚合接口与置顶。
// 只用合成名册、合成 CURRENT、合成项目卡与注入的 gh 桩；不读真实名册、Vault、~/.claude、~/.codex 与 data/。
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseCurrentTop } from "../server/project-status.mjs";
import { parseIssues, issueBreakdown } from "../server/project-github.mjs";
import { unpushedCount } from "../server/savepoint-git.mjs";
import { parseRoster, readRoster, cardSummary, expandHome, createCardReader } from "../server/project-roster.mjs";
import { pickNext, attentionOf, matchProject, PIN_LIMIT } from "../server/projects-space.mjs";
import { projectHue, fallbackCode, PROJECT_HUES } from "../src/project-hues.js";
import { spaceFixture } from "./projects-space-fixture.mjs";
import { macOnly, VOLUME_UUID } from "./mac-only.mjs";

// ---------- CURRENT 顶节：名册里各仓库的写法（合成样例） ----------

const FORMATS = {
  // 1. 顶节标题末尾括注写日期与作者（牛马之家式）
  parenthesized: `# 当前状态\n\n更新：2026-10-23。\n\n## 首页改为 no-store（2026-10-28，Claude，用户说「一并改」；已提交 \`533cb89\`）\n\n- 时间：开工 22:50\n- 遗留：无。\n\n## 更早一节（2026-10-20，Codex）\n`,
  // 2. 头表 + 作者打头、括注里带发布编号（数码世界式）
  headTable: `# 唯一当前状态\n\n## 协作状态\n\n| 字段 | 当前值 |\n|---|---|\n| state_id | WB-1 |\n| 更新时间 | 2026-10-24 13:30 CST |\n| 当前写入者 | Claude |\n| 唯一下一步 | 从第 2 批继续 |\n\n运行中的任务必须遵循协作约定。\n\n## Claude 发布到正式 5178（wb-20261028-671，2026-10-28，回读通过）\n\n正文\n`,
  // 3. 标题不带日期，日期在标题前的“更新日期”（GitHub 快速中心式）
  preambleDate: `# 当前状态\n\n更新日期：2026-10-24（上午）。\n\n## 交接入口与本地变更\n\n用户要求由 Claude 接手。\n`,
  // 4. 日期打头的标题 + 顶节里写“下一步”（数字分身式）
  datedHeading: `# 数字分身 · 当前状态\n\n---\n\n## 2026-10-28 · 首日运行核对（已上线）\n\n- 时间：开工 09:42\n- **下一步**：10-29 巡检应只剩真实问题\n`,
  // 5. 只有头表，没有其他小节
  tableOnly: `# 状态\n\n| 字段 | 值 |\n|---|---|\n| 唯一下一步 | 合入 12 |\n| 更新时间 | 2026-09-30 |\n`,
  // 6. 没有任何二级标题
  plain: `# 记录\n\n随手写的一段话。\n`,
  // 7. 代码块里的 ## 不算标题；只放表格的一节跳过
  fenced: "# 状态\n\n```\n## 不是标题\n```\n\n## 状态表\n\n| a | b |\n|---|---|\n\n## Codex 修好登录（2026/10/27）\n\n唯一下一步：等用户验收\n",
};

test("CURRENT 顶节：七种写法都取到标题、日期、作者与下一步", () => {
  const all = Object.fromEntries(Object.entries(FORMATS).map(([k, v]) => [k, parseCurrentTop(v)]));
  // 这条只看标题、日期、作者与下一步；关键行与前几节见下一条。
  const base = (t) => t && { title: t.title, date: t.date, by: t.by, next: t.next };
  const r = Object.fromEntries(Object.entries(all).map(([k, v]) => [k, { ...v, top: base(v.top) }]));
  // 括注去掉日期与作者两段，剩下的不长就留着。
  assert.deepEqual(r.parenthesized.top, { title: "首页改为 no-store（用户说「一并改」，已提交 533cb89）", date: "2026-10-28", by: "Claude", next: "" });
  assert.equal(r.parenthesized.tableNext, null);
  assert.deepEqual(r.headTable.top, { title: "发布到正式 5178（wb-20261028-671，回读通过）", date: "2026-10-28", by: "Claude", next: "" });
  assert.deepEqual(r.headTable.tableNext, { text: "从第 2 批继续", date: "2026-10-24" });
  assert.deepEqual(r.preambleDate.top, { title: "交接入口与本地变更", date: "2026-10-24", by: "", next: "" });
  assert.deepEqual(r.datedHeading.top, { title: "首日运行核对（已上线）", date: "2026-10-28", by: "", next: "10-29 巡检应只剩真实问题" });
  assert.equal(r.tableOnly.top, null);
  assert.deepEqual(r.tableOnly.tableNext, { text: "合入 12", date: "2026-09-30" });
  assert.deepEqual(r.plain, { top: null, tableNext: null });
  assert.deepEqual(r.fenced.top, { title: "修好登录", date: "2026-10-27", by: "Codex", next: "等用户验收" });
});

test("CURRENT 顶节：取关键几行（★ 来由拆开、键名原样）、遗留与之后两节标题", () => {
  const text = `# 当前状态\n\n## 首页改 no-store（2026-10-28，Claude）\n\n- 时间：开工 22:50。★ 来由：打开黑屏，旧首页在磁盘里\n- 改了哪些文件：\`server/index.mjs\`\n- 测试：749 / 749 通过\n- 发布与回读：nm-1 回读通过\n- 遗留：截图没补\n- 下一步：等验收\n\n## 侧栏品牌标（2026-10-27，Claude）\n\n- 测试：x\n\n## 协作状态\n\n| a | b |\n\n## 更早一节（2026-10-20）\n\n## 再早一节（2026-10-19）\n`;
  const top = parseCurrentTop(text).top;
  assert.deepEqual(top.facts, [
    { k: "来由", v: "打开黑屏，旧首页在磁盘里" }, { k: "改了哪些文件", v: "server/index.mjs" },
    { k: "测试", v: "749 / 749 通过" }, { k: "发布与回读", v: "nm-1 回读通过" },
  ]);
  assert.equal(top.leftover, "截图没补");
  assert.equal(top.next, "等验收", "下一步那行不算关键行");
  assert.deepEqual(top.earlier, [{ title: "侧栏品牌标", date: "2026-10-27" }, { title: "更早一节", date: "2026-10-20" }], "跳过协作状态，只取两节");
  // 遗留写“无”不算；没有来由类的行时用标题下第一段说明
  const lead = parseCurrentTop("## 发布（2026-10-28）\n\n用户反映打开黑屏。\n\n- 测试：通过\n- 遗留：无。范围外：别的项目\n").top;
  assert.equal(lead.leftover, "");
  assert.deepEqual(lead.facts.map((f) => f.k), ["来由", "测试", "遗留"]);
  assert.equal(lead.facts[0].v, "用户反映打开黑屏。");
});

// ---------- issue 标签拆分 ----------

test("issue 只取标签名并按分流标签计数；读取失败不当成 0", () => {
  const items = parseIssues(JSON.stringify([
    { number: 3, title: "a", labels: [{ name: "ready-for-agent", color: "x" }, { name: "bug" }] },
    { number: 1, title: "b", labels: [{ name: "ready-for-agent" }] },
    { number: 2, title: "c", labels: [{ name: "ready-for-human" }] },
    { number: 4, title: "d", labels: [{ name: "needs-triage" }] },
    { number: 5, title: "e" },
  ]));
  assert.deepEqual(items[0].labels, ["ready-for-agent", "bug"]);
  assert.deepEqual(items[4].labels, []);
  assert.deepEqual(issueBreakdown({ state: "ok", items, truncated: false }),
    { open: 5, truncated: false, agent: 2, human: 1, triage: 1 });
  assert.equal(issueBreakdown({ state: "unknown" }), null);
});

test("未推送数：有上游返回数字，没有上游返回 null", async () => {
  assert.equal(await unpushedCount(async () => "12\n"), 12);
  assert.equal(await unpushedCount(async () => { throw new Error("no upstream"); }), null);
  assert.equal(await unpushedCount(async () => "oops"), null);
});

// ---------- 下一步与“要注意的一件事” ----------

test("下一步：ready-for-agent 编号最小 → ready-for-human → 顶节 → 头表 → 没写；CURRENT 比最近提交早 3 天以上标过期", () => {
  const issues = { state: "ok", items: [
    { number: 9, title: "九", url: "u9", labels: ["ready-for-agent"] },
    { number: 4, title: "四", url: "u4", labels: ["ready-for-agent"] },
    { number: 2, title: "二", url: "u2", labels: ["ready-for-human"] },
  ] };
  assert.deepEqual(pickNext({ issues }), { src: "agent", text: "#4 四", number: 4, url: "u4", from: "issue #4 · ready-for-agent", stale: false });
  assert.equal(pickNext({ issues: { state: "ok", items: issues.items.slice(2) } }).src, "human");
  const top = { next: "写测试", date: "2026-10-20" };
  assert.deepEqual(pickNext({ top, lastCommitAt: "2026-10-23T10:00:00Z" }), { src: "top", text: "写测试", from: "", date: "2026-10-20", stale: false });
  assert.equal(pickNext({ top, lastCommitAt: "2026-10-24T10:00:00Z" }).stale, true);
  const table = pickNext({ top: { next: "" }, tableNext: { text: "合入", date: "2026-10-01" }, lastCommitAt: "2026-10-28T00:00:00Z" });
  assert.equal(table.src, "table");
  assert.equal(table.from, "CURRENT 头表");
  assert.equal(table.stale, true);
  assert.deepEqual(pickNext({ issues: { state: "unknown" } }), { src: "none", text: "顶节没写下一步", from: "", stale: false });
  // 都没写：顶节遗留 → 由读数推出（推送 → 合并 PR → 分流 issue）
  assert.deepEqual(pickNext({ top: { next: "", leftover: "截图没补", date: "2026-10-28" }, lastCommitAt: "2026-10-28T00:00:00Z" }),
    { src: "leftover", text: "截图没补", from: "CURRENT 顶节「遗留」", date: "2026-10-28", stale: false });
  const why = "顶节没写「下一步：」· 由读数推出";
  assert.deepEqual(pickNext({ top: { next: "" }, unpushed: 12, prs: 1 }), { src: "derived", text: "推送 12 个本地提交", from: why, stale: false });
  assert.equal(pickNext({ unpushed: 0, prs: 2 }).text, "合并 2 个待合并 PR");
  assert.equal(pickNext({ unpushed: 0, prs: 20, prsMore: true }).text, "合并 20+ 个待合并 PR", "PR 读满上限时推出的下一步也写 20+（DWP133-P2-04）");
  assert.equal(pickNext({ unpushed: null, prs: 0, issues: { state: "ok", items: [{ number: 9, labels: ["needs-triage"] }] } }).text, "分流 1 张待分流 issue");
});

test("要注意的一件事按简报 §4.3 的优先级只取一条", () => {
  const base = { dir: "ok", github: { state: "ok", issues: { agent: 0, human: 0 }, prs: 0 }, next: { stale: false }, unpushed: 0, lastCommitAt: "2026-10-28T08:00:00Z" };
  const at = (patch) => attentionOf({ ...base, ...patch });
  assert.deepEqual(at({ dir: "missing", github: { state: "none" } }), { kind: "missing", text: "本机找不到目录", warn: true });
  assert.equal(at({ github: { state: "ok", issues: { human: 2, agent: 3 }, prs: 1 }, next: { stale: true } }).text, "待人工验收 2 张");
  assert.equal(at({ next: { stale: true }, unpushed: 40 }).kind, "stale");
  assert.deepEqual(at({ unpushed: 11 }), { kind: "unpushed", text: "未推送 11 个", warn: true });
  assert.equal(at({ unpushed: 10 }).kind, "last");
  assert.deepEqual(at({ github: { state: "ok", issues: { agent: 3, human: 0 }, prs: 2 } }), { kind: "agent", text: "待 Agent 3 张", warn: false });
  assert.equal(at({ github: { state: "ok", issues: { agent: 0, human: 0 }, prs: 2 } }).text, "PR 待合并 2 个");
  assert.deepEqual(at({ github: { state: "none" } }), { kind: "nogh", text: "没有 GitHub 远端", warn: true });
  assert.deepEqual(at({}), { kind: "last", text: "最近提交 10-28", warn: false });
  assert.equal(at({ lastCommitAt: "" }).text, "还没有提交");
});

// ---------- 名册与项目卡 ----------

test("名册：展开 ~、跳过格式不对的条目；读不到或不是 JSON 如实报告", async () => {
  const r = parseRoster(JSON.stringify({ projects: [
    { id: "a", name: "甲", path: "~/work/a", card: "10 项目/甲.md", github: "me/a" },
    { id: "a", name: "重复", path: "~/work/a2" },
    { id: "b", name: "乙", path: "relative/b", card: "../越界.md" },
    { id: "c", name: "丙", path: "/abs/c", card: "../越界.md", github: "不是仓库" },
    { name: "没 id", path: "/x" },
  ] }), { home: "/Users/tester" });
  assert.equal(r.state, "ok");
  assert.equal(r.skipped, 3);
  assert.deepEqual(r.projects, [
    { id: "a", name: "甲", path: "/Users/tester/work/a", card: "10 项目/甲.md", github: "me/a" },
    { id: "c", name: "丙", path: "/abs/c", card: "", github: "" },
  ]);
  assert.equal(parseRoster("{").state, "error");
  assert.equal(parseRoster('{"x":1}').message, "名册里没有 projects 列表");
  assert.equal(expandHome("~", "/h"), "/h");
  const dir = await mkdtemp(join(tmpdir(), "roster-"));
  try {
    const missing = await readRoster(join(dir, "none.json"));
    assert.equal(missing.state, "error");
    assert.match(missing.message, /读不到/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("项目卡摘要：取「是什么 / 目标 / 不做」三段，去掉 frontmatter 与链接语法", () => {
  const card = `---\nsensitivity: 受限\n---\n# 甲项目\n\n开头一段。\n\n## 是什么\n\n把散的东西收成 [[资产]]。\n\n## 目标和做完的样子\n\n- 能稳定复用\n- 不以入口多少论成败\n\n## 不做什么\n\n**不做**聊天工作台。\n\n## 关键决定\n\n略\n`;
  assert.deepEqual(cardSummary(card), { one: "把散的东西收成 资产。", goal: "能稳定复用；不以入口多少论成败", not: "不做聊天工作台。" });
  assert.deepEqual(cardSummary("# 乙\n\n只有一段话。\n"), { one: "只有一段话。", goal: "", not: "" });
});

test("项目卡读取：跟着已连接的 Vault 知识源只读，不看写入开关；没连 Obsidian 来源不读文件，待确认、读不到如实说明", async () => {
  let reads = 0;
  const files = { current: async (source, path) => { reads++; return { document: { content: `# x\n\n## 是什么\n\n${source.id}:${path}\n` } }; } };
  const repoOf = (sources) => ({ read: async () => ({ connections: { knowledgeSources: sources } }) });
  const none = createCardReader(repoOf([{ id: "f1", kind: "feishu", root: "feishu://space/1" }]), { files });
  assert.deepEqual(await none("10 项目/甲.md"), { state: "off" });
  assert.equal(reads, 0);
  const plain = createCardReader(repoOf([{ id: "m1", kind: "markdown", root: "/笔记" }]), { files });
  assert.deepEqual(await plain("10 项目/甲.md"), { state: "off" }, "普通 Markdown 目录不算 Vault");
  assert.equal(reads, 0);
  const on = createCardReader(repoOf([{ id: "m1", kind: "markdown", root: "/笔记" }, { id: "v1", kind: "obsidian", root: "/Vault 库" }]), { files });
  const card = await on("10 项目/甲.md");
  assert.equal(card.state, "ok");
  assert.equal(card.one, "v1:10 项目/甲.md", "优先取 Obsidian 来源");
  assert.equal(card.url, "obsidian://open?vault=Vault%20%E5%BA%93&file=10%20%E9%A1%B9%E7%9B%AE%2F%E7%94%B2");
  assert.deepEqual(await on(""), { state: "absent", message: "名册里没写项目卡" });
  const refuse = (code) => ({ current: async () => { throw Object.assign(new Error("x"), { code }); } });
  const pending = createCardReader(repoOf([{ id: "v1", kind: "obsidian", root: "/Vault 库" }]), { files: refuse("KNOWLEDGE_ROOT_IDENTITY_CHANGED") });
  assert.deepEqual(await pending("a.md"), { state: "error", url: "obsidian://open?vault=Vault%20%E5%BA%93&file=a", message: "Vault 知识源要在设置里重新确认" });
  const missing = createCardReader(repoOf([{ id: "v1", kind: "obsidian", root: "/Vault 库" }]), { files: refuse("ENOENT") });
  assert.equal((await missing("a.md")).message, "项目卡读不到");
});

test("代表色与代号：登记过的按表，没登记的按名字取两字母、按 id 稳定取色", () => {
  assert.deepEqual(projectHue({ id: "work-desk", name: "牛马之家" }), PROJECT_HUES["work-desk"]);
  const a = projectHue({ id: "new-one", name: "Foo bar" });
  assert.equal(a.code, "FO");
  assert.deepEqual(projectHue({ id: "new-one", name: "Foo bar" }), a);
  assert.match(a.hue, /^#[0-9a-f]{6}$/);
  assert.equal(fallbackCode("汽配", "carvo"), "CA");
  assert.equal(fallbackCode("汽配", "x"), "??");
});

test("名册条目按本机路径或真实路径对上已登记项目", () => {
  const projects = [{ id: "p1", localPaths: ["/real/a"] }];
  assert.equal(matchProject({ path: "/link/a" }, projects, "/real/a").id, "p1");
  assert.equal(matchProject({ path: "/real/a/" }, projects), projects[0]);
  assert.equal(matchProject({ path: "/other" }, projects), null);
});

test("名册条目先按名册 id（rosterId）对上本机登记，路径兜底只认没挂名册的记录", () => {
  const derived = { id: "roster-a", rosterId: "a", localPaths: ["/moved/a"] };
  const legacy = { id: "local-a", localPaths: ["/real/a"] };
  const other = { id: "roster-b", rosterId: "b", localPaths: ["/real/a"] };
  assert.equal(matchProject({ id: "a", path: "/real/a" }, [legacy, derived]), derived);
  assert.equal(matchProject({ id: "c", path: "/real/a" }, [other, legacy]), legacy);
  assert.equal(matchProject({ id: "c", path: "/real/a" }, [other]), null);
});

// ---------- 接口 ----------

test("GitHub 只读到一半（issue 和 PR 有一样失败）：整张面板算读取失败，下一步不拿剩下那一半去推（#132 审查 DWP133-P2-03）", macOnly(VOLUME_UUID), async () => {
  const fail = () => { throw Object.assign(new Error("HTTP 502"), { code: 1, stderr: "HTTP 502" }); };
  const app = await spaceFixture({
    roster: { projects: [] },
    gh: async (args) => {
      const repo = args[args.indexOf("--repo") + 1] || args.at(-1);
      if (args[0] === "api") return JSON.stringify({ default_branch: "main", private: true });
      if (args[0] === "pr" && args.includes("open")) return repo.includes("noprs") ? fail() : JSON.stringify([{ number: 7, title: "PR", url: "u" }]);
      if (args[0] === "issue") return repo.includes("noissues") ? fail() : JSON.stringify([{ number: 3, title: "修窄屏", url: "u3", labels: [{ name: "ready-for-agent" }] }]);
      return "[]";
    },
  });
  try {
    await writeFile(app.rosterPath, JSON.stringify({ projects: [
      { id: "noprs", name: "PR 读不到", path: app.paths.bare, github: "tester/noprs" },
      { id: "noissues", name: "issue 读不到", path: app.paths.docs, github: "tester/noissues" },
    ] }));
    const s = (await app.call("/projects-space")).body;
    const by = Object.fromEntries(s.items.map((i) => [i.id, i]));
    for (const id of ["noprs", "noissues"]) assert.equal(by[id].github.state, "error", `${id} 整张面板算读取失败`);
    assert.notEqual(by.noprs.next.src, "agent", "PR 读不到时，下一步不拿 issue 那一半去推");
    assert.doesNotMatch(by.noprs.next.text, /修窄屏/);
    assert.doesNotMatch(by.noissues.next.text, /合并/, "issue 读不到时，下一步不拿 PR 那一半去推");
    assert.deepEqual([s.totals.issues, s.totals.issuesPartial, s.totals.issuesTruncated], [0, true, false], "顶栏合计两项都算读不到");
  } finally {
    await app.close();
  }
});

test("远端以名册为准：名册没填 github 不读、名册与本机 origin 不一致读名册；issue / PR 读满上限标 20+（#132）", macOnly(VOLUME_UUID), async () => {
  const many = (n, extra = {}) => JSON.stringify(Array.from({ length: n }, (_, k) => ({ number: k + 1, title: `第 ${k + 1} 条`, labels: [], ...extra })));
  const seen = [];
  const app = await spaceFixture({
    roster: { projects: [] },
    gh: async (args) => {
      seen.push(args.join(" "));
      if (args[0] === "api") return JSON.stringify({ default_branch: "main", private: true });
      if (args[0] === "pr") return args.includes("open") ? many(20) : "[]";
      if (args[0] === "issue") return many(20);
      return "[]";
    },
  });
  try {
    // 泄露项目的 origin 是 tester/leaky（像 Hermes 本体指向官方上游），名册故意不填 github
    await writeFile(app.rosterPath, JSON.stringify({ projects: [
      // 协同项目本机 origin 是 tester/collab，名册故意登记成 tester/renamed：以名册为准（DWP133-P2-01，常浩 11-30 定）
      { id: "collab", name: "协同项目", path: app.paths.collab, github: "tester/renamed" },
      { id: "upstream", name: "上游补丁", path: app.paths.leaky },
    ] }));
    const s = (await app.call("/projects-space")).body;
    const by = Object.fromEntries(s.items.map((i) => [i.id, i]));
    assert.equal(by.upstream.github.state, "none");
    assert.equal(by.upstream.attention.kind, "nogh");
    assert.ok(!seen.some((c) => c.includes("tester/leaky")), "不该去读 origin 指向的上游仓库");
    assert.ok(seen.some((c) => c.includes("tester/renamed")), "读名册登记的仓库");
    assert.ok(!seen.some((c) => c.includes("tester/collab")), "名册和本机 origin 不一致时不跟着本机走");
    assert.equal(by.collab.github.repoKey, "tester/renamed");

    assert.equal(by.collab.github.issues.open, 20);
    assert.equal(by.collab.github.issues.truncated, true);
    assert.equal(by.collab.github.prsMore, true);
    assert.equal(attentionOf({ ...by.collab, next: { stale: false } }).text, "PR 待合并 20+ 个");
    assert.equal(s.totals.issuesPartial, false, "读满上限不算读不到");
    assert.equal(s.totals.issuesTruncated, true, "有项目读满上限时合计只是下限");
  } finally {
    await app.close();
  }
});

test("GET /api/projects-space：按名册列项目，读数、现在 / 下一步、30 天提交与要注意的事各自如实", macOnly(VOLUME_UUID), async () => {
  const app = await spaceFixture();
  try {
    const r = await app.call("/projects-space");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const s = r.body;
    assert.equal(s.roster.state, "ok");
    assert.equal(s.pinLimit, PIN_LIMIT);
    assert.equal(s.days.length, 30);
    assert.deepEqual(s.items.map((i) => i.id), ["collab", "bare", "leaky", "docs", "gone", "outside"]);
    const by = Object.fromEntries(s.items.map((i) => [i.id, i]));

    const c = by.collab;
    assert.equal(c.dir, "ok");
    assert.ok(c.projectId);
    assert.deepEqual(c.doc, { state: "ok", one: "合成一句话", goal: "合成目标", not: "合成不做", url: "obsidian://x" });
    assert.deepEqual(c.github.issues, { open: 3, truncated: false, agent: 1, human: 1, triage: 1 });
    assert.equal(c.github.prs, 1);
    assert.deepEqual(c.next, { src: "agent", text: "#3 修窄屏", number: 3, url: "https://github.com/tester/collab/issues/3", from: "issue #3 · ready-for-agent", stale: false });
    assert.equal(c.now.src, "CURRENT");
    assert.equal(c.now.title, "当前事实");
    assert.equal(c.unpushed, null, "没有上游时不当成 0");
    assert.equal(c.commits.state, "ok");
    assert.equal(c.commits.days.length, 30);
    assert.equal(c.commits.total, 1);
    assert.equal(c.lit, true);
    assert.deepEqual(c.attention, { kind: "human", text: "待人工验收 1 张", warn: true });
    assert.equal(c.skills, null, "实战默认开启，第一次读时还在后台统计");

    // 没有 CURRENT：现在取最近提交；30 天前的唯一提交不算进图
    assert.equal(by.bare.now.src, "commit");
    assert.equal(by.bare.now.title, "init");
    assert.equal(by.bare.now.why, "没有 CURRENT");
    assert.deepEqual(s.items.map((i) => i.no), [1, 2, 3, 4, 5, 6], "编号按名册顺序");
    assert.equal(by.bare.commits.total, 0);
    assert.equal(by.bare.lit, false);
    assert.equal(by.bare.github.state, "none");
    assert.equal(by.bare.attention.kind, "nogh");
    assert.equal(by.bare.next.src, "none");

    // GitHub 读取失败：标记失败，不当成 0
    assert.equal(by.leaky.github.state, "error");
    assert.equal(by.leaky.github.issues, undefined);
    // 不是 Git 仓库
    assert.equal(by.docs.commits.state, "none");
    assert.equal(by.docs.now, null);
    // 目录不存在 / 没有本机登记记录
    assert.equal(by.gone.dir, "missing");
    assert.equal(by.gone.attention.text, "本机找不到目录");
    assert.equal(by.gone.commits.state, "error");
    assert.equal(by.outside.dir, "unregistered");
    assert.equal(by.outside.projectId, null);
    assert.equal(by.outside.doc.state, "absent");

    assert.equal(s.totals.projects, 6);
    assert.equal(s.totals.issues, 3);
    assert.equal(s.totals.issuesPartial, true);
    assert.equal(s.totals.issuesTruncated, false);
    assert.equal(s.totals.skillCalls, null);
    assert.deepEqual(s.skillUsage, { state: "empty", scanning: true });
    assert.ok(!app.calls.some((a) => a.includes("--label")), "不用 --label 过滤");
    assert.ok(app.calls.some((a) => a[0] === "issue" && a.at(-1).split(",").includes("labels")));
  } finally {
    await app.close();
  }
});

test("GET /api/projects-space：名册读不到时整页只给原因；旧接口照常", async () => {
  const app = await spaceFixture();
  try {
    await rm(app.rosterPath);
    const r = await app.call("/projects-space");
    assert.equal(r.status, 200);
    assert.equal(r.body.roster.state, "error");
    assert.match(r.body.roster.message, /名册读不到/);
    assert.deepEqual(r.body.items, []);
    assert.equal(r.body.totals, null);
    assert.equal((await app.call("/project-github/panel", {})).status, 200);
    assert.equal((await app.call("/project-status/inspect", {})).status, 200);
  } finally {
    await app.close();
  }
});

test("POST /api/projects-space/pin：置顶带版本检查、最多 3 个、写后回读；没登记的项目不能置顶", macOnly(VOLUME_UUID), async () => {
  const app = await spaceFixture();
  try {
    const rev = async () => (await app.call("/workspace")).body.revision;
    const bad = await app.call("/projects-space/pin", { id: "collab", pinned: true, revision: await rev(), path: "/etc" });
    assert.equal(bad.status, 400);
    const stale = await app.call("/projects-space/pin", { id: "collab", pinned: true, revision: (await rev()) - 1 });
    assert.equal(stale.status, 409);
    assert.equal((await app.call("/projects-space/pin", { id: "nope", pinned: true, revision: await rev() })).status, 404);
    const outside = await app.call("/projects-space/pin", { id: "outside", pinned: true, revision: await rev() });
    assert.equal(outside.status, 409);
    assert.match(outside.body.error || JSON.stringify(outside.body), /没有本机登记记录/);

    for (const id of ["bare", "leaky", "docs"]) {
      const ok = await app.call("/projects-space/pin", { id, pinned: true, revision: await rev() });
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
      assert.equal(ok.body.pinned, true);
    }
    const fourth = await app.call("/projects-space/pin", { id: "collab", pinned: true, revision: await rev() });
    assert.equal(fourth.status, 409);
    assert.match(JSON.stringify(fourth.body), /最多置顶 3 个，先取消一个/);

    const off = await app.call("/projects-space/pin", { id: "bare", pinned: false, revision: await rev() });
    assert.equal(off.status, 200);
    assert.equal(off.body.pinned, false);
    const on = await app.call("/projects-space/pin", { id: "collab", pinned: true, revision: off.body.revision });
    assert.equal(on.status, 200);

    // 置顶沿用旧字段 active：世界总览读到的就是它；页面上置顶的排在最前
    const ws = (await app.call("/workspace")).body;
    assert.equal(ws.connections.projects.filter((p) => p.active === true).length, 3);
    const s = (await app.call("/projects-space")).body;
    assert.deepEqual(s.items.slice(0, 3).map((i) => i.id).sort(), ["collab", "docs", "leaky"]);
    assert.equal(s.totals.pinned, 3);
    const no = Object.fromEntries(s.items.map((i) => [i.id, i.no]));
    assert.deepEqual(no, { collab: 1, bare: 2, leaky: 3, docs: 4, gone: 5, outside: 6 }, "置顶换了顺序，名册编号不变");
    const quick = (await app.call("/projects-space?roster=1")).body;
    assert.deepEqual(quick.items.slice(0, 3).map((i) => i.id).sort(), ["collab", "docs", "leaky"], "只读名册时置顶也排在前面");
  } finally {
    await app.close();
  }
});

test("POST /api/projects-space/sync：按名册派生本机登记，派生的项目能置顶、取消，第 4 个被拒；置顶按 rosterId 对上", macOnly(VOLUME_UUID), async () => {
  const app = await spaceFixture();
  try {
    const rev = async () => (await app.call("/workspace")).body.revision;
    assert.equal((await app.call("/projects-space/sync", { revision: (await rev()) - 1 })).status, 409);
    assert.equal((await app.call("/projects-space/sync", { path: "/etc" })).status, 400);
    const before = await rev();
    const r = await app.call("/projects-space/sync", { revision: before });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.state, "updated");
    assert.equal(r.body.revision, before + 1);
    assert.deepEqual(r.body.linked, ["collab", "bare", "leaky", "docs"]);
    assert.deepEqual(r.body.added, ["gone", "outside"]);
    const again = await app.call("/projects-space/sync", {});
    assert.equal(again.body.state, "unchanged");
    assert.equal(again.body.revision, before + 1);

    const s = (await app.call("/projects-space")).body;
    const outside = s.items.find((i) => i.id === "outside");
    assert.equal(outside.projectId, "roster-outside");
    assert.notEqual(outside.dir, "unregistered");
    assert.ok(s.items.every((i) => i.attention.kind !== "unregistered"));

    for (const id of ["outside", "collab", "bare"]) {
      const ok = await app.call("/projects-space/pin", { id, pinned: true, revision: await rev() });
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
    }
    const fourth = await app.call("/projects-space/pin", { id: "docs", pinned: true, revision: await rev() });
    assert.equal(fourth.status, 409);
    assert.match(JSON.stringify(fourth.body), /最多置顶 3 个/);

    // 派生记录的路径对不上名册了（例如目录搬走），仍按 rosterId 找到同一条。
    await app.repository.updateConnections((c) => ({ ...c, projects: c.projects.map((p) => (p.rosterId === "outside" ? { ...p, localPaths: ["/fixture/elsewhere"] } : p)) }));
    const off = await app.call("/projects-space/pin", { id: "outside", pinned: false, revision: await rev() });
    assert.equal(off.status, 200, JSON.stringify(off.body));
    assert.deepEqual([off.body.projectId, off.body.pinned], ["roster-outside", false]);
    const projects = (await app.call("/workspace")).body.connections.projects;
    assert.equal(projects.find((p) => p.id === "roster-outside").active, undefined);
    assert.equal(projects.filter((p) => p.active === true).length, 2);
  } finally {
    await app.close();
  }
});

test("GET /api/projects-space?roster=1：只读名册先画卡带，不碰 gh 与项目目录", async () => {
  const app = await spaceFixture();
  try {
    const before = app.calls.length;
    const r = await app.call("/projects-space?roster=1");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.pending, true);
    assert.equal(r.body.roster.state, "ok");
    assert.deepEqual(r.body.items.map((i) => [i.id, i.no, i.pending]), [
      ["collab", 1, true], ["bare", 2, true], ["leaky", 3, true], ["docs", 4, true], ["gone", 5, true], ["outside", 6, true],
    ]);
    assert.equal(r.body.items[0].github, undefined);
    assert.equal(app.calls.length, before, "只读名册时不调 gh");
  } finally {
    await app.close();
  }
});

test("现在取最近提交时，如实说明是没有 CURRENT 还是顶节读不出", macOnly(VOLUME_UUID), async () => {
  const app = await spaceFixture();
  try {
    await writeFile(join(app.paths.leaky, "CURRENT.md"), "# 合成\n\n| 项 | 值 |\n|---|---|\n| a | 1 |\n");
    const by = Object.fromEntries((await app.call("/projects-space")).body.items.map((i) => [i.id, i]));
    assert.equal(by.leaky.now.src, "commit");
    assert.equal(by.leaky.now.why, "CURRENT 没有可读的顶节");
    assert.equal(by.bare.now.why, "没有 CURRENT");
  } finally {
    await app.close();
  }
});

test("实战默认开启：后台统计合成会话，统计完再读就有；点刷新后台重采", async () => {
  const app = await spaceFixture();
  const settled = async (was) => {
    for (let i = 0; i < 100; i++) {
      const u = (await app.call("/projects-space/skill-usage")).body;
      if (u.state === "ok" && u.at !== was) return u;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error("后台统计没完成");
  };
  try {
    const dir = join(app.dir, "sessions/claude/-synthetic");
    await mkdir(dir, { recursive: true });
    const line = (skill) => JSON.stringify({ type: "assistant", cwd: app.paths.collab, timestamp: new Date().toISOString(),
      message: { role: "assistant", content: [{ type: "tool_use", name: "Skill", input: { skill } }] } }) + "\n";
    await writeFile(join(dir, "s1.jsonl"), line("tdd"));
    const first = (await app.call("/projects-space")).body;
    assert.deepEqual(first.skillUsage, { state: "empty", scanning: true }, "第一次读不等统计，直接返回");
    const done = await settled();
    const second = (await app.call("/projects-space")).body;
    assert.deepEqual(second.skillUsage, { state: "ok", at: done.at });
    const collab = second.items.find((i) => i.id === "collab");
    assert.deepEqual(collab.skills.skills.map((x) => [x.name, x.n]), [["tdd", 1]]);
    assert.equal(second.totals.skillCalls, 1);

    await writeFile(join(dir, "s1.jsonl"), line("tdd") + line("tdd"));
    assert.equal((await app.call("/projects-space")).body.totals.skillCalls, 1, "1 小时内不点刷新就用已有统计，不重采");
    const refreshing = (await app.call("/projects-space?refresh=1")).body;
    assert.equal(refreshing.skillUsage.scanning, true, "点刷新起后台重采，这次先给旧统计");
    assert.equal(refreshing.totals.skillCalls, 1);
    await settled(done.at);
    assert.equal((await app.call("/projects-space")).body.totals.skillCalls, 2);
  } finally {
    await app.close();
  }
});
