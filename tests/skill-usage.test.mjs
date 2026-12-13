// 项目空间第二版第 2 批（issue #9）：实战采集。只用临时目录里的合成会话记录与合成技能目录，
// 不读真实 ~/.claude、~/.codex；开关关着时用打桩的文件系统证明一次都没碰会话目录。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createSkillUsage, skillName, projectOf, worktreeMain, claudeSkillsInLine, codexSkillsInLine,
} from "../server/skill-usage.mjs";

const NOW = Date.parse("2026-10-29T12:00:00Z");
const DAY = 86400000;
const SECRET = "这是一段对话正文-不应出现在缓存里";

test("技能名：插件前缀合并；格式不对的丢弃", () => {
  assert.deepEqual(skillName("mattpocock-skills:tdd"), { name: "tdd", plugin: "mattpocock-skills" });
  assert.deepEqual(skillName("/grill-me"), { name: "grill-me", plugin: "" });
  assert.equal(skillName("a b"), null);
});

test("会话目录归属：项目目录、仓库内 worktree、外置 worktree 按仓库名", () => {
  const projects = [{ id: "dw", path: "/w/personal-ai-workbench" }, { id: "nm", path: "/w/work-desk" }];
  assert.equal(projectOf("/w/personal-ai-workbench", projects), "dw");
  assert.equal(projectOf("/w/personal-ai-workbench/.claude/worktrees/x", projects), "dw");
  assert.equal(projectOf("/Users/u/.codex/worktrees/ab12/work-desk/src", projects), "nm");
  assert.equal(projectOf("/w/work-desk-ui-bitmap", projects), null, "名字相近的另一目录不算");
  assert.equal(projectOf("relative/path", projects), null);
  const nested = [{ id: "outer", path: "/w/work" }, { id: "inner", path: "/w/work/agent-kit" }];
  assert.equal(projectOf("/w/work/agent-kit/src", nested), "inner", "目录嵌套时归到最深的那个");
  assert.equal(projectOf("/w/work/other", nested), "outer");
});

test("Claude 记录：Skill 工具调用与用户斜杠命令计数，内置命令不算", () => {
  const tool = { message: { role: "assistant", content: [{ type: "tool_use", name: "Skill", input: { skill: "p:tdd" } }, { type: "tool_use", name: "Bash", input: {} }] } };
  assert.deepEqual(claudeSkillsInLine(tool), [{ name: "tdd", plugin: "p" }]);
  const slash = { message: { role: "user", content: "<command-name>/grill-me</command-name> <command-name>/clear</command-name>" } };
  assert.deepEqual(claudeSkillsInLine(slash), [{ name: "grill-me", plugin: "" }]);
  const echoed = { message: { role: "assistant", content: [{ type: "text", text: "<command-name>/grill-me</command-name>" }] } };
  assert.deepEqual(claudeSkillsInLine(echoed), [], "助手消息里的命令字样不算");
});

test("Codex 记录：只认用户消息里的 $已装技能；读技能文件不算", () => {
  const installed = new Set(["tdd", "to-spec"]);
  assert.deepEqual(codexSkillsInLine({ payload: { type: "user_message", message: "用 $tdd 和 $nope，再 $to-spec" } }, installed), ["tdd", "to-spec"]);
  assert.deepEqual(codexSkillsInLine({ payload: { type: "function_call_output", output: "cat ~/.agents/skills/tdd/SKILL.md $tdd" } }, installed), []);
  assert.deepEqual(codexSkillsInLine({ payload: { type: "message", role: "user", content: [{ type: "input_text", text: "$tdd" }] } }, installed), ["tdd"]);
});

async function sessionsFixture() {
  const base = await realpath(await mkdtemp(join(tmpdir(), "skill-usage-")));
  const home = join(base, "home");
  const work = join(home, "work");
  const dw = join(work, "personal-ai-workbench"), nm = join(work, "work-desk");
  const claudeRoot = join(home, ".claude/projects"), codexRoot = join(home, ".codex/sessions");
  const skills = { "Matt Pocock": join(home, ".agents/skills"), "自建": join(home, "my-skills/skills") };
  for (const d of [dw, nm, join(claudeRoot, "-w-dw"), join(claudeRoot, "-w-old"), join(codexRoot, "2026/10/28"), skills["Matt Pocock"], skills["自建"]])
    await mkdir(d, { recursive: true });
  for (const s of ["tdd", "grill-me", "to-spec"]) await mkdir(join(skills["Matt Pocock"], s));
  await mkdir(join(skills["自建"], "kb-note"));
  const iso = (daysAgo) => new Date(NOW - daysAgo * DAY).toISOString();
  const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
  await writeFile(join(claudeRoot, "-w-dw", "s1.jsonl"), jsonl([
    { type: "user", cwd: dw, timestamp: iso(1), message: { role: "user", content: `<command-name>/grill-me</command-name> ${SECRET}` } },
    { type: "assistant", cwd: dw, timestamp: iso(1), message: { role: "assistant", content: [{ type: "tool_use", name: "Skill", input: { skill: "mattpocock-skills:tdd" } }] } },
    { type: "assistant", cwd: join(dw, ".claude/worktrees/feat"), timestamp: iso(2), message: { role: "assistant", content: [{ type: "tool_use", name: "Skill", input: { skill: "tdd" } }] } },
    { type: "user", cwd: dw, timestamp: iso(2), message: { role: "user", content: "<command-name>/clear</command-name>" } },
    { type: "assistant", cwd: dw, timestamp: iso(40), message: { role: "assistant", content: [{ type: "tool_use", name: "Skill", input: { skill: "tdd" } }] } },
    "坏行",
  ]));
  // 外置 worktree：目录名和仓库名不同，靠 .git 文件里的 gitdir 找到主仓库 work-desk
  const nmWt = join(work, "work-desk-ui-bitmap");
  await mkdir(join(nm, ".git/worktrees/work-desk-ui-bitmap"), { recursive: true });
  await mkdir(join(nmWt, "src"), { recursive: true });
  await writeFile(join(nmWt, ".git"), `gitdir: ${join(nm, ".git/worktrees/work-desk-ui-bitmap")}\n`);
  await writeFile(join(claudeRoot, "-w-dw", "s2.jsonl"), jsonl([
    { type: "user", cwd: nm, timestamp: iso(3), message: { role: "user", content: "<command-name>/kb-note</command-name>" } },
    { type: "user", cwd: join(nmWt, "src"), timestamp: iso(2), message: { role: "user", content: "<command-name>/kb-note</command-name>" } },
    { type: "user", cwd: "/somewhere/else", timestamp: iso(3), message: { role: "user", content: "<command-name>/grill-me</command-name>" } },
  ]));
  // 超过 30 天没改过的会话文件整个不读
  const old = join(claudeRoot, "-w-old", "old.jsonl");
  await writeFile(old, jsonl([{ cwd: dw, timestamp: iso(1), message: { role: "user", content: "<command-name>/grill-me</command-name>" } }]));
  await utimes(old, new Date(NOW - 45 * DAY), new Date(NOW - 45 * DAY));
  await writeFile(join(codexRoot, "2026/10/28", "rollout-1.jsonl"), jsonl([
    { timestamp: iso(1), type: "session_meta", payload: { cwd: join(home, ".codex/worktrees/ab/personal-ai-workbench") } },
    { timestamp: iso(1), type: "response_item", payload: { type: "function_call_output", output: "read skills/tdd/SKILL.md $tdd" } },
    { timestamp: iso(1), type: "event_msg", payload: { type: "user_message", message: `请按 $to-spec 写 ${SECRET}` } },
  ]));
  const roster = async () => ({ state: "ok", projects: [{ id: "personal-ai-workbench", path: dw }, { id: "work-desk", path: nm }] });
  return { base, home, claudeRoot, codexRoot, skills, roster, data: join(base, "data"), nm, nmWt };
}

test("开关关着：read 只回未开启，refresh 拒绝；全程不碰会话与技能目录", async () => {
  const f = await sessionsFixture();
  try {
    await mkdir(f.data);
    const touched = [];
    const spy = new Proxy(fs, { get: (t, k) => typeof t[k] === "function" ? (...a) => { touched.push([k, String(a[0])]); return t[k](...a); } : t[k] });
    let opened = 0;
    const usage = createSkillUsage({
      directory: f.data, clock: () => NOW, enabled: async () => false, roster: f.roster, filesystem: spy,
      lines: () => { opened++; return [][Symbol.iterator](); },
      home: f.home, claudeRoot: f.claudeRoot, codexRoot: f.codexRoot, skillDirs: f.skills,
    });
    assert.deepEqual(await usage.read(), { state: "off" });
    await assert.rejects(usage.refresh(), (e) => e.status === 409 && /未开启/.test(e.message));
    assert.deepEqual(touched, []);
    assert.equal(opened, 0);
    await assert.rejects(readFile(join(f.data, "skill-usage.json")), { code: "ENOENT" });
  } finally {
    await rm(f.base, { recursive: true, force: true });
  }
});

test("正式入口默认打开实战；模块本身默认关（测试里起的服务不碰真实会话目录）", async () => {
  const entry = await readFile(new URL("../server/index.mjs", import.meta.url), "utf8");
  assert.match(entry, /skillUsage: \{ enabled: async \(\) => true \}/);
  const f = await sessionsFixture();
  try {
    await mkdir(f.data);
    const usage = createSkillUsage({ directory: f.data, clock: () => NOW, roster: f.roster,
      home: f.home, claudeRoot: f.claudeRoot, codexRoot: f.codexRoot, skillDirs: f.skills });
    assert.deepEqual(await usage.read(), { state: "off" });
  } finally {
    await rm(f.base, { recursive: true, force: true });
  }
});

test("开关开着：按项目统计次数、最近日期、会话数与来源；Codex 点名单列；缓存里没有正文与路径", async () => {
  const f = await sessionsFixture();
  try {
    await mkdir(f.data);
    const usage = createSkillUsage({
      directory: f.data, clock: () => NOW, enabled: async () => true, roster: f.roster,
      home: f.home, claudeRoot: f.claudeRoot, codexRoot: f.codexRoot, skillDirs: f.skills,
    });
    assert.deepEqual(await usage.read(), { state: "empty" });
    await assert.rejects(usage.refresh({ path: "/etc" }), /不接受参数/);
    const r = await usage.refresh();
    assert.equal(r.state, "ok");
    const dw = r.projects["personal-ai-workbench"], nm = r.projects["work-desk"];
    assert.deepEqual(dw.skills, [
      { name: "tdd", src: "mattpocock-skills", n: 2, last: "2026-10-28" },
      { name: "grill-me", src: "Matt Pocock", n: 1, last: "2026-10-28" },
    ]);
    assert.equal(dw.calls, 3);
    assert.equal(dw.sessions, 1);
    assert.deepEqual(dw.codex, [{ name: "to-spec", n: 1, last: "2026-10-28" }]);
    assert.deepEqual(nm.skills, [{ name: "kb-note", src: "自建", n: 2, last: "2026-10-27" }], "外置 worktree 的会话也归到 work-desk");
    assert.equal(nm.sessions, 1);

    const raw = await readFile(join(f.data, "skill-usage.json"), "utf8");
    assert.doesNotMatch(raw, new RegExp(SECRET));
    assert.doesNotMatch(raw, /\.jsonl|\/home\/|\.claude|\.codex|cwd|content|message/);
    const saved = JSON.parse(raw);
    assert.deepEqual(Object.keys(saved).sort(), ["at", "days", "projects", "schema"]);
    for (const p of Object.values(saved.projects)) {
      assert.deepEqual(Object.keys(p).sort(), ["calls", "codex", "sessions", "skills"]);
      for (const s of p.skills) assert.deepEqual(Object.keys(s).sort(), ["last", "n", "name", "src"]);
    }
    assert.equal((await usage.read()).state, "ok");
  } finally {
    await rm(f.base, { recursive: true, force: true });
  }
});

test("worktreeMain：外置 worktree 找到主仓库；主仓库本身、普通目录、不存在的目录都返回 null", async () => {
  const f = await sessionsFixture();
  try {
    assert.equal(await worktreeMain(join(f.nmWt, "src")), f.nm);
    assert.equal(await worktreeMain(f.nmWt), f.nm);
    assert.equal(await worktreeMain(f.nm), null, "主仓库的 .git 是目录");
    assert.equal(await worktreeMain(join(f.base, "不存在/子目录")), null);
    assert.equal(await worktreeMain("relative/path"), null);
    // gitdir 写相对路径也认
    const rel = join(f.base, "rel-wt");
    await mkdir(rel);
    await writeFile(join(rel, ".git"), "gitdir: ../home/work/work-desk/.git/worktrees/rel-wt\n");
    assert.equal(await worktreeMain(rel), f.nm);
    // gitdir 不是 worktrees 形状（例如子模块）不算
    const sub = join(f.base, "submodule");
    await mkdir(sub);
    await writeFile(join(sub, ".git"), "gitdir: ../home/work/work-desk/.git/modules/sub\n");
    assert.equal(await worktreeMain(sub), null);
  } finally {
    await rm(f.base, { recursive: true, force: true });
  }
});

// #174：增量读取。每个用例都拿「同一时刻新建一个实例整份读」的结果做对照，再看第二次只读了新增部分。
function countingFs() {
  const stats = { read: 0, opened: [] };
  const filesystem = new Proxy(fs, {
    get(target, key) {
      if (key !== "open") return target[key];
      return async (path, ...rest) => {
        stats.opened.push(String(path));
        const handle = await target.open(path, ...rest);
        return new Proxy(handle, {
          get(h, k) {
            if (k !== "read") return typeof h[k] === "function" ? h[k].bind(h) : h[k];
            return async (...a) => { const r = await h.read(...a); stats.read += r.bytesRead; return r; };
          },
        });
      };
    },
  });
  return { filesystem, stats };
}

async function incrementalFixture(t) {
  const f = await sessionsFixture();
  t.after(() => rm(f.base, { recursive: true, force: true }));
  await mkdir(f.data);
  const { filesystem, stats } = countingFs();
  let roster = f.roster;
  const options = (extra = {}) => ({ clock: () => NOW, enabled: async () => true, roster: () => roster(),
    home: f.home, claudeRoot: f.claudeRoot, codexRoot: f.codexRoot, skillDirs: f.skills, ...extra });
  const usage = createSkillUsage({ directory: f.data, filesystem, ...options() });
  // 对照：新建实例，从零整份读。
  const fresh = async () => {
    const dir = await mkdtemp(join(f.base, "fresh-"));
    return (await createSkillUsage({ directory: dir, ...options() }).refresh()).projects;
  };
  const s1 = join(f.claudeRoot, "-w-dw", "s1.jsonl");
  const iso = (daysAgo) => new Date(NOW - daysAgo * DAY).toISOString();
  const skillLine = (cwd, skill, daysAgo = 1) => JSON.stringify({ type: "assistant", cwd, timestamp: iso(daysAgo),
    message: { role: "assistant", content: [{ type: "tool_use", name: "Skill", input: { skill } }] } }) + "\n";
  return { f, usage, stats, fresh, s1, skillLine, iso, setRoster: (r) => { roster = r; } };
}

test("增量：文件没变时第二次只读核对用的两小段（每个文件不超过 512 字节），结果与整份读一致", async (t) => {
  const x = await incrementalFixture(t);
  const first = await x.usage.refresh();
  assert.ok(x.stats.read > 0);
  x.stats.read = 0;
  x.stats.opened.length = 0;
  const second = await x.usage.refresh();
  assert.ok(x.stats.read <= x.stats.opened.length * 512, `读了 ${x.stats.read} 字节，打开 ${x.stats.opened.length} 个文件`);
  assert.deepEqual(second.projects, first.projects);
  assert.deepEqual(second.projects, await x.fresh());
});

test("增量：追加的记录只读新增部分，计数与整份读一致", async (t) => {
  const x = await incrementalFixture(t);
  await x.usage.refresh();
  const before = (await fs.stat(x.s1)).size;
  const added = x.skillLine(x.f.nm, "tdd") + x.skillLine(x.f.nm, "kb-note", 2);
  await fs.appendFile(x.s1, added);
  x.stats.read = 0;
  x.stats.opened.length = 0;
  const r = await x.usage.refresh();
  // 除了新增部分，每个打开的文件只多读开头和读到处之前各一小段用来核对（读前、读后各一次，各不超过 256 字节）。
  assert.ok(x.stats.read <= Buffer.byteLength(added) + x.stats.opened.length * 4 * 256, `读了 ${x.stats.read} 字节`);
  let whole = 0;
  for (const path of new Set(x.stats.opened)) whole += (await fs.stat(path)).size;
  assert.ok(x.stats.read < whole, `读了 ${x.stats.read} 字节，打开的文件合计 ${whole} 字节`);
  assert.deepEqual(r.projects, await x.fresh());
  assert.equal(r.projects["work-desk"].skills.find((s) => s.name === "tdd").n, 1);
});

test("增量：末尾没换行的半行先暂记，补齐后不重复计数", async (t) => {
  const x = await incrementalFixture(t);
  await x.usage.refresh();
  const line = x.skillLine(x.f.nm, "to-spec");
  await fs.appendFile(x.s1, line.slice(0, -1));
  const partial = await x.usage.refresh();
  assert.equal(partial.projects["work-desk"].skills.find((s) => s.name === "to-spec").n, 1, "完整但没换行的一行照算");
  assert.deepEqual(partial.projects, await x.fresh());
  await fs.appendFile(x.s1, "\n" + x.skillLine(x.f.nm, "to-spec").slice(0, 40));
  const done = await x.usage.refresh();
  assert.equal(done.projects["work-desk"].skills.find((s) => s.name === "to-spec").n, 1, "补上换行后仍是 1 次，写了一半的下一行不算");
  assert.deepEqual(done.projects, await x.fresh());
});

test("增量：文件被截短、开头被改写、读到处之前被改写，都整份重读", async (t) => {
  const x = await incrementalFixture(t);
  await x.usage.refresh();
  const original = await readFile(x.s1, "utf8");
  // 截短：只留第一行
  await writeFile(x.s1, original.split("\n")[0] + "\n");
  assert.deepEqual((await x.usage.refresh()).projects, await x.fresh());
  // 改写开头、长度变长：换成别的内容
  await writeFile(x.s1, x.skillLine(x.f.nm, "grill-me") + original);
  assert.deepEqual((await x.usage.refresh()).projects, await x.fresh());
  // 开头不变、读到处之前改了一个技能名（长度不变），再追加一行
  await writeFile(x.s1, x.skillLine(x.f.nm, "grill-me").repeat(4) + x.skillLine(x.f.nm, "tdd"));
  assert.equal((await x.usage.refresh()).projects["work-desk"].skills.find((s) => s.name === "tdd").n, 1);
  const now = await readFile(x.s1, "utf8");
  await writeFile(x.s1, now.replace('"skill":"tdd"', '"skill":"tdx"') + x.skillLine(x.f.nm, "kb-note"));
  const swapped = await x.usage.refresh();
  assert.deepEqual(swapped.projects, await x.fresh());
  assert.equal(swapped.projects["work-desk"].skills.some((s) => s.name === "tdd"), false, "改掉的那条不再算");
  // 只改开头 256 字节里的技能名（长度不变），读到处之前那一段没变。改在文件中段、两处核对之外的，发现不了（只追加的前提，见实现注释）。
  const early = JSON.stringify({ message: { role: "assistant", content: [{ type: "tool_use", name: "Skill", input: { skill: "tdd" } }] }, cwd: x.f.nm, timestamp: x.iso(1) }) + "\n";
  assert.ok(early.indexOf('"skill":"tdd"') < 200);
  await writeFile(x.s1, early + x.skillLine(x.f.nm, "grill-me").repeat(4));
  await x.usage.refresh();
  const head = await readFile(x.s1, "utf8");
  await writeFile(x.s1, head.replace('"skill":"tdd"', '"skill":"tdx"') + x.skillLine(x.f.nm, "kb-note"));
  const headSwapped = await x.usage.refresh();
  assert.deepEqual(headSwapped.projects, await x.fresh());
  assert.equal(headSwapped.projects["work-desk"].skills.some((s) => s.name === "tdd"), false, "开头改掉的那条不再算");
});

test("增量：文件出了 30 天窗口或被删掉，计数随之去掉", async (t) => {
  const x = await incrementalFixture(t);
  await x.usage.refresh();
  await utimes(x.s1, new Date(NOW - 45 * DAY), new Date(NOW - 45 * DAY));
  const aged = await x.usage.refresh();
  assert.deepEqual(aged.projects, await x.fresh());
  assert.deepEqual(aged.projects["personal-ai-workbench"].skills, []);
  await rm(join(x.f.claudeRoot, "-w-dw", "s2.jsonl"));
  const removed = await x.usage.refresh();
  assert.deepEqual(removed.projects, await x.fresh());
  assert.deepEqual(removed.projects["work-desk"].skills, []);
});

test("增量：名册改了，已读的记录按新名册重新归属；之前跳过的 Codex 会话接着读", async (t) => {
  const x = await incrementalFixture(t);
  const dw = join(x.f.home, "work/personal-ai-workbench");
  x.setRoster(async () => ({ state: "ok", projects: [{ id: "work-desk", path: x.f.nm }] }));
  const narrow = await x.usage.refresh();
  assert.deepEqual(narrow.projects, await x.fresh());
  assert.equal(narrow.projects["personal-ai-workbench"], undefined);
  x.setRoster(async () => ({ state: "ok", projects: [{ id: "personal-ai-workbench", path: dw }, { id: "work-desk", path: x.f.nm }] }));
  const wide = await x.usage.refresh();
  assert.deepEqual(wide.projects, await x.fresh());
  assert.deepEqual(wide.projects["personal-ai-workbench"].codex, [{ name: "to-spec", n: 1, last: "2026-10-28" }], "Codex 会话第一行之后的点名补读到了");
});

test("增量：新装的技能，旧记录里的 Codex 点名和来源也按新装的算", async (t) => {
  const x = await incrementalFixture(t);
  const rollout = join(x.f.codexRoot, "2026/10/28", "rollout-1.jsonl");
  await fs.appendFile(rollout, JSON.stringify({ timestamp: x.iso(1), type: "event_msg", payload: { type: "user_message", message: "再用 $new-skill" } }) + "\n");
  const before = await x.usage.refresh();
  assert.equal(before.projects["personal-ai-workbench"].codex.some((c) => c.name === "new-skill"), false);
  await mkdir(join(x.f.skills["自建"], "new-skill"));
  const after = await x.usage.refresh();
  assert.deepEqual(after.projects, await x.fresh());
  assert.deepEqual(after.projects["personal-ai-workbench"].codex.find((c) => c.name === "new-skill"), { name: "new-skill", n: 1, last: "2026-10-28" });
});

test("增量：读完新增部分后出错，不留半截进度，下次整份重读", async (t) => {
  const x = await incrementalFixture(t);
  let failAt = 0, reads = 0;
  const broken = new Proxy(fs, { get: (target, key) => key !== "open" ? target[key] : async (path, ...rest) => {
    const handle = await target.open(path, ...rest);
    if (!String(path).endsWith("s1.jsonl")) return handle;
    return new Proxy(handle, { get: (h, k) => k !== "read" ? (typeof h[k] === "function" ? h[k].bind(h) : h[k])
      : async (...a) => { if (failAt && ++reads === failAt) throw Object.assign(new Error("读失败"), { code: "EIO" }); return h.read(...a); } });
  } });
  const dir = await mkdtemp(join(x.f.base, "broken-"));
  const usage = createSkillUsage({ directory: dir, filesystem: broken, clock: () => NOW, enabled: async () => true, roster: x.f.roster,
    home: x.f.home, claudeRoot: x.f.claudeRoot, codexRoot: x.f.codexRoot, skillDirs: x.f.skills });
  await usage.refresh();
  await fs.appendFile(x.s1, x.skillLine(x.f.nm, "tdd"));
  // 第 1、2 次读是核对开头和读到处之前，第 3 次读新增部分，第 4 次（记新的核对段）失败。
  failAt = 4;
  await assert.rejects(usage.refresh(), /读失败/);
  failAt = 0;
  const r = await usage.refresh();
  assert.deepEqual(r.projects, await x.fresh());
  assert.equal(r.projects["work-desk"].skills.find((s) => s.name === "tdd").n, 1, "新增那条只算一次");
});

test("增量：大小和修改时间都没变的改写（DW174-P1-01），开头或读到处之前变了也能发现", async (t) => {
  const x = await incrementalFixture(t);
  const early = (skill) => JSON.stringify({ message: { role: "assistant", content: [{ type: "tool_use", name: "Skill", input: { skill } }] }, cwd: x.f.nm, timestamp: x.iso(1) }) + "\n";
  const body = x.skillLine(x.f.nm, "grill-me").repeat(4);
  // 修改时间统一设成整秒，改回去时才能一模一样（utimes 会丢掉不足一毫秒的部分）
  const when = new Date(Math.floor((NOW - DAY) / 1000) * 1000);
  await writeFile(x.s1, early("tdd") + body + x.skillLine(x.f.nm, "kb-note"));
  await utimes(x.s1, when, when);
  const keep = await fs.stat(x.s1);
  assert.equal((await x.usage.refresh()).projects["work-desk"].skills.find((s) => s.name === "tdd").n, 1);
  // 开头那条改名（长度不变），再把修改时间改回原样
  await writeFile(x.s1, early("tdx") + body + x.skillLine(x.f.nm, "kb-note"));
  await utimes(x.s1, when, when);
  assert.equal((await fs.stat(x.s1)).size, keep.size);
  assert.equal((await fs.stat(x.s1)).mtimeMs, keep.mtimeMs);
  const head = await x.usage.refresh();
  assert.deepEqual(head.projects, await x.fresh());
  assert.equal(head.projects["work-desk"].skills.some((s) => s.name === "tdd"), false, "开头改掉的那条不再算");
  // 最后一条改名（在读到处之前那段里），同样保持大小和修改时间
  await writeFile(x.s1, early("tdx") + body + x.skillLine(x.f.nm, "kb-nxte"));
  await utimes(x.s1, when, when);
  assert.equal((await fs.stat(x.s1)).mtimeMs, keep.mtimeMs);
  const tail = await x.usage.refresh();
  assert.deepEqual(tail.projects, await x.fresh());
  // 夹具另一个文件里还有两条 kb-note：改掉末尾这条后从 3 次变 2 次
  assert.equal(tail.projects["work-desk"].skills.find((s) => s.name === "kb-note").n, 2, "末尾改掉的那条不再算");
  assert.equal(tail.projects["work-desk"].skills.find((s) => s.name === "kb-nxte").n, 1);
});

test("增量：同一路径换成另一个文件（大小、修改时间都一样），整份重读", async (t) => {
  const x = await incrementalFixture(t);
  const line = (skill) => x.skillLine(x.f.nm, skill);
  // 两份文件除了中段一个技能名，其余逐字相同、长度相同：只靠两处核对发现不了，要靠认出换了文件
  const pad = line("grill-me").repeat(6);
  const when = new Date(Math.floor((NOW - DAY) / 1000) * 1000);
  await writeFile(x.s1, pad + line("tdd") + pad);
  await utimes(x.s1, when, when);
  const keep = await fs.stat(x.s1);
  assert.equal((await x.usage.refresh()).projects["work-desk"].skills.find((s) => s.name === "tdd").n, 1);
  const next = x.s1 + ".new";
  await writeFile(next, pad + line("tdx") + pad);
  await utimes(next, when, when);
  await fs.rename(next, x.s1);
  const swapped = await fs.stat(x.s1);
  assert.equal(swapped.size, keep.size);
  assert.equal(swapped.mtimeMs, keep.mtimeMs);
  assert.notEqual(swapped.ino, keep.ino);
  const r = await x.usage.refresh();
  assert.deepEqual(r.projects, await x.fresh());
  assert.equal(r.projects["work-desk"].skills.some((s) => s.name === "tdd"), false);
});

test("增量：停在第一行的 Codex 会话（归不到名册项目），同一路径换成能归上的会话，重新判断归属并统计（DW174-P1-01 第 2 轮）", async (t) => {
  const x = await incrementalFixture(t);
  const other = join(x.f.codexRoot, "2026/10/28", "rollout-other.jsonl");
  const meta = (cwd) => JSON.stringify({ timestamp: x.iso(1), type: "session_meta", payload: { cwd } }) + "\n";
  const ask = (skill) => JSON.stringify({ timestamp: x.iso(1), type: "event_msg", payload: { type: "user_message", message: "用 $" + skill } }) + "\n";
  const when = new Date(Math.floor((NOW - DAY) / 1000) * 1000);
  // 两份内容末尾用空格补到一样长（空格那半行解析不了，不计数），换文件时大小和修改时间都不变
  const rawOutside = meta("/somewhere/else") + ask("tdd"), rawInside = meta(x.f.nm) + ask("tdd");
  const width = Math.max(Buffer.byteLength(rawOutside), Buffer.byteLength(rawInside));
  const fill = (text) => text + " ".repeat(width - Buffer.byteLength(text));
  const outside = fill(rawOutside), inside = fill(rawInside);
  // 第一行的会话目录不在名册里：只读第一行就停
  await writeFile(other, outside);
  await utimes(other, when, when);
  const before = await fs.stat(other);
  const first = await x.usage.refresh();
  assert.equal(first.projects["work-desk"].codex.some((c) => c.name === "tdd"), false);
  // ① 换成另一个文件（inode 不同），第一行归到 work-desk
  const next = other + ".new";
  await writeFile(next, inside);
  await utimes(next, when, when);
  await fs.rename(next, other);
  const after = await fs.stat(other);
  assert.equal(after.size, before.size, "大小不变");
  assert.equal(after.mtimeMs, before.mtimeMs, "修改时间不变");
  assert.notEqual(after.ino, before.ino, "换了文件");
  const swapped = await x.usage.refresh();
  assert.deepEqual(swapped.projects, await x.fresh());
  assert.deepEqual(swapped.projects["work-desk"].codex, [{ name: "tdd", n: 1, last: "2026-10-28" }]);
  // ② 同一个文件就地改写（inode 不变）：第一行换回名册外的目录，统计随之去掉
  await writeFile(other, outside);
  const back = await x.usage.refresh();
  assert.deepEqual(back.projects, await x.fresh());
  assert.equal(back.projects["work-desk"].codex.some((c) => c.name === "tdd"), false);
  // ③ 再就地改写成归到 work-desk 的会话：之前停在第一行，现在要重新判断归属
  await writeFile(other, meta(x.f.nm) + ask("grill-me") + ask("tdd"));
  const again = await x.usage.refresh();
  assert.deepEqual(again.projects, await x.fresh());
  assert.deepEqual(again.projects["work-desk"].codex.map((c) => c.name).sort(), ["grill-me", "tdd"]);
});
