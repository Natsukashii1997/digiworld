// #163 删 Vault 写入、知识写回 / 整理 / 维护 / 剪藏的写实现之前，钉住留下来的读与核对动作：
// capabilities/vault 的 status、history、pending-notes，knowledge/writes 的 history、check，
// knowledge/tasks/check，knowledge/maintenance/impact，knowledge/clip/check。
// 夹具 fixtures/vault-knowledge-records/records.json 是改前代码真实跑出来的主库和本机记录；
// 装到新的临时目录时，只按新目录重新绑定目录身份、文件指纹和依赖它们的摘要，其余字段原样。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fixture } from "./fixture.mjs";
import { stringify, parse } from "../src/serialization.js";
import { openRepository } from "../server/repository.mjs";
import { createKnowledgeFiles, knowledgeRootIdentity } from "../server/knowledge-files.mjs";
import { createKnowledgeWriteFiles } from "../server/knowledge-write-files.mjs";
import { createKnowledgeWriteJournal } from "../server/knowledge-write-journal.mjs";
import { compilationHash, manifestHash } from "../server/knowledge-compilation-schema.mjs";
import { createVaultWrite } from "../server/vault-write.mjs";
import { createKnowledgeWriteback } from "../server/knowledge-writeback.mjs";
import { createKnowledgeCompilation } from "../server/knowledge-compilation.mjs";
import { createKnowledgeMaintenance } from "../server/knowledge-maintenance.mjs";
import { createKnowledgeClip } from "../server/knowledge-clip.mjs";
import { createKnowledgeConnections } from "../server/knowledge-connections.mjs";

const RECORDS = JSON.parse(await fs.readFile(new URL("./fixtures/vault-knowledge-records/records.json", import.meta.url), "utf8"));
const { ids } = RECORDS;
const sha = (text) => createHash("sha256").update(text).digest("hex");
const NOTES_BASIS = "仅本机当前正文匹配的写入回执；未重新读取Vault，不代表目标未被外部修改";
const LOCATION = "工作台本机主库 · 知识待整理候选";

// 把夹具装进新目录：写合成 Vault，按新目录重新绑定主库与记录，返回要装进主库的状态。
async function install(dataDirectory) {
  const base = await fs.realpath(await fs.mkdtemp(join(tmpdir(), "guiji-163-vault-")));
  currentBase = base;
  const swap = (text) => text.replaceAll("<BASE>", base);
  for (const dir of RECORDS.directories) await fs.mkdir(join(base, dir), { recursive: true });
  for (const [path, content] of Object.entries(RECORDS.vaultFiles)) await fs.writeFile(join(base, path), swap(content));
  const state = JSON.parse(swap(JSON.stringify(RECORDS.state)));
  const source = state.connections.knowledgeSources.find((s) => s.id === ids.sourceId);
  source.identity = knowledgeRootIdentity(source.root, await fs.lstat(source.root));
  const files = createKnowledgeFiles();
  // 整理任务：本来源的证据换成新目录身份；原文没变的再换上新指纹（改过、删过的保留旧指纹，和真实情况一样对不上）。
  const versionHashes = new Map(), manifests = new Map();
  for (const task of [...state.knowledgeTasks].sort((a, b) => !!a.basedOn - !!b.basedOn)) {
    for (const item of task.evidence) {
      if (item.sourceId !== source.id) continue;
      item.identity = source.identity;
      const current = await files.current(source, item.path).catch(() => null);
      if (current?.document.sha256 === item.sha256) Object.assign(item, { bytes: current.selected.bytes, modifiedAt: current.selected.modifiedAt, fingerprint: current.selected.fingerprint });
    }
    if (task.basedOn) task.basedOn.manifestHash = manifests.get(task.basedOn.taskId);
    task.manifestHash = manifestHash(task);
    manifests.set(task.id, task.manifestHash);
    for (const version of task.candidates) {
      version.candidate.manifestHash = task.manifestHash;
      const next = compilationHash(version.candidate);
      versionHashes.set(version.sha256, next);
      version.sha256 = next;
    }
  }
  // 本机记录：Vault 写入日志不含目录身份，原样；知识写回记录换上新来源身份、目录链和回读指纹。
  const writer = createKnowledgeWriteFiles();
  const live = { id: source.id, root: source.root, identity: source.identity, generation: source.generation };
  const dataFiles = {};
  for (const [path, raw] of Object.entries(RECORDS.dataFiles)) dataFiles[path] = JSON.parse(swap(raw));
  for (const [path, row] of Object.entries(dataFiles)) {
    if (!/^knowledge-writes\/.*\.prepared\.json$/.test(path)) continue;
    row.source = live;
    row.sha256 = sha(row.content);
    row.versionHash = versionHashes.get(row.versionHash);
    const current = await writer.inspect(live, row.path);
    row.parentIdentity = (current || await writer.preview(live, row.path)).parentIdentity;
    const applied = dataFiles[path.replace(".prepared.", ".applied.")];
    if (applied && current?.sha256 === row.sha256) applied.fingerprint = current.fingerprint;
  }
  for (const [path, row] of Object.entries(dataFiles)) {
    const folder = join(dataDirectory, path.split("/")[0]);
    await fs.mkdir(folder, { recursive: true, mode: 0o700 });
    await fs.chmod(folder, 0o700);
    await fs.writeFile(join(dataDirectory, path), JSON.stringify(row), { mode: 0o600 });
    await fs.chmod(join(dataDirectory, path), 0o600);
  }
  return { base, state, source, cleanup: () => fs.rm(base, { recursive: true, force: true }) };
}

// 主库只能经专用操作写入受保护字段：先初始化普通字段，再按来源连接、个人说明建议、备份合并（整理任务）的现役路径装入。
async function seedMain(repository, state) {
  const { connections, knowledgeZones, profileProposals, knowledgeTasks, revision: _revision, ...rest } = state;
  await repository.write(rest, { initialize: true });
  await repository.updateKnowledgeAccess(() => ({ connections, knowledgeZones }));
  await repository.updateProfile(() => ({ profileProposals }));
  const backup = { ...(await repository.read()), knowledgeTasks };
  const preview = await repository.previewImport(backup);
  return repository.importBackup(backup, preview.token);
}

// 把结果里的新目录和当次时间换成固定写法，方便逐字比较。
const normalize = (value, base) => JSON.parse(JSON.stringify(value).replaceAll(base, "<BASE>")
  .replace(/"checkedAt":"[^"]+"/g, '"checkedAt":"<NOW>"'));

const vaultHistory = [
  ["noteApplied", "note", "note-1", "第一.md", ""],
  ["noteDeleted", "note", "note-5", "第五.md", ""],
  ["noteTextChanged", "note", "note-2", "第二.md", ""],
  ["profileApplied", "profile", ids.proposalId, "个人上下文/说明.md", sha("前文\n\n唯一原段落\n\n后文\n")],
  ["noteRolledBack", "note", "note-3", "第三.md", ""],
  ["noteUnknown", "note", "note-4", "第四.md", ""],
];
function expectedVaultHistory() {
  const rows = vaultHistory.map(([key, kind, recordId, path, beforeSha256]) => {
    const prepared = JSON.parse(RECORDS.dataFiles[`scoped-text-prepared/${ids.vault[key]}.json`]);
    return { operationId: ids.vault[key], kind, sourceId: ids.sourceId, recordId, path, beforeSha256, afterSha256: prepared.afterSha256, at: prepared.createdAt };
  });
  return rows.sort((a, b) => b.at.localeCompare(a.at) || a.operationId.localeCompare(b.operationId));
}

function writeRecord(key, status, extra = {}) {
  const row = JSON.parse(RECORDS.dataFiles[`knowledge-writes/${ids.writes[key]}.prepared.json`]);
  return { id: row.id, taskId: row.taskId, versionId: row.versionId, path: row.path, root: "<BASE>/vault", createdAt: row.createdAt, status, ...extra };
}
const writeExpectations = {
  applied: writeRecord("applied", "applied", { canRollback: true, recoveryOnly: false }),
  rolledBack: writeRecord("rolledBack", "rolled_back", { canRollback: false, recoveryOnly: false }),
  changed: writeRecord("changed", "changed", { canRollback: false, recoveryOnly: false }),
  missing: writeRecord("missing", "missing", { canRollback: false, recoveryOnly: false }),
  matchingUnverified: writeRecord("matchingUnverified", "matching_unverified", { canRollback: false, recoveryOnly: true }),
  notApplied: writeRecord("notApplied", "not_applied", { canRollback: false, recoveryOnly: true }),
  rollbackPending: writeRecord("rollbackPending", "rolled_back", { canRollback: false, recoveryOnly: false }),
};
// history / check 返回的每条记录还带正文和摘要；正文按新目录换过，比较时只核对摘要与正文一致。
let currentBase = "";
function brief(item) {
  const { content, sha256, checkedAt, ...rest } = item;
  assert.equal(sha(content.replaceAll("<BASE>", currentBase)), sha256);
  assert.equal(checkedAt, "<NOW>");
  return rest;
}

const taskCheck = (key, status, items) => ({ taskId: ids.tasks[key], checkedAt: "<NOW>", status, items });
const unchanged = (evidenceId) => ({ evidenceId, status: "unchanged", message: "与创建时一致；不代表结论已核实" });
function expectedTaskChecks(state) {
  const evidence = (key) => state.knowledgeTasks.find((t) => t.id === ids.tasks[key]).evidence.map((e) => e.id);
  return {
    a: taskCheck("a", "unchanged", evidence("a").map(unchanged)),
    b: taskCheck("b", "changed", evidence("b").map((evidenceId) => ({ evidenceId, status: "changed", message: "来源已变，请重新阅读并创建任务" }))),
    c: taskCheck("c", "revoked", evidence("c").map((evidenceId) => ({ evidenceId, status: "revoked", message: "本次核验期间授权失效，整次结果不可使用" }))),
    d: taskCheck("d", "unavailable", evidence("d").map((evidenceId) => ({ evidenceId, status: "unavailable", message: "无法安全核验来源，请检查后重试" }))),
    e: taskCheck("e", "unchanged", evidence("e").map(unchanged)),
    clip: taskCheck("clip", "unchanged", evidence("clip").map(unchanged)),
  };
}

test("Vault 与知识旧记录：正式配置下留下的读与核对动作照旧，下线动作回 410、无令牌回 403", async () => {
  const app = await fixture();
  const setup = await install(app.directory);
  try {
    await seedMain(app.repository, setup.state);
    const session = await (await fetch(app.url + "/api/session", { headers: { "x-workbench-client": "1" } })).json();
    const call = async (path, data, { token = session.token, method = data === undefined ? "GET" : "POST" } = {}) => {
      const response = await fetch(app.url + "/api" + path, {
        method, headers: { ...(token ? { "x-workbench-token": token } : {}), "content-type": "application/json" },
        ...(data === undefined ? {} : { body: stringify(data) }),
      });
      return { status: response.status, body: parse(await response.text()) };
    };
    const ok = async (path, data) => {
      const result = await call(path, data);
      assert.equal(result.status, 200, `${path} ${JSON.stringify(result.body)}`);
      return normalize(result.body, setup.base);
    };
    const failed = async (path, data, status, error) => {
      const result = await call(path, data);
      assert.equal(result.status, status, path);
      if (error) assert.equal(result.body.error, error, path);
    };

    // ---- Vault 能力：默认关 ----
    assert.deepEqual(await ok("/capabilities/vault/status"), {
      enabled: false, generation: "initial", options: {}, sources: [{ id: ids.sourceId, name: "合成 Vault" }],
      contract: "仅用户动作核验指定目标；不自动读Vault。",
    });
    assert.deepEqual(await ok("/capabilities/vault/history"), { items: expectedVaultHistory() });
    assert.deepEqual(await ok("/capabilities/vault/pending-notes"), { loaded: true, noteIds: ["note-1"], basis: NOTES_BASIS });
    await failed("/capabilities/vault/apply", undefined, 404, "能力接口未开放");

    // ---- 知识写回：Vault 未授权时只能报「不可核验」 ----
    const historyA = await ok("/knowledge/writes/history", { taskId: ids.tasks.a });
    assert.deepEqual(historyA.items.map(brief).map((item) => [item.id, item.status, item.canRollback]),
      [ids.writes.missing, ids.writes.changed, ids.writes.rolledBack, ids.writes.applied].map((id) => [id, "unavailable", false]));

    // ---- 整理任务核对 ----
    const checks = expectedTaskChecks(setup.state);
    for (const key of ["a", "b", "c", "d", "e", "clip"])
      assert.deepEqual(await ok("/knowledge/tasks/check", { taskId: ids.tasks[key] }), checks[key], key);
    await failed("/knowledge/tasks/check", { taskId: randomUUID() }, 404, "整理任务不存在，请刷新");
    await failed("/knowledge/tasks/check", { taskId: "../bad" }, 400);
    await failed("/knowledge/tasks/check", { taskId: ids.tasks.a, extra: 1 }, 400);

    // ---- 打开 Vault 授权（现役的能力设置接口）后再看 ----
    const preview = await call("/capabilities/settings/preview", { capability: "vault", enabled: true, options: { sourceId: ids.sourceId, notesFolder: "随手记", profileFolders: ["个人上下文"] } });
    assert.equal((await call("/capabilities/settings/apply", { token: preview.body.token, operationId: preview.body.operationId, confirmed: true })).body.status, "verified");
    const status = await ok("/capabilities/vault/status");
    assert.equal(status.enabled, true);
    assert.equal(status.generation, preview.body.operationId);
    assert.deepEqual(status.options, { sourceId: ids.sourceId, notesFolder: "随手记", profileFolders: ["个人上下文"] });
    assert.deepEqual(await ok("/capabilities/vault/history"), { items: expectedVaultHistory() });
    assert.deepEqual(await ok("/capabilities/vault/pending-notes"), { loaded: true, noteIds: ["note-1"], basis: NOTES_BASIS });

    assert.deepEqual((await ok("/knowledge/writes/history", { taskId: ids.tasks.a })).items.map(brief),
      [writeExpectations.missing, writeExpectations.changed, writeExpectations.rolledBack, writeExpectations.applied]);
    assert.deepEqual((await ok("/knowledge/writes/history", { taskId: ids.tasks.b })).items.map(brief),
      [writeExpectations.rollbackPending, writeExpectations.notApplied, writeExpectations.matchingUnverified]);
    assert.deepEqual(await ok("/knowledge/writes/history", { taskId: ids.tasks.c }), { items: [] });
    for (const [key, expected] of Object.entries(writeExpectations))
      assert.deepEqual(brief(await ok("/knowledge/writes/check", { operationId: ids.writes[key] })), expected, key);
    const applied = await ok("/knowledge/writes/check", { operationId: ids.writes.applied });
    assert.equal(applied.content, await fs.readFile(join(setup.base, "vault", applied.path), "utf8").then((text) => text.replaceAll(setup.base, "<BASE>")));
    await failed("/knowledge/writes/check", { operationId: randomUUID() }, 404, "保存记录不存在");
    await failed("/knowledge/writes/check", { operationId: "../bad" }, 400);
    await failed("/knowledge/writes/history", { taskId: ids.tasks.a, extra: 1 }, 400);

    // ---- 维护：影响检查（每次最多 5 个任务） ----
    const revision = (await call("/workspace")).body.revision;
    const first = await ok("/knowledge/maintenance/impact", { offset: 0, expectedRevision: revision });
    assert.equal(first.revision, revision);
    assert.equal(first.total, 6);
    assert.equal(first.offset, 0);
    assert.equal(first.nextOffset, 5);
    const second = await ok("/knowledge/maintenance/impact", { offset: 5, expectedRevision: revision });
    assert.equal(second.nextOffset, null);
    const impact = Object.fromEntries([...first.items, ...second.items].map((item) => [item.taskId, item]));
    const byKey = (key) => impact[ids.tasks[key]];
    assert.deepEqual(Object.keys(impact), setup.state.knowledgeTasks.map((t) => t.id));
    for (const key of ["a", "b", "c", "d", "e", "clip"]) {
      const { question, archived, candidates, saved, items, ...check } = byKey(key);
      const task = setup.state.knowledgeTasks.find((t) => t.id === ids.tasks[key]);
      assert.equal(question, task.question);
      assert.equal(archived, task.archived);
      assert.deepEqual({ ...check, items: items.map(({ path, sourceName, ...rest }) => rest) }, checks[key], key);
      assert.deepEqual(items.map((item) => [item.path, item.sourceName]), task.evidence.map((e) => [e.path, e.sourceName]));
      assert.equal(candidates.length, checks[key].status === "unchanged" ? 0 : task.candidates.length, key);
      assert.equal(saved.status, "available");
    }
    assert.equal(byKey("d").archived, true);
    assert.deepEqual(byKey("b").candidates, setup.state.knowledgeTasks.find((t) => t.id === ids.tasks.b).candidates.map((version) => ({
      id: version.id, title: version.candidate.title, claims: version.candidate.claims.map(({ id, text }) => ({ id, text })),
      conflicts: version.candidate.conflicts, relations: version.candidate.relations,
    })));
    const receipts = (key) => byKey(key).saved.items.map((item) => [item.operationId, item.path, item.receipt]);
    assert.deepEqual(receipts("a"), [
      [ids.writes.missing, "00 待整理/生活/会被删.md", "saved"],
      [ids.writes.changed, "00 待整理/工作/个人/会被改.md", "saved"],
      [ids.writes.rolledBack, "00 待整理/工作/个人/已撤回.md", "withdrawn"],
      [ids.writes.applied, "00 待整理/工作/个人/已保存.md", "saved"],
    ]);
    assert.deepEqual(receipts("b"), [
      [ids.writes.rollbackPending, "00 待整理/工作/个人/撤回未完.md", "pending"],
      [ids.writes.notApplied, "00 待整理/工作/个人/没写成.md", "pending"],
      [ids.writes.matchingUnverified, "00 待整理/工作/个人/回执未落.md", "pending"],
    ]);
    assert.deepEqual(byKey("e").saved.items, []);
    await failed("/knowledge/maintenance/impact", { offset: 0, expectedRevision: revision - 1 }, 409);
    await failed("/knowledge/maintenance/impact", { offset: 7, expectedRevision: revision }, 409, "检查位置无效，请重新检查");

    // ---- 剪藏核对：已保存的编号、已封闭的编号、新编号（核对即封闭） ----
    const saved = await ok("/knowledge/clip/check", { operationId: ids.clip.saved });
    assert.deepEqual({ ...saved, state: saved.state.revision }, { operationId: ids.clip.saved, status: "saved", closed: true, taskId: ids.tasks.clip, state: revision, location: LOCATION });
    const notStarted = (operationId) => ({ operationId, status: "not_started", closed: true, message: "本机待查编号已封闭；迟到的确认不会再保存候选。" });
    assert.deepEqual(await ok("/knowledge/clip/check", { operationId: ids.clip.closed }), notStarted(ids.clip.closed));
    const fresh = randomUUID();
    await assert.rejects(fs.access(join(app.directory, "knowledge-clip-closed", fresh + ".json")));
    assert.deepEqual(await ok("/knowledge/clip/check", { operationId: fresh }), notStarted(fresh));
    await fs.access(join(app.directory, "knowledge-clip-closed", fresh + ".json"));
    await failed("/knowledge/clip/check", { operationId: "not-a-uuid" }, 400, "知识剪藏待查编号无效");

    // 核对动作都不改主库，也不碰 Vault 里的文件。
    assert.equal((await call("/workspace")).body.revision, revision);
    for (const [path, content] of Object.entries(RECORDS.vaultFiles))
      assert.equal(await fs.readFile(join(setup.base, path), "utf8"), content.replaceAll("<BASE>", setup.base), path);

    // ---- 下线的动作一律 410；所有路径不带令牌一律 403 ----
    const retired = [
      ...["preview-note", "preview-profile", "apply", "check", "rollback-preview", "rollback"].map((a) => "/capabilities/vault/" + a),
      ...["preview", "apply", "rollback-preview", "rollback"].map((a) => "/knowledge/writes/" + a),
      ...["create", "packet", "receive", "archive"].map((a) => "/knowledge/tasks/" + a),
      ...["preview", "create", "recover"].map((a) => "/knowledge/maintenance/" + a),
      ...["preview", "confirm"].map((a) => "/knowledge/clip/" + a),
    ];
    for (const path of retired) {
      const result = await call(path, { taskId: ids.tasks.a, operationId: ids.writes.applied });
      assert.equal(result.status, 410, path);
      assert.match(result.body.error, /数码世界不再写入 Vault/, path);
    }
    const kept = [
      ["/capabilities/vault/status"], ["/capabilities/vault/history"], ["/capabilities/vault/pending-notes"],
      ["/knowledge/writes/history", { taskId: ids.tasks.a }], ["/knowledge/writes/check", { operationId: ids.writes.applied }],
      ["/knowledge/tasks/check", { taskId: ids.tasks.a }], ["/knowledge/maintenance/impact", { offset: 0, expectedRevision: revision }],
      ["/knowledge/clip/check", { operationId: ids.clip.saved }],
    ];
    for (const [path, data] of [...kept, ...retired.map((path) => [path, {}])])
      assert.equal((await call(path, data, { token: null })).status, 403, path);
    assert.equal((await call("/workspace")).body.revision, revision);
  } finally {
    await app.close();
    await setup.cleanup();
  }
});

test("Vault 与知识旧记录：直接调模块，留下的方法对同一批记录的结果", async () => {
  const data = await fs.realpath(await fs.mkdtemp(join(tmpdir(), "guiji-163-data-")));
  const setup = await install(data);
  const repository = await openRepository(data);
  try {
    const state = await seedMain(repository, setup.state);
    const clock = () => Date.parse("2026-12-12T09:00:00.000Z");
    let gate = { enabled: false, generation: "initial", options: {} };
    const settings = {
      get: async (name) => { assert.equal(name, "vault"); return structuredClone(gate); },
      assertEnabled: async (name) => { assert.equal(name, "vault"); if (!gate.enabled) throw Object.assign(new Error("此能力默认关闭"), { status: 409 }); return structuredClone(gate); },
    };
    const vault = createVaultWrite(repository, { settings, clock });
    assert.deepEqual(await vault.status(), { enabled: false, generation: "initial", options: {}, sources: [{ id: ids.sourceId, name: "合成 Vault" }], contract: "仅用户动作核验指定目标；不自动读Vault。" });
    assert.deepEqual(await vault.history(), { items: expectedVaultHistory() });
    assert.deepEqual(await vault.pendingNotes(), { loaded: true, noteIds: ["note-1"], basis: NOTES_BASIS });

    const files = createKnowledgeFiles({ clock });
    const writes = createKnowledgeWriteback(repository, { settings, files, clock });
    assert.deepEqual((await writes.check({ operationId: ids.writes.applied })).status, "unavailable");
    gate = { enabled: true, generation: randomUUID(), options: { sourceId: ids.sourceId, notesFolder: "随手记", profileFolders: ["个人上下文"] } };
    for (const [key, expected] of Object.entries(writeExpectations))
      assert.deepEqual(brief(normalize(await writes.check({ operationId: ids.writes[key] }), setup.base)), expected, key);
    assert.deepEqual((await writes.history({ taskId: ids.tasks.b })).items.map((item) => item.id), [ids.writes.rollbackPending, ids.writes.notApplied, ids.writes.matchingUnverified]);
    await assert.rejects(writes.check({ operationId: randomUUID() }), { status: 404, message: "保存记录不存在" });
    assert.equal((await createKnowledgeWriteJournal(data).list()).length, 7);

    const compilation = createKnowledgeCompilation(repository, { files, clock });
    const checks = expectedTaskChecks(setup.state);
    for (const key of ["a", "b", "c", "d", "e", "clip"])
      assert.deepEqual(normalize(await compilation.check({ taskId: ids.tasks[key] }), setup.base), checks[key], key);
    await assert.rejects(compilation.check({ taskId: randomUUID() }), { status: 404 });

    const maintenance = createKnowledgeMaintenance(repository, { compilation, files, clock });
    const impact = await maintenance.impact({ offset: 0, expectedRevision: state.revision });
    assert.deepEqual([impact.total, impact.nextOffset, impact.items.length, impact.checkedAt], [6, 5, 5, "2026-12-12T09:00:00.000Z"]);

    const clip = createKnowledgeClip(repository, { files, clock });
    assert.equal((await clip.check({ operationId: ids.clip.saved })).taskId, ids.tasks.clip);
    assert.equal((await clip.check({ operationId: ids.clip.closed })).status, "not_started");
    assert.deepEqual(await repository.read(), state);
  } finally {
    await repository.close();
    await setup.cleanup();
    await fs.rm(data, { recursive: true, force: true });
  }
});

test("整理任务核对：核验途中来源被断开，整次结果作废，不留看似可用的单条结果", async () => {
  const data = await fs.realpath(await fs.mkdtemp(join(tmpdir(), "guiji-163-data-")));
  const setup = await install(data);
  const repository = await openRepository(data);
  try {
    await seedMain(repository, setup.state);
    const second = join(setup.base, "vault", "专题/第二篇.md");
    let revoked = false;
    const files = createKnowledgeFiles({ fs: { ...fs, async open(path, ...rest) {
      if (!revoked && path === second) {
        revoked = true;
        await createKnowledgeConnections(repository, { files: createKnowledgeFiles() })
          .remove({ sourceId: ids.sourceId, confirmed: true, expectedRevision: (await repository.read()).revision });
      }
      return fs.open(path, ...rest);
    } } });
    const result = await createKnowledgeCompilation(repository, { files }).check({ taskId: ids.tasks.a });
    assert.equal(revoked, true);
    assert.equal(result.status, "revoked");
    assert.deepEqual(result.items.map((item) => [item.status, item.message]),
      result.items.map(() => ["revoked", "本次核验期间授权失效，整次结果不可使用"]));
    assert.equal(result.items.length, 2);
    assert.equal((await repository.read()).connections.knowledgeSources.length, 0);
  } finally {
    await repository.close();
    await setup.cleanup();
    await fs.rm(data, { recursive: true, force: true });
  }
});

// 知识趋势读写回日志：已确认且未进入撤回的写入才算 written，整理版本按收到时间算 organized。
// 期望值是改前代码（main 6b37df9）对同一批记录算出来的结果（#164 审查 DW163-P2-03）。
const TRENDS_EXPECTED = process.env.TRENDS_PRINT ? null : "{\"state\":\"ok\",\"availableSince\":\"2026-11-10\",\"zones\":{\"input\":[{\"date\":\"2026-11-06\",\"status\":\"unrecorded\",\"written\":null,\"organized\":null,\"total\":null},{\"date\":\"2026-11-07\",\"status\":\"unrecorded\",\"written\":null,\"organized\":null,\"total\":null},{\"date\":\"2026-11-08\",\"status\":\"unrecorded\",\"written\":null,\"organized\":null,\"total\":null},{\"date\":\"2026-11-09\",\"status\":\"unrecorded\",\"written\":null,\"organized\":null,\"total\":null},{\"date\":\"2026-11-10\",\"status\":\"recorded\",\"written\":0,\"organized\":0,\"total\":0},{\"date\":\"2026-11-11\",\"status\":\"recorded\",\"written\":0,\"organized\":0,\"total\":0},{\"date\":\"2026-11-12\",\"status\":\"recorded\",\"written\":0,\"organized\":0,\"total\":0}],\"mine\":[{\"date\":\"2026-11-06\",\"status\":\"unrecorded\",\"written\":null,\"organized\":null,\"total\":null},{\"date\":\"2026-11-07\",\"status\":\"unrecorded\",\"written\":null,\"organized\":null,\"total\":null},{\"date\":\"2026-11-08\",\"status\":\"unrecorded\",\"written\":null,\"organized\":null,\"total\":null},{\"date\":\"2026-11-09\",\"status\":\"unrecorded\",\"written\":null,\"organized\":null,\"total\":null},{\"date\":\"2026-11-10\",\"status\":\"recorded\",\"written\":3,\"organized\":4,\"total\":7},{\"date\":\"2026-11-11\",\"status\":\"recorded\",\"written\":0,\"organized\":0,\"total\":0},{\"date\":\"2026-11-12\",\"status\":\"recorded\",\"written\":0,\"organized\":0,\"total\":0}],\"profile\":[{\"date\":\"2026-11-06\",\"status\":\"unrecorded\",\"written\":null,\"organized\":null,\"total\":null},{\"date\":\"2026-11-07\",\"status\":\"unrecorded\",\"written\":null,\"organized\":null,\"total\":null},{\"date\":\"2026-11-08\",\"status\":\"unrecorded\",\"written\":null,\"organized\":null,\"total\":null},{\"date\":\"2026-11-09\",\"status\":\"unrecorded\",\"written\":null,\"organized\":null,\"total\":null},{\"date\":\"2026-11-10\",\"status\":\"recorded\",\"written\":0,\"organized\":0,\"total\":0},{\"date\":\"2026-11-11\",\"status\":\"recorded\",\"written\":0,\"organized\":0,\"total\":0},{\"date\":\"2026-11-12\",\"status\":\"recorded\",\"written\":0,\"organized\":0,\"total\":0}]}}";
test("知识趋势：对同一批旧写回记录和整理任务的统计与改前一致", async () => {
  const data = await fs.realpath(await fs.mkdtemp(join(tmpdir(), "guiji-163-trend-")));
  const setup = await install(data);
  const repository = await openRepository(data);
  try {
    await seedMain(repository, setup.state);
    const { createKnowledgeTrends } = await import("../server/knowledge-trends.mjs");
    const trend = await createKnowledgeTrends(repository, { clock: () => Date.parse("2026-11-12T12:00:00.000Z") }).inspect({ sourceId: ids.sourceId });
    const view = { state: trend.state, availableSince: trend.availableSince, zones: trend.zones };
    if (!TRENDS_EXPECTED) { console.log("TRENDS=" + JSON.stringify(view)); return; }
    assert.deepEqual(view, JSON.parse(TRENDS_EXPECTED));
  } finally {
    await fs.rm(data, { recursive: true, force: true });
    await setup.cleanup();
  }
});
