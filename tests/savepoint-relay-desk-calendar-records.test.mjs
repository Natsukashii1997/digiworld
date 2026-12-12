// #170 删存档点、接力会话、项目桌、日历的已下线实现之前，钉住留下来的动作对已有记录的返回：
// 存档点 inspect、detail、compare、handoff、query、pending；接力会话 list、history、validate、open；
// 项目桌 GET、withdraw、next；日历 status、access、week、todos、blocks/check。
// 夹具 fixtures/savepoint-relay-desk-calendar/records.json 是改前代码真实跑出来的主库、本机记录和合成项目目录；
// responses.json 是改前代码（origin/main 42cf356）对同一夹具的完整返回，连取两次一致后存下。
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { retiredWrite } from "../server/retired-writes.mjs";
import { openRepository } from "../server/repository.mjs";
import { createProjectDesk } from "../server/project-desk.mjs";
import { createCalendar, createCalendarHelper } from "../server/calendar.mjs";
import { createSavepoints } from "../server/savepoints.mjs";
import { createRelaySessions } from "../server/relay-sessions.mjs";
import {
  RECORDS, CLOCK, PAGE, WEEK, collect, savepointServer, installSavepoints, savepointRun, deskServer, relayServer,
} from "./savepoint-relay-desk-calendar-fixture.mjs";
import responses from "./fixtures/savepoint-relay-desk-calendar/responses.json" with { type: "json" };

const execFileAsync = promisify(execFile);

const RETIRED = {
  savepoints: ["preview", "confirm"],
  "relay-sessions": ["prepare", "clear"],
  "project-desk": ["deliver", "equip", "unequip"],
  calendar: ["blocks/create", "blocks/update", "blocks/delete", "todos/create", "todos/update"],
};
const KEPT = {
  savepoints: ["inspect", "detail", "compare", "handoff", "query", "pending"],
  "relay-sessions": ["list", "history", "validate", "open"],
  "project-desk": ["withdraw", "next"],
  calendar: ["access", "week", "todos", "blocks/check"],
};

test("四个家族留下的动作：完整返回与改动前逐字段一致", async () => {
  const now = await collect();
  assert.deepEqual(Object.keys(now), Object.keys(responses));
  for (const family of Object.keys(responses)) {
    assert.deepEqual(Object.keys(now[family]), Object.keys(responses[family]), family);
    for (const key of Object.keys(responses[family])) assert.deepEqual(now[family][key], responses[family][key], `${family}.${key}`);
  }
});

test("存档点旧记录：待查询的提交经 query 核对成已存档并落下结果，之后不再挡住读取", async () => {
  const s = await savepointServer();
  try {
    const { ids } = RECORDS.savepoints;
    const dir = join(s.base, "data");
    const before = await s.request("/savepoints/inspect", { projectId: "sp-local" });
    assert.equal(before.body.readOnly, true);
    assert.equal(before.body.reason, "上次存档结果未确认，请先查询结果");
    assert.deepEqual(before.body.commits.map((c) => c.message), ["WB-20261102-2 · 合成存档乙", "WB-20261102-1 · 合成存档甲", "WB-20261101-3 · 合成初始存档"]);
    assert.deepEqual((await s.request("/savepoints/pending", { projectId: "sp-local" })).body.items.map((i) => i.id), [ids.committedUnknown]);
    assert.deepEqual((await readdir(join(dir, "savepoint-results"))).sort(), [`${ids.verified}.json`]);
    const query = (await s.request("/savepoints/query", { id: ids.committedUnknown })).body;
    assert.equal(query.state, "verified");
    assert.equal(query.hash, before.body.head);
    assert.equal(query.at, new Date(CLOCK).toISOString());
    assert.deepEqual((await readdir(join(dir, "savepoint-results"))).sort(), [`${ids.verified}.json`, `${ids.committedUnknown}.json`].sort());
    const saved = JSON.parse(await readFile(join(dir, "savepoint-results", `${ids.committedUnknown}.json`), "utf8"));
    assert.deepEqual(saved, { schema: 1, id: ids.committedUnknown, at: new Date(CLOCK).toISOString(), hash: before.body.head });
    assert.deepEqual((await s.request("/savepoints/pending", { projectId: "sp-local" })).body, { items: [] });
    const after = (await s.request("/savepoints/inspect", { projectId: "sp-local" })).body;
    assert.equal(after.readOnly, false);
    assert.equal(after.reason, undefined);
    // 开启存档前中断的记录：找不到对应提交，保持未知，不自动重试。
    assert.equal((await s.request("/savepoints/query", { id: ids.initUnknown })).body.state, "unknown");
    assert.deepEqual((await s.request("/savepoints/pending", { projectId: "sp-nogit" })).body.items.map((i) => i.id), [ids.initUnknown]);
  } finally { await s.close(); }
});

test("存档点旧记录直接查询：核对途中登记变化、无关暂存变化都保持未知且不落结果；已核对的记录不受后来暂存影响", async (t) => {
  const { base, directory } = await installSavepoints();
  t.after(() => rm(base, { recursive: true, force: true }));
  const { ids } = RECORDS.savepoints;
  const repository = await openRepository(directory);
  t.after(() => repository.close());
  const results = () => readdir(join(directory, "savepoint-results"));
  let changed = false;
  const racing = createSavepoints(repository, {
    clock: () => CLOCK,
    run: async (root, args, options) => {
      const value = await savepointRun(root, args, options);
      if (args[0] === "ls-tree" && !changed) {
        changed = true;
        await repository.updateConnections((c) => ({ ...c, projects: c.projects.map((p) => ({ ...p, name: p.name + "（核对中改名）" })) }));
      }
      return value;
    },
  });
  assert.deepEqual(await racing.query({ id: ids.committedUnknown }),
    { id: ids.committedUnknown, state: "unknown", reason: "核对期间项目身份或登记已变化，保留旧操作" });
  assert.equal(changed, true);
  assert.deepEqual(await results(), [`${ids.verified}.json`]);
  assert.deepEqual((await racing.pending({ projectId: "sp-local" })).items.map((i) => i.id), [ids.committedUnknown]);
  // 项目里多了与原操作无关的暂存：没有结果记录的旧操作不能确认，已核对的照旧按结果记录给出原提交。
  const local = join(base, "projects/local");
  await execFileAsync("/usr/bin/git", ["-c", "core.hooksPath=/dev/null", "add", "draft.md"],
    { cwd: local, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
  const service = createSavepoints(repository, { clock: () => CLOCK, run: savepointRun });
  assert.deepEqual(await service.query({ id: ids.committedUnknown }),
    { id: ids.committedUnknown, state: "unknown", reason: "无关暂存已变化，需Agent核对" });
  assert.deepEqual(await results(), [`${ids.verified}.json`]);
  const verified = await service.query({ id: ids.verified });
  assert.equal(verified.state, "verified");
  assert.equal(verified.hash, JSON.parse(RECORDS.savepoints.dataFiles[`savepoint-results/${ids.verified}.json`]).hash);
  assert.ok(verified.workspace.files.some((f) => f.path === "draft.md"));
});

test("项目桌旧记录：撤回只摘掉那一条，手填下一步按 base 防覆盖；收件和装备原样保留", async () => {
  const s = await deskServer();
  try {
    const read = (await s.request("/project-desk")).body;
    assert.deepEqual(read, { projectDesk: RECORDS.desk.state.projectDesk, revision: 3 });
    const withdrawn = (await s.request("/project-desk/withdraw", { projectId: "desk-one", kind: "note", id: "note-b" })).body.state;
    const one = withdrawn.projectDesk.find((e) => e.projectId === "desk-one");
    assert.deepEqual(one.inbox.map((i) => `${i.kind}:${i.id}`), ["note:note-a", "collection:clip-1"]);
    assert.equal(one.loadout.length, 2);
    assert.equal(withdrawn.revision, 4);
    const next = (await s.request("/project-desk/next", { projectId: "desk-two", text: " 新的下一步 ", base: "合成项目二的下一步" })).body.state;
    assert.deepEqual(next.projectDesk.find((e) => e.projectId === "desk-two").next, { text: "新的下一步", at: new Date(CLOCK).toISOString() });
    assert.equal((await s.request("/project-desk/next", { projectId: "desk-two", text: "别处的旧稿", base: "合成项目二的下一步" })).status, 409);
  } finally { await s.close(); }
});

test("下线的写动作带令牌回 410 且原样给出说明；留下的和下线的路径不带令牌都先回 403", async () => {
  const s = await relayServer();
  try {
    for (const [family, actions] of Object.entries(RETIRED))
      for (const action of actions) {
        const path = `/${family}/${action}`;
        const response = await s.request(path, {});
        assert.equal(response.status, 410, path);
        assert.deepEqual(response.body, { error: retiredWrite(`/api${path}`, "POST") }, path);
        assert.equal((await s.request(path, {}, { auth: false })).status, 403, path);
      }
    for (const [family, actions] of Object.entries(KEPT))
      for (const action of actions) assert.equal((await s.request(`/${family}/${action}`, {}, { auth: false })).status, 403, `${family}/${action}`);
    for (const path of ["/project-desk", "/calendar/status"]) assert.equal((await s.request(path, undefined, { auth: false })).status, 403, path);
    assert.equal((await s.request("/savepoints/unknown", {})).status, 404);
  } finally { await s.close(); }
});

test("直接构造：项目桌、日历、存档点、接力会话的工厂不带已删选项也能跑留下的动作", async (t) => {
  // 项目桌：只给 clock，不给收藏服务。
  const base = await realpath(await mkdtemp(join(tmpdir(), "guiji-170-direct-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const repository = await openRepository(join(base, "data"));
  const { projectDesk, connections, revision: _r, ...rest } = RECORDS.desk.state;
  await repository.write(rest, { initialize: true });
  await repository.updateConnections(() => connections);
  await repository.updateProjectDesk(() => projectDesk);
  const desk = createProjectDesk(repository, { clock: () => CLOCK });
  assert.deepEqual((await desk.read()).projectDesk, projectDesk);
  const after = (await desk.withdraw({ projectId: "desk-two", kind: "collection", id: "clip-2" })).state;
  assert.deepEqual(after.projectDesk.find((e) => e.projectId === "desk-two").inbox, []);
  await assert.rejects(desk.withdraw({ projectId: "desk-two", kind: "collection", id: "clip-2", extra: 1 }), /不支持的字段/);
  // 存档点：pending 只读主库登记和本机记录，不碰 Git。
  const savepoints = createSavepoints(repository, { run: async () => { throw new Error("不应调用 Git"); } });
  await assert.rejects(savepoints.query({ id: "bad" }), /操作编号无效/);
  assert.deepEqual(await savepoints.pending({ projectId: "desk-one" }), { items: [] });
  await repository.close();

  // 日历：只用小助手桩。
  const calls = [];
  const helper = createCalendarHelper({ platform: "darwin", run: async (command, input) => {
    calls.push(command);
    const access = RECORDS.calendar.access;
    return { stdout: JSON.stringify(command === "lookup-event" ? { ok: true, found: input.id === "evt-1", ...(input.id === "evt-1" ? { event: RECORDS.calendar.events[1] } : {}) }
      : command === "events" ? { ok: true, access, events: RECORDS.calendar.events } : { ok: true, access }) };
  } });
  const calendar = createCalendar({ helper });
  assert.deepEqual(await calendar.status(), { available: true, access: RECORDS.calendar.access, calendarName: "工作台", listName: "工作台" });
  assert.deepEqual((await calendar.week(WEEK)).events.map((e) => e.id), ["evt-1", "evt-2", "evt-3"]);
  assert.deepEqual(await calendar.checkBlock({ id: "evt-1" }), { state: "present", block: RECORDS.calendar.events[1] });
  assert.deepEqual(calls, ["status", "events", "status", "lookup-event"]);

  // 接力会话：合成 home，list 后按索引读可读历史。
  const r = await relayServer();
  try {
    const service = createRelaySessions({ home: join(r.base, "home"), clock: () => new Date(CLOCK) });
    const list = await service.list({ pageId: PAGE });
    assert.deepEqual(list.sessions.map((x) => x.title).sort(), ["合成 Codex 会话：修复导出按钮", "合成接力：整理书架筛选的需求", "继续按方案 B 推进"].sort());
    const codex = list.sessions.find((x) => x.agentId === "codex");
    assert.deepEqual(await service.validate({ pageId: PAGE, id: codex.id }), { valid: true });
    const history = await service.history({ pageId: PAGE, id: codex.id });
    assert.equal(history.filename, `接力可读历史-${codex.id.slice(0, 12)}.md`);
    assert.match(history.content, /## 源记录 3 · Codex\n导出按钮已修复/);
    service.dispose();
  } finally { await r.close(); }
});
