// 全合成：spawn、进程组kill、网络listen/connect、文件写均为桩。模型 HTTP 与钥匙串的用例随实现删除（#165）。
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createScopedTextOperations } from "../server/scoped-text-operations.mjs";
import { createScopedTextFiles } from "../server/scoped-text-files.mjs";
import { createScopedTextJournal } from "../server/scoped-text-journal.mjs";
import { createLaunchAgentPlan, execLaunchctl, createLaunchAgentAdapter } from "../server/launch-agent.mjs";
const hash = value => createHash("sha256").update(value).digest("hex");
const fakeKey = "fixture_api_key_only_123456";
const counts = { spawn: 0, kill: 0, listen: 0, connect: 0, write: 0 };
function textFixture() {
  let file = null, inode = 0, disabled = false, link = false, failApplied = false;
  const records = new Map(), applied = new Map(), undone = new Map();
  const target = { identity: "fixture-root-id", parentIdentity: "fixture-parent-id", displayPath: "Vault/notes/合成.md" };
  const inspect = async () => { if (link) throw new Error("链接拒绝"); return file ? { ...file } : null; };
  const write = text => { counts.write++; file = { content: text, sha256: hash(text), fingerprint: "inode-" + (++inode), parentIdentity: target.parentIdentity }; };
  const api = createScopedTextOperations({
    async resolveTarget(ref) { if (ref !== "fixture-note" || link) throw new Error("越界或链接"); return target; },
    inspect, async create(_t, text) { if (file) throw new Error("冲突"); write(text); }, async replace(_t, expected, text) { if (file?.fingerprint !== expected.fingerprint) throw new Error("身份变化"); write(text); },
    async remove(_t, expected) { if (file?.fingerprint !== expected.fingerprint) throw new Error("身份变化"); counts.write++; file = null; },
    async assertEnabled() { if (disabled) throw new Error("默认关闭"); return { generation: 1 }; }, revision: async () => 1,
    journal: { async read(id) { return records.get(id); }, async prepare(r) { assert.equal(records.has(r.id), false); records.set(r.id, structuredClone(r)); },
      async applied(id, r) { if (failApplied) throw new Error("回执写失败"); applied.set(id, r); }, async appliedReceipt(id) { return applied.get(id); },
      async rollbackStarted() {}, async rolledBack(id, r) { undone.set(id, r); }, async rolledBackReceipt(id) { return undone.get(id); } },
  });
  return { api, mutate: write, setDisabled: value => { disabled = value; }, setLink: value => { link = value; }, setFailApplied: value => { failApplied = value; }, file: () => file };
}
test("Vault新建预览确认备份回读回滚，重复apply不再写", async () => {
  const f = textFixture(), p = await f.api.preview({ capability: "vault", targetRef: "fixture-note", mode: "create", text: "合成随手记" });
  const r = await f.api.apply({ token: p.token, operationId: p.operationId }); assert.equal(r.status, "verified");
  const n = counts.write; await f.api.apply({ token: p.token, operationId: p.operationId }); assert.equal(counts.write, n);
  const u = await f.api.rollbackPreview(p.operationId); const rolled = await f.api.rollback(u); assert.equal(rolled.status, "rolled_back");
  assert.equal(f.file(), null); assert.equal((await f.api.check(p.operationId)).status, "rolled_back");
});
test("Vault关闭、越界、链接、同名冲突拒绝，零写", async () => {
  const f = textFixture(); f.setDisabled(true);
  await assert.rejects(f.api.preview({ capability: "vault", targetRef: "fixture-note", mode: "create", text: "合成" }));
  f.setDisabled(false); await assert.rejects(f.api.preview({ capability: "vault", targetRef: "../real", mode: "create", text: "合成" }));
  f.setLink(true); await assert.rejects(f.api.preview({ capability: "vault", targetRef: "fixture-note", mode: "create", text: "合成" }));
  f.setLink(false); f.mutate("现有合成文本");
  await assert.rejects(f.api.preview({ capability: "vault", targetRef: "fixture-note", mode: "create", text: "合成" }), { code: "NAME_CONFLICT" });
});
test("个人说明只做唯一精确替换，原文备份与恢复", async () => {
  const f = textFixture(); f.mutate("A\n原段落\nB");
  const p = await f.api.preview({ capability: "vault", targetRef: "fixture-note", mode: "exact-segment", beforeSegment: "原段落", replacement: "新段落" });
  assert.equal(p.before, "A\n原段落\nB"); assert.equal(p.after, "A\n新段落\nB");
  assert.equal((await f.api.apply({ token: p.token, operationId: p.operationId })).status, "verified");
  await f.api.rollback(await f.api.rollbackPreview(p.operationId)); assert.equal(f.file().content, "A\n原段落\nB");
  f.mutate("重复重复"); await assert.rejects(f.api.preview({ capability: "vault", targetRef: "fixture-note", mode: "exact-segment", beforeSegment: "重复", replacement: "新" }), { code: "AMBIGUOUS_SEGMENT" });
});
test("写后日志未知先查不能盲写；同字节换inode不可回滚", async () => {
  const f = textFixture(), p = await f.api.preview({ capability: "vault", targetRef: "fixture-note", mode: "create", text: "合成" });
  f.setFailApplied(true); assert.equal((await f.api.apply({ token: p.token, operationId: p.operationId })).status, "unknown");
  const n = counts.write; await f.api.apply({ token: p.token, operationId: p.operationId }); assert.equal(counts.write, n);
  assert.equal((await f.api.check(p.operationId)).status, "unknown"); await assert.rejects(f.api.rollbackPreview(p.operationId));
  const g = textFixture(), q = await g.api.preview({ capability: "vault", targetRef: "fixture-note", mode: "create", text: "合成" });
  await g.api.apply({ token: q.token, operationId: q.operationId }); g.mutate("合成"); await assert.rejects(g.api.rollbackPreview(q.operationId));
});
test("常驻plist固定Node/Label/5178，参数数组正确转义，不含Key或Shell", () => {
  const p = createLaunchAgentPlan({ verifiedNodePath: "/fixture/node/bin/node", verifiedProjectRoot: "/fixture/项目 & 夹",
    verifiedDataDirectory: "/fixture/数据", verifiedLogDirectory: "/fixture/logs", verifiedHome: "/fixture/home", uid: 501 });
  assert.deepEqual(p.programArguments, ["/fixture/node/bin/node", "/fixture/项目 & 夹/server/index.mjs"]);
  assert.ok(p.plist.includes("项目 &amp; 夹")); assert.ok(p.plist.includes("<string>5178</string>"));
  assert.equal(p.label, "cn.personal-ai-workbench.server"); assert.ok(!p.plist.includes(fakeKey)); assert.ok(!p.plist.includes("/bin/sh"));
  assert.ok(!p.plist.includes("AssociatedBundleIdentifiers"));
});
test("常驻使用固定应用内 Node 时保留日历权限身份", () => {
  const home = "/fixture/home";
  const p = createLaunchAgentPlan({ verifiedNodePath: `${home}/Library/Application Support/PersonalAIWorkbench/WorkbenchServer.app/Contents/MacOS/node`,
    verifiedProjectRoot: "/fixture/project", verifiedDataDirectory: "/fixture/data", verifiedLogDirectory: "/fixture/logs", verifiedHome: home, uid: 501 });
  assert.match(p.plist, /<key>AssociatedBundleIdentifiers<\/key><string>cn\.personal-ai-workbench\.server<\/string>/);
});
test("常驻现有5178不停止不绕过，分开报告已安装/加载/健康", async () => {
  const plan = createLaunchAgentPlan({ verifiedNodePath: "/fixture/node", verifiedProjectRoot: "/fixture/project", verifiedDataDirectory: "/fixture/data",
    verifiedLogDirectory: "/fixture/logs", verifiedHome: "/fixture/home", uid: 501 });
  let file = null, commands = [];
  const a = createLaunchAgentAdapter({ run: async args => { commands.push(args); throw Object.assign(new Error("合成未加载"), { exitCode: 113 }); },
    inspectPlist: async () => file, prepared: async () => {}, writePlist: async () => { file = { sha256: hash(plan.plist) }; },
    recordResult: async () => {}, portOccupied: async () => true, inspectBinding: async () => {}, assertEnabled: async () => {} });
  const r = await a.install({ plan, operationId: "fixture-daemon" });
  assert.equal(r.installed, true); assert.equal(r.loaded, false); assert.equal(r.healthy, null); assert.equal(r.status, "waiting_for_user_restart");
  assert.deepEqual(commands, [["print", "gui/501/cn.personal-ai-workbench.server"]]);
});
test("launchctl执行固定系统程序与argv，不运行真实命令", async () => {
  const r = await execLaunchctl(["print", "gui/501/cn.personal-ai-workbench.server"], { execFile(file, args, opts, callback) {
    assert.equal(file, "/bin/launchctl"); assert.equal(opts.shell, false); assert.deepEqual(args, ["print", "gui/501/cn.personal-ai-workbench.server"]); callback(null, "合成loaded");
  } });
  assert.equal(r, "合成loaded");
});
test("具体文件适配+持久journal仅合成目录：新建/重开/check/恢复/越界/链接", async () => {
  const { readConfigFile, atomicReplaceConfig } = await import("../server/config-file.mjs");
  const { createConfigJournal } = await import("../server/config-journal.mjs");
  const base = await fs.mkdtemp(join(dirname(fileURLToPath(import.meta.url)), "fixture-private-"));
  try {
    const root = join(base, "synthetic-vault"), journalRoot = join(base, "synthetic-journal");
    await fs.mkdir(root, { mode: 0o700 }); await fs.mkdir(join(root, "notes"), { mode: 0o700 });
    await fs.mkdir(journalRoot, { mode: 0o700 });
    const stat = await fs.lstat(root), rootIdentity = hash(root + ":" + [stat.dev, stat.ino, stat.birthtimeMs, stat.uid, stat.mode & 0o777].join(":"));
    let rel = "notes/合成.md", linked = false;
    const fileApi = createScopedTextFiles({
      async registeredTarget(ref) {
        assert.equal(ref, "fixture-note");
        return { kind: "note", root, rootIdentity, relativePath: rel, allowedSubdirectory: "notes" };
      }, readConfigFile, atomicReplaceConfig,
      checkMetadata: async (_path, options) => options?.preserve || { provenance: null },
    });
    const build = () => createScopedTextOperations({ ...fileApi,
      journal: createScopedTextJournal(journalRoot, { createConfigJournal }), assertEnabled: async () => ({ generation: 1 }), revision: async () => 1 });
    const api = build(), p = await api.preview({ capability: "vault", targetRef: "fixture-note", mode: "create", text: "合成持久文本" });
    assert.equal((await api.apply({ token: p.token, operationId: p.operationId })).status, "verified");
    const reopened = build();
    assert.equal((await reopened.check(p.operationId)).status, "verified");
    assert.equal((await reopened.rollback(await reopened.rollbackPreview(p.operationId))).status, "rolled_back");
    assert.equal((await build().check(p.operationId)).status, "rolled_back");
    await fs.writeFile(join(root, "notes/合成.md"), "A\n原段落\nB", { mode: 0o600 });
    const q = await build().preview({ capability: "vault", targetRef: "fixture-note", mode: "exact-segment", beforeSegment: "原段落", replacement: "新段落" });
    await assert.rejects(build().apply({ token: q.token, operationId: q.operationId }), { code: "PREVIEW_EXPIRED" });
    assert.equal((await build().check(q.operationId)).status, "not_started");
    // 预览token不跨进程；旧token禁止写，再查询得not_started。重新预览才可执行。
    const same = build(), s = await same.preview({ capability: "vault", targetRef: "fixture-note", mode: "exact-segment", beforeSegment: "原段落", replacement: "新段落" });
    assert.equal((await same.apply({ token: s.token, operationId: s.operationId })).status, "verified");
    const again = build(); assert.equal((await again.rollback(await again.rollbackPreview(s.operationId))).status, "rolled_back");
    assert.equal(await fs.readFile(join(root, "notes/合成.md"), "utf8"), "A\n原段落\nB");
    rel = "../outside.md"; await assert.rejects(fileApi.resolveTarget("fixture-note"));
    rel = "notes/.env"; await assert.rejects(fileApi.resolveTarget("fixture-note"));
    rel = "notes/linked.md"; await fs.symlink(join(root, "notes/合成.md"), join(root, rel)); linked = true;
    const t = await fileApi.resolveTarget("fixture-note"); await assert.rejects(fileApi.inspect(t));
    assert.equal(linked, true);
    const preparedNames = await fs.readdir(join(journalRoot, "scoped-text-prepared")); assert.ok(preparedNames.length > 0);
    for (const name of preparedNames) assert.equal((await fs.stat(join(journalRoot, "scoped-text-prepared", name))).mode & 0o777, 0o600);
    assert.equal((await fs.stat(join(journalRoot, "scoped-text-prepared"))).mode & 0o777, 0o700);
  } finally { await fs.rm(base, { recursive: true, force: true }); } // 只删本测试新建合成根，绝不扫真实目录。
});
