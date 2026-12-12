// #170 现状测试的装配：把 fixtures/savepoint-relay-desk-calendar/records.json 装进新的临时目录，起真实 HTTP 服务。
// 存档点：合成项目目录（含 .git）原样写回，只按新目录重新绑定目录身份（主库登记与操作记录里的 identity）；
// 项目桌：主库经 updateProjectDesk 原样装入；接力会话：合成 home，注入真实 createRelaySessions；日历：只用小助手桩。
// collect() 取各家族留下动作的完整返回，路径、会话编号、文件指纹换成固定写法，供快照逐字段比较。
import { mkdtemp, mkdir, writeFile, chmod, realpath, rm, utimes } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { startServer } from "../server/http.mjs";
import { openRepository } from "../server/repository.mjs";
import { projectDirectory } from "../server/project-context.mjs";
import { createSavepointGit } from "../server/savepoint-git.mjs";
import { createRelaySessions } from "../server/relay-sessions.mjs";

export const RECORDS = (await import("./fixtures/savepoint-relay-desk-calendar/records.json", { with: { type: "json" } })).default;
export const CLOCK = Date.parse("2026-12-12T08:00:00.000Z");
export const PAGE = "fixture-page-00000170";
const identity = ["-c", "user.name=合成测试", "-c", "user.email=fixture@example.invalid"];
const sha = (text) => createHash("sha256").update(text).digest("hex");

async function tempBase(prefix) {
  return realpath(await mkdtemp(join(tmpdir(), prefix)));
}
async function writeData(directory, files, swap = (t) => t) {
  for (const [path, text] of Object.entries(files)) {
    const folder = join(directory, dirname(path));
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await chmod(folder, 0o700);
    await writeFile(join(directory, path), swap(text), { mode: 0o600 });
    await chmod(join(directory, path), 0o600);
  }
}

// 服务只接测试替身：日历桩、合成接力会话、合成名册位置；不碰宿主日历、真实会话和名册。
async function serve(directory, discovery = {}) {
  const app = await startServer({
    directory, port: 0, clock: () => CLOCK, staticRoot: join(import.meta.dirname, "../dist"),
    discovery: {
      calendarHelper: { platform: "linux", run: async () => { throw new Error("合成测试禁止宿主日历"); } },
      projectsSpace: { rosterPath: join(directory, "no-roster.json") },
      mySkills: { home: join(directory, "fake-home"), git: async () => null },
      ...discovery,
    },
  });
  const { token } = await (await fetch(`${app.url}/api/session`, { headers: { "X-Workbench-Client": "1" } })).json();
  const request = async (path, body, { method = body === undefined ? "GET" : "POST", auth = true } = {}) => {
    const response = await fetch(`${app.url}/api${path}`, {
      method,
      headers: { ...(auth ? { "X-Workbench-Token": token } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  return { app, request };
}

// ---------- 存档点 ----------
export const CLOUD = {
  commits: [
    { sha: "c".repeat(40), commit: { message: "WB-20261120-4 · 合成云端提交\n\n正文", committer: { date: "2026-11-20T02:00:00Z" } } },
    { sha: "d".repeat(40), commit: { message: "合成云端更早提交", committer: { date: "2026-11-19T02:00:00Z" } } },
  ],
  tags: [{ name: "v1.0", commit: { sha: "c".repeat(40) } }],
  detail: { sha: "c".repeat(40), commit: { message: "WB-20261120-4 · 合成云端提交", committer: { date: "2026-11-20T02:00:00Z" } },
    files: [{ filename: "src/app.js", status: "modified", additions: 3, deletions: 1 }, { filename: "docs/new.md", status: "added", additions: 5, deletions: 0 }] },
};
const gh = async (args) => {
  const endpoint = args.at(-1).replace("repos/synthetic-owner/cloud-repo/", "");
  if (endpoint === "commits?per_page=20&page=1") return JSON.stringify(CLOUD.commits);
  if (endpoint === "tags?per_page=100") return JSON.stringify(CLOUD.tags);
  if (endpoint === `commits/${"c".repeat(40)}`) return JSON.stringify(CLOUD.detail);
  throw new Error("合成 gh 桩没有这个接口：" + endpoint);
};

export const savepointRun = createSavepointGit({ identity, globalConfig: "/dev/null" });

// 只装数据、不起服务：返回临时目录和数据目录，主库已关闭，调用方自己打开。
export async function installSavepoints() {
  const base = await tempBase("guiji-170-savepoints-");
  const swap = (text) => text.replaceAll("<BASE>", base);
  const { savepoints } = RECORDS;
  for (const [path, { mode, base64 }] of Object.entries(savepoints.tree)) {
    const full = join(base, "projects", path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, Buffer.from(base64, "base64"));
    await chmod(full, mode);
  }
  // 目录身份随新目录变化：主库登记换新 identity，操作记录换新 stamp，其余字段原样。
  const state = JSON.parse(swap(JSON.stringify(savepoints.state)));
  const stamps = new Map();
  for (const project of state.connections.projects)
    for (const location of project.locations) {
      const dir = await projectDirectory(state.connections.roots, location.path);
      location.identity = dir.identity;
      stamps.set(location.path, dir.stamp);
    }
  const dataFiles = {};
  for (const [path, text] of Object.entries(savepoints.dataFiles)) {
    const row = JSON.parse(swap(text));
    if (path.startsWith("savepoint-operations/") && !path.endsWith(".receipt.json")) row.identity = stamps.get(row.root);
    dataFiles[path] = JSON.stringify(row);
  }
  const directory = join(base, "data");
  const repository = await openRepository(directory);
  const { connections, revision: _revision, ...rest } = state;
  await repository.write(rest, { initialize: true });
  await repository.updateConnections(() => connections);
  await repository.close();
  await writeData(directory, dataFiles);
  return { base, directory };
}

export async function savepointServer() {
  const { base, directory } = await installSavepoints();
  const { app, request } = await serve(directory, { savepoints: { run: savepointRun, gh } });
  const normalize = (value) => JSON.parse(JSON.stringify(value).replaceAll(base, "<BASE>")
    .replace(/"fingerprint":"[a-f0-9]{64}"/g, '"fingerprint":"<FINGERPRINT>"'));
  return { base, request, normalize, close: async () => { await app.close(); await rm(base, { recursive: true, force: true }); } };
}

// ---------- 项目桌 ----------
export async function deskServer() {
  const base = await tempBase("guiji-170-desk-");
  const directory = join(base, "data");
  const repository = await openRepository(directory);
  const { projectDesk, connections, revision: _revision, ...rest } = RECORDS.desk.state;
  await repository.write(rest, { initialize: true });
  await repository.updateConnections(() => connections);
  // 项目桌只能经专用操作写入（普通保存和备份合并都不改它）：用主库现役的 updateProjectDesk 原样装入。
  await repository.updateProjectDesk(() => projectDesk);
  await repository.close();
  const { app, request } = await serve(directory);
  return { base, directory, request, close: async () => { await app.close(); await rm(base, { recursive: true, force: true }); } };
}

// ---------- 接力会话 ----------
export async function relayServer() {
  const base = await tempBase("guiji-170-relay-");
  const home = join(base, "home");
  for (const [path, text] of Object.entries(RECORDS.relayHome)) {
    await mkdir(dirname(join(home, path)), { recursive: true });
    await writeFile(join(home, path), text);
    await utimes(join(home, path), new Date("2026-12-10T04:00:00.000Z"), new Date("2026-12-10T04:00:00.000Z"));
  }
  const app = join(base, "apps/Hermes.app");
  await mkdir(join(app, "Contents"), { recursive: true });
  const opened = [];
  const agents = [
    { id: "hermes", name: "Hermes", status: "detected", programs: [{ kind: "App", path: app }] },
    { id: "codex", name: "Codex", status: "detected", programs: [{ kind: "CLI", path: "/fixture/bin/codex" }] },
  ];
  const relaySessions = createRelaySessions({
    home, clock: () => new Date(CLOCK), getAgents: async () => agents,
    openApplication: async (path) => { opened.push(path); },
  });
  const directory = join(base, "data");
  const { app: server, request } = await serve(directory, { relaySessions });
  const ids = Object.fromEntries(Object.keys(RECORDS.relayHome).map((path) => [
    path, sha(`${path.startsWith(".codex/") ? "codex" : "claude-code"}\0${join(home, path)}`)]));
  const normalize = (value) => {
    let text = JSON.stringify(value).replaceAll(base, "<BASE>");
    for (const [path, id] of Object.entries(ids)) text = text.replaceAll(id, `<ID:${path}>`).replaceAll(id.slice(0, 12), `<ID12:${path}>`);
    return JSON.parse(text);
  };
  return { base, ids, opened, request, normalize, close: async () => { relaySessions.dispose(); await server.close(); await rm(base, { recursive: true, force: true }); } };
}

// ---------- 日历 ----------
// mode：authorized / denied / broken（小助手运行失败）；platform 为 linux 时整个日历不可用。
export async function calendarServer({ platform = "darwin" } = {}) {
  const base = await tempBase("guiji-170-calendar-");
  const { calendar } = RECORDS;
  const state = { mode: "authorized", calls: [] };
  const denied = { calendar: "denied", reminders: "denied" };
  const run = async (command, input) => {
    state.calls.push([command, input]);
    if (state.mode === "broken") throw Object.assign(new Error("合成：小助手崩溃"), { code: 1 });
    const access = state.mode === "denied" ? denied : calendar.access;
    const ok = state.mode !== "denied";
    const out = {
      status: { ok: true, access },
      "request-access": ok ? { ok: true, access } : { ok: false, error: "denied", message: "合成：用户拒绝了授权", access },
      events: ok ? { ok: true, access, events: calendar.events } : { ok: false, error: "denied", access },
      reminders: ok ? { ok: true, access, list: "工作台", reminders: calendar.reminders } : { ok: false, error: "denied", access },
      "lookup-event": calendar.events.some((e) => e.id === input.id)
        ? { ok: true, found: true, event: calendar.events.find((e) => e.id === input.id) } : { ok: true, found: false },
    }[command];
    if (!out) throw new Error("合成小助手桩没有这个命令：" + command);
    return { stdout: "合成日志行\n" + JSON.stringify(out) + "\n" };
  };
  const { app, request } = await serve(join(base, "data"), { calendarHelper: { platform, run } });
  return { state, request, close: async () => { await app.close(); await rm(base, { recursive: true, force: true }); } };
}

export const WEEK = { from: "2026-12-07T00:00:00.000Z", to: "2026-12-14T00:00:00.000Z" };

// 各家族留下动作的完整返回（固定顺序，每段用新装的服务）。
export async function collect() {
  const out = {};
  const { ids } = RECORDS.savepoints;
  {
    const s = await savepointServer();
    try {
      const r = async (action, body) => s.normalize(await s.request(`/savepoints/${action}`, body));
      const first = await r("inspect", { projectId: "sp-local" });
      const initial = first.body.commits.at(-1).hash, verified = first.body.commits.find((c) => c.message.includes("合成存档甲")).hash;
      out.savepoints = {
        inspectLocal: first,
        inspectLocalPage2: await r("inspect", { projectId: "sp-local", offset: 20 }),
        inspectNogit: await r("inspect", { projectId: "sp-nogit" }),
        inspectCloud: await r("inspect", { projectId: "sp-cloud" }),
        detailLocal: await r("detail", { projectId: "sp-local", hash: initial }),
        detailCloud: await r("detail", { projectId: "sp-cloud", hash: "c".repeat(40) }),
        compareLocal: await r("compare", { projectId: "sp-local", hash: verified }),
        compareCloud: await r("compare", { projectId: "sp-cloud", hash: "c".repeat(40) }),
        handoff: await r("handoff", { projectId: "sp-local", stateId: "WB-20261101-3" }),
        handoffMissing: await r("handoff", { projectId: "sp-local", stateId: "WB-20261101-9" }),
        pendingLocal: await r("pending", { projectId: "sp-local" }),
        pendingNogit: await r("pending", { projectId: "sp-nogit" }),
        queryVerified: await r("query", { id: ids.verified }),
        queryCommittedUnknown: await r("query", { id: ids.committedUnknown }),
        queryCommittedUnknownAgain: await r("query", { id: ids.committedUnknown }),
        queryInitUnknown: await r("query", { id: ids.initUnknown }),
        queryNotStarted: await r("query", { id: "00000000-0000-4000-8000-000000000170" }),
        pendingLocalAfter: await r("pending", { projectId: "sp-local" }),
        inspectLocalAfter: await r("inspect", { projectId: "sp-local" }),
        inspectExtraField: await r("inspect", { projectId: "sp-local", mode: "commit" }),
        detailBadHash: await r("detail", { projectId: "sp-local", hash: "nothex" }),
        pendingUnknownProject: await r("pending", { projectId: "sp-missing" }),
      };
    } finally { await s.close(); }
  }
  {
    const s = await deskServer();
    try {
      out.desk = {
        read: await s.request("/project-desk"),
        withdraw: await s.request("/project-desk/withdraw", { projectId: "desk-one", kind: "note", id: "note-b" }),
        withdrawAgain: await s.request("/project-desk/withdraw", { projectId: "desk-one", kind: "note", id: "note-b" }),
        withdrawMissingProject: await s.request("/project-desk/withdraw", { projectId: "desk-none", kind: "collection", id: "clip-1" }),
        withdrawBadKind: await s.request("/project-desk/withdraw", { projectId: "desk-one", kind: "reverse", id: "x" }),
        next: await s.request("/project-desk/next", { projectId: "desk-two", text: " 改过的下一步 ", base: "合成项目二的下一步" }),
        nextStale: await s.request("/project-desk/next", { projectId: "desk-two", text: "别处的旧稿", base: "合成项目二的下一步" }),
        nextClear: await s.request("/project-desk/next", { projectId: "desk-one", text: "", base: "把合成书架筛选做完" }),
        nextUnknownProject: await s.request("/project-desk/next", { projectId: "desk-none", text: "x", base: "" }),
        readAfter: await s.request("/project-desk"),
      };
    } finally { await s.close(); }
  }
  {
    const s = await relayServer();
    try {
      const r = async (action, body) => s.normalize(await s.request(`/relay-sessions/${action}`, body));
      const recent = s.ids[".claude/projects/-fixture-relay-project/claude-recent.jsonl"];
      const compacted = s.ids[".claude/projects/-fixture-relay-project/claude-compacted.jsonl"];
      const codex = s.ids[".codex/sessions/2026/12/10/rollout-fixture.jsonl"];
      out.relay = {
        list: await r("list", { pageId: PAGE }),
        listEarlier: await r("list", { pageId: PAGE, earlier: true }),
        listQuery: await r("list", { pageId: PAGE, query: "方案 B" }),
        listRelisted: await r("list", { pageId: PAGE, earlier: true }),
        validate: await r("validate", { pageId: PAGE, id: recent }),
        validateUnknown: await r("validate", { pageId: PAGE, id: "f".repeat(64) }),
        historyRecent: await r("history", { pageId: PAGE, id: recent }),
        historyCompacted: await r("history", { pageId: PAGE, id: compacted }),
        historyCodex: await r("history", { pageId: PAGE, id: codex }),
        historyBadId: await r("history", { pageId: PAGE, id: "nothex" }),
        historyExtraField: await r("history", { pageId: PAGE, id: recent, format: "work" }),
        openHermes: await r("open", { agentId: "hermes" }),
        openCodexMissing: await r("open", { agentId: "codex" }),
        openBadAgent: await r("open", { agentId: 1 }),
        opened: s.normalize(s.opened),
      };
    } finally { await s.close(); }
  }
  {
    const s = await calendarServer();
    try {
      const r = (path, body) => s.request(`/calendar/${path}`, body);
      out.calendar = {
        status: await r("status"),
        access: await r("access", {}),
        week: await r("week", WEEK),
        weekBadRange: await r("week", { from: WEEK.to, to: WEEK.from }),
        todos: await r("todos", {}),
        checkPresent: await r("blocks/check", { id: "evt-2" }),
        checkAbsent: await r("blocks/check", { id: "evt-gone" }),
        checkBadId: await r("blocks/check", { id: "" }),
        // 使用记录的编号每次随机，换成固定写法；其余字段原样。
        usageAuthorized: JSON.parse(JSON.stringify(await s.request("/capability-usage")).replace(/"id":"[a-f0-9-]{36}"/g, '"id":"<USAGE-ID>"')),
      };
      s.state.mode = "denied";
      Object.assign(out.calendar, {
        deniedStatus: await r("status"),
        deniedAccess: await r("access", {}),
        deniedWeek: await r("week", WEEK),
        deniedTodos: await r("todos", {}),
        deniedCheck: await r("blocks/check", { id: "evt-2" }),
      });
      s.state.mode = "broken";
      Object.assign(out.calendar, {
        brokenStatus: await r("status"),
        brokenWeek: await r("week", WEEK),
        brokenCheck: await r("blocks/check", { id: "evt-2" }),
      });
      out.calendar.helperCalls = s.state.calls;
    } finally { await s.close(); }
    const linux = await calendarServer({ platform: "linux" });
    try {
      out.calendar.linuxStatus = await linux.request("/calendar/status");
      out.calendar.linuxWeek = await linux.request("/calendar/week", WEEK);
      out.calendar.linuxTodos = await linux.request("/calendar/todos", {});
      out.calendar.linuxCalls = linux.state.calls;
    } finally { await linux.close(); }
  }
  return out;
}
