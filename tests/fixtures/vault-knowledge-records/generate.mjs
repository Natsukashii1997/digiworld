// 生成 records.json：在 #163 删实现之前，用当时的真实代码（直接调模块，不走已回 410 的 HTTP）
// 在合成 Vault 和隔离数据目录里跑一遍 Vault 写入、知识整理、写回、维护和剪藏，把主库和本机记录原样存下。
// 只用合成数据和临时目录；跑法：node tests/fixtures/vault-knowledge-records/generate.mjs
// 删实现的提交里本脚本随之删除（它依赖被删的代码），records.json 留作静态夹具。
import fs from "node:fs/promises";
import { join, relative } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { openRepository, failure } from "../../../server/repository.mjs";
import { createKnowledgeFiles } from "../../../server/knowledge-files.mjs";
import { createPolicyKnowledgeFiles } from "../../../server/knowledge-access-policy.mjs";
import { createKnowledgeConnections } from "../../../server/knowledge-connections.mjs";
import { createKnowledgeCompilation } from "../../../server/knowledge-compilation.mjs";
import { createKnowledgeWriteback } from "../../../server/knowledge-writeback.mjs";
import { createKnowledgeWriteFiles } from "../../../server/knowledge-write-files.mjs";
import { createKnowledgeWriteJournal } from "../../../server/knowledge-write-journal.mjs";
import { createKnowledgeMaintenance } from "../../../server/knowledge-maintenance.mjs";
import { createKnowledgeClip } from "../../../server/knowledge-clip.mjs";
import { createKnowledgeProfile } from "../../../server/knowledge-profile.mjs";
import { createCapabilitySettings } from "../../../server/capability-settings.mjs";
import { createVaultWrite } from "../../../server/vault-write.mjs";
import { seed } from "../../../src/store.js";

const OUT = join(import.meta.dirname, "records.json");
let now = Date.parse("2026-11-10T08:00:00.000Z");
const clock = () => now;
const tick = (ms = 1000) => { now += ms; };
const expectReject = async (promise, label) => {
  try { await promise; } catch (error) { return error; }
  throw new Error(`${label} 应当失败`);
};

const base = await fs.realpath(await fs.mkdtemp(join(tmpdir(), "guiji-163-records-")));
const vault = join(base, "vault"), other = join(base, "other"), data = join(base, "data");
try {
  for (const dir of ["专题", "随手记", "个人上下文", "00 待整理/工作/个人", "00 待整理/生活"])
    await fs.mkdir(join(vault, dir), { recursive: true });
  await fs.mkdir(other, { recursive: true });
  await fs.writeFile(join(vault, "专题/判断原则.md"), "# 判断原则\n\n先界定问题，再行动。\n");
  await fs.writeFile(join(vault, "专题/第二篇.md"), "# 第二篇\n\n一次案例不能证明普遍规律。\n");
  await fs.writeFile(join(vault, "专题/会改的.md"), "# 会改的\n\n这篇之后会被外部改动。\n");
  await fs.writeFile(join(vault, "专题/会删的.md"), "# 会删的\n\n这篇之后会被删掉。\n");
  await fs.writeFile(join(vault, "专题/剪藏原文.md"), "# 剪藏原文\n\n可剪藏的一句合成摘录。其余正文。\n");
  await fs.writeFile(join(vault, "个人上下文/说明.md"), "前文\n\n唯一原段落\n\n后文\n");
  await fs.writeFile(join(other, "资料.md"), "# 另一来源\n\n这个来源之后会断开。\n");

  const repository = await openRepository(data);
  await repository.write(seed(), { initialize: true });
  const revision = async () => (await repository.read()).revision;
  const files = createPolicyKnowledgeFiles(repository, createKnowledgeFiles({ clock }));
  const connections = createKnowledgeConnections(repository, { files, clock });
  let state = await connections.connect({ name: "合成 Vault", root: vault, kind: "obsidian", confirmed: true, expectedRevision: await revision() });
  const source = state.connections.knowledgeSources.at(-1);
  state = await connections.connect({ name: "另一来源", root: other, kind: "markdown", confirmed: true, expectedRevision: await revision() });
  const otherSource = state.connections.knowledgeSources.at(-1);

  // 随手记：通用保存写入主库。
  const notes = [1, 2, 3, 4, 5].map((n) => ({ id: `note-${n}`, text: `## 合成随手记 ${n}\n\n保留原文字节 English🙂 ${n}\n`, at: "2026-11-10T07:00:00.000Z", format: "md1" }));
  state = await repository.write({ ...(await repository.read()), notes });

  // 个人说明建议：开 MCP 读取 → 提建议 → 预览 → 采纳（走现役模块）。
  const profile = createKnowledgeProfile(repository, { files, clock });
  await profile.setSharing({ enabled: true, confirmed: true, expectedRevision: await revision() });
  const proposal = await profile.propose({ path: "个人上下文/说明.md", original: "唯一原段落", proposed: "合成新段落", reason: "合成理由", proposer: "Synthetic" });
  const profilePreview = await profile.preview({ id: proposal.id });
  await profile.confirm({ previewId: profilePreview.previewId, confirmed: true, expectedRevision: await revision() });

  // 能力授权：Vault 写入开启（只在生成时用，授权记录不进夹具）。
  const settings = createCapabilitySettings(repository, { clock });
  const authorization = await settings.preview({ capability: "vault", enabled: true, options: { sourceId: source.id, notesFolder: "随手记", profileFolders: ["个人上下文"] } });
  await settings.apply({ token: authorization.token, operationId: authorization.operationId, confirmed: true });

  // ---- Vault 写入（scoped-text 日志） ----
  const stub = { checkMetadata: async () => ({ acl: false, xattrs: [] }) };
  const vaultWrite = createVaultWrite(repository, { settings, clock, adapters: stub });
  const applyVault = (plan, service = vaultWrite) => service.apply({ token: plan.token, operationId: plan.operationId, confirmed: true });
  const vaultOps = {};
  let plan = await vaultWrite.previewNote({ noteId: "note-1", filename: "第一.md" });
  if ((await applyVault(plan)).status !== "verified") throw new Error("V1");
  vaultOps.noteApplied = plan.operationId;
  tick();
  plan = await vaultWrite.previewNote({ noteId: "note-2", filename: "第二.md" });
  await applyVault(plan); vaultOps.noteTextChanged = plan.operationId;
  tick();
  plan = await vaultWrite.previewNote({ noteId: "note-3", filename: "第三.md" });
  await applyVault(plan);
  const rollback = await vaultWrite.rollbackPreview({ operationId: plan.operationId });
  if ((await vaultWrite.rollback({ token: rollback.token, operationId: rollback.operationId, confirmed: true })).status !== "rolled_back") throw new Error("V3");
  vaultOps.noteRolledBack = plan.operationId;
  tick();
  {
    // 回执落盘失败：文件已写，applied 回执没有，结果未知。
    const real = fs.open.bind(fs);
    const filesystem = new Proxy(fs, { get(target, key) {
      if (key === "open") return async (path, ...rest) => {
        if (String(path).includes("scoped-text-applied") && (typeof rest[0] === "number" && (rest[0] & 1) || typeof rest[0] === "string" && rest[0].includes("w")))
          throw Object.assign(new Error("合成回执失败"), { code: "EACCES" });
        return real(path, ...rest);
      };
      return target[key];
    } });
    const failing = createVaultWrite(repository, { settings, clock, adapters: { ...stub, filesystem } });
    plan = await failing.previewNote({ noteId: "note-4", filename: "第四.md" });
    if ((await applyVault(plan, failing)).status !== "unknown") throw new Error("V4");
    vaultOps.noteUnknown = plan.operationId;
  }
  tick();
  plan = await vaultWrite.previewNote({ noteId: "note-5", filename: "第五.md" });
  await applyVault(plan); vaultOps.noteDeleted = plan.operationId;
  tick();
  plan = await vaultWrite.previewProfile({ proposalId: proposal.id });
  if ((await applyVault(plan)).status !== "verified") throw new Error("V5");
  vaultOps.profileApplied = plan.operationId;
  tick();
  // 写完之后：note-2 改了正文，note-5 被删掉。
  {
    const current = await repository.read();
    await repository.write({ ...current, notes: current.notes.filter((n) => n.id !== "note-5").map((n) => n.id === "note-2" ? { ...n, text: n.text + "\n后来改过的正文\n" } : n) });
  }

  // ---- 知识整理任务 ----
  const compilation = createKnowledgeCompilation(repository, { knowledge: connections, files, clock });
  const scanOf = async (sourceId) => (await connections.scan({ sourceId })).scanId;
  async function select(src, ...paths) {
    const scanId = await scanOf(src.id), result = [];
    for (const path of paths) {
      const document = await connections.read({ sourceId: src.id, scanId, path });
      result.push({ sourceId: src.id, scanId, path, expectedSha256: document.sha256 });
    }
    return result;
  }
  const candidate = (task, extra = {}) => ({
    schema: 1, taskId: task.id, manifestHash: task.manifestHash, title: "合成候选", summary: "先界定问题，再行动。",
    claims: [{ id: "c1", text: "一次案例不能证明普遍规律。", kind: "analysis", evidenceIds: task.evidence.map((e) => e.id) }],
    conflicts: task.evidence.length > 1 ? [{ text: "两份资料的适用条件仍需核对", evidenceIds: task.evidence.map((e) => e.id) }] : [],
    unknowns: ["长期效果未知"], relations: [{ text: "方法关联", evidenceIds: [task.evidence[0].id] }], ...extra,
  });
  async function createTask(requestId, question, selections) {
    const created = await compilation.create({ question, selections, confirmed: true, requestId, expectedRevision: await revision() });
    return created.state.knowledgeTasks.find((t) => t.id === created.taskId);
  }
  async function receive(task, extra) {
    const received = await compilation.receive({ taskId: task.id, candidate: candidate(task, extra), expectedRevision: await revision() });
    return received.state.knowledgeTasks.find((t) => t.id === task.id);
  }
  tick();
  let taskA = await createTask("request-a", "两份资料说明了什么？", await select(source, "专题/判断原则.md", "专题/第二篇.md"));
  taskA = await receive(taskA);
  tick();
  taskA = await receive(taskA, { summary: "第二版综合" });
  tick();
  let taskB = await createTask("request-b", "会改的那篇说了什么？", await select(source, "专题/会改的.md"));
  taskB = await receive(taskB);
  tick();
  const taskC = await createTask("request-c", "另一来源说了什么？", await select(otherSource, "资料.md"));
  tick();
  const taskD = await createTask("request-d", "会删的那篇说了什么？", await select(source, "专题/会删的.md"));
  tick();
  await compilation.archive({ taskId: taskD.id, expectedRevision: await revision() });

  // ---- 知识写回（knowledge-writes 日志） ----
  const realJournal = createKnowledgeWriteJournal(repository.directory);
  const realWriter = createKnowledgeWriteFiles();
  let failReceipt = null, failCreate = false;
  const journal = { ...realJournal, async receipt(id, kind, at, fingerprint) {
    if (failReceipt === kind) throw failure("合成：回执落盘失败", 503);
    return realJournal.receipt(id, kind, at, fingerprint);
  } };
  const writer = { ...realWriter, async create(...args) {
    if (failCreate) throw failure("合成：目录不可写，未写入", 409);
    return realWriter.create(...args);
  } };
  const writes = createKnowledgeWriteback(repository, { settings, files, clock, journal, writer });
  const writeOps = {};
  async function save(task, filename, domain = "工作/个人") {
    const version = task.candidates.at(-1);
    const preview = await writes.preview({ taskId: task.id, versionId: version.id, targetSourceId: source.id, domain, filename });
    return { preview, result: await writes.apply({ previewId: preview.previewId, confirmed: true }) };
  }
  async function withdraw(operationId) {
    const p = await writes["rollback-preview"]({ operationId });
    return writes.rollback({ previewId: p.previewId, confirmed: true });
  }
  tick();
  writeOps.applied = (await save(taskA, "已保存.md")).result.id;
  tick();
  writeOps.rolledBack = (await save(taskA, "已撤回.md")).result.id;
  if ((await withdraw(writeOps.rolledBack)).status !== "rolled_back") throw new Error("W2");
  tick();
  writeOps.changed = (await save(taskA, "会被改.md")).result.id;
  tick();
  writeOps.missing = (await save(taskA, "会被删.md", "生活")).result.id;
  tick();
  failReceipt = "applied";
  {
    const version = taskB.candidates.at(-1);
    const preview = await writes.preview({ taskId: taskB.id, versionId: version.id, targetSourceId: source.id, domain: "工作/个人", filename: "回执未落.md" });
    await expectReject(writes.apply({ previewId: preview.previewId, confirmed: true }), "W5");
    writeOps.matchingUnverified = preview.operationId;
  }
  failReceipt = null;
  tick();
  failCreate = true;
  {
    const version = taskB.candidates.at(-1);
    const preview = await writes.preview({ taskId: taskB.id, versionId: version.id, targetSourceId: source.id, domain: "工作/个人", filename: "没写成.md" });
    await expectReject(writes.apply({ previewId: preview.previewId, confirmed: true }), "W6");
    writeOps.notApplied = preview.operationId;
  }
  failCreate = false;
  tick();
  writeOps.rollbackPending = (await save(taskB, "撤回未完.md")).result.id;
  failReceipt = "rolled-back";
  await expectReject(withdraw(writeOps.rollbackPending), "W7");
  failReceipt = null;
  // 写完之后的外部改动：改一份、删一份。
  await fs.appendFile(join(vault, "00 待整理/工作/个人/会被改.md"), "\n外部改动\n");
  await fs.rm(join(vault, "00 待整理/生活/会被删.md"));

  // ---- 维护：重新整理出新任务（basedOn） ----
  const maintenance = createKnowledgeMaintenance(repository, { compilation, files, clock });
  tick();
  const renewalPreview = await maintenance.preview({ taskId: taskA.id });
  const renewed = await maintenance.create({ previewId: renewalPreview.previewId, confirmed: true });
  const taskE = renewed.state.knowledgeTasks.find((t) => t.id === renewed.taskId);

  // ---- 剪藏：一条保存成任务，一条用 check 封闭编号 ----
  const clip = createKnowledgeClip(repository, { files, clock });
  tick();
  const clipText = (await fs.readFile(join(vault, "专题/剪藏原文.md"), "utf8"));
  const clipPreview = await clip.preview({ sourceId: source.id, path: "专题/剪藏原文.md", expectedSha256: (await select(source, "专题/剪藏原文.md"))[0].expectedSha256, excerpt: "可剪藏的一句合成摘录。" });
  const clipSaved = await clip.confirm({ operationId: clipPreview.operationId, revision: clipPreview.revision, confirmed: true });
  tick();
  const closedId = randomUUID();
  if ((await clip.check({ operationId: closedId })).status !== "not_started") throw new Error("clip closed");
  if (!clipText.includes("可剪藏")) throw new Error("clip text");

  // ---- 断开另一来源（任务 C 的来源授权失效） ----
  tick();
  await connections.remove({ sourceId: otherSource.id, confirmed: true, expectedRevision: await revision() });

  // 整理任务的来源也在之后变了：任务 B 的原文被改，任务 D 的原文被删。
  await fs.appendFile(join(vault, "专题/会改的.md"), "\n外部改动\n");
  await fs.rm(join(vault, "专题/会删的.md"));

  // ---- 导出 ----
  const finalState = await repository.read();
  await repository.close();
  const wanted = /^(scoped-text-(prepared|applied|rollback-started|rolled-back)|knowledge-writes|knowledge-clip-closed)$/;
  const dataFiles = {};
  for (const folder of (await fs.readdir(data)).filter((name) => wanted.test(name)).sort())
    for (const name of (await fs.readdir(join(data, folder))).sort())
      dataFiles[`${folder}/${name}`] = await fs.readFile(join(data, folder, name), "utf8");
  const vaultFiles = {};
  async function walk(dir) {
    for (const entry of (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path);
      else vaultFiles[relative(base, path)] = await fs.readFile(path, "utf8");
    }
  }
  await walk(vault); await walk(other);
  const directories = [];
  for (const root of [vault, other]) {
    directories.push(relative(base, root));
    const stack = [root];
    while (stack.length) {
      const dir = stack.pop();
      for (const entry of await fs.readdir(dir, { withFileTypes: true }))
        if (entry.isDirectory()) { directories.push(relative(base, join(dir, entry.name))); stack.push(join(dir, entry.name)); }
    }
  }
  const out = {
    说明: "#163 删实现前用当时的真实代码生成的主库与本机记录。<BASE> 代表生成时的临时目录；目录身份、文件指纹和依赖它们的摘要在测试里按新目录重新绑定。",
    generatedAt: new Date(clock()).toISOString(),
    ids: {
      sourceId: source.id, otherSourceId: otherSource.id, proposalId: proposal.id,
      vault: vaultOps, writes: writeOps,
      tasks: { a: taskA.id, b: taskB.id, c: taskC.id, d: taskD.id, e: taskE.id, clip: clipSaved.taskId },
      clip: { saved: clipPreview.operationId, closed: closedId },
    },
    directories: directories.sort(),
    vaultFiles,
    state: finalState,
    dataFiles,
  };
  const text = JSON.stringify(out, null, 1).replaceAll(base, "<BASE>");
  await fs.writeFile(OUT, text + "\n");
  console.log(`已写 ${relative(process.cwd(), OUT)}：${Object.keys(dataFiles).length} 个记录文件，${finalState.knowledgeTasks.length} 个任务`);
} finally {
  await fs.rm(base, { recursive: true, force: true });
}
