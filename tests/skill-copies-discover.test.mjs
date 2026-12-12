// Skill 副本只剩 discover、check（#167 删 preview、bind、remove）。discover 的目标范围约束仍是现役保护：
// 目录检查不完整不能推断「不存在」、共享 Home 不能当个人 Skill 目录、客户端不能自带 path / roots、targetId 必须合法。
// 原用例在已删的 tests/skill-copies.test.mjs 里（#169 审查 DW167-P2-01），这里只搬回 discover 这一条，合成目录。
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openRepository } from "../server/repository.mjs";
import { createSkillCopies } from "../server/skill-copies.mjs";
import { inspectAgentInventory } from "../server/agent-inventory.mjs";
import { readLocalSkill } from "../server/skill-files.mjs";
import { seed, makeAsset } from "../src/store.js";

async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "guiji-copies-discover-")));
  const home = join(base, "user"), root = join(home, ".codex", "skills"), source = join(root, "example");
  await mkdir(join(source, "assets"), { recursive: true });
  await writeFile(join(source, "SKILL.md"), "---\nname: example\n---\n# 完整包\n");
  await writeFile(join(home, ".codex", "config.toml"), "PRIVATE CONFIG SENTINEL\n");
  const original = await readLocalSkill([root], source);
  const asset = makeAsset({ type: "Skill", title: "测试 Skill", files: original.files, content: original.content });
  const repository = await openRepository(join(base, "db"));
  await repository.write({ ...seed(), assets: [asset] }, { initialize: true });
  const adapters = { inspectAgentInventory: (agentId) => inspectAgentInventory(agentId, { home, environment: {} }) };
  const inventory = await adapters.inspectAgentInventory("codex");
  const h = inventory.homes.find((item) => item.path === join(home, ".codex"));
  const at = "2026-09-26T00:00:00Z";
  const target = { schema: 1, id: "target-one", agentId: "codex", label: "合成 Codex",
    program: { path: join(base, "codex"), kind: "CLI" }, home: { id: h.id, path: h.path, label: h.label }, createdAt: at, updatedAt: at };
  await repository.updateConnections(() => ({ roots: [], projects: [], agents: [],
    github: { status: "not_connected", login: "", message: "", at: "" }, projectScannedAt: "", agentScannedAt: "",
    errors: [], truncated: false, agentTargets: [target] }));
  const manager = createSkillCopies(repository, adapters, () => Date.parse(at));
  t.after(async () => { await repository.close(); await rm(base, { recursive: true, force: true }); });
  return { root, source, repository, manager, adapters, input: { assetId: asset.id, versionId: asset.versions[0].id, targetId: target.id } };
}

test("副本发现：正常目标列出候选；目录检查不完整、共享 Home、客户端自带路径、非法目标编号都拒绝，主库不变", async (t) => {
  const f = await fixture(t), before = await f.repository.read(), inspect = f.adapters.inspectAgentInventory;
  const ok = await f.manager.discover(f.input);
  assert.deepEqual(ok.items.map((item) => [item.name, item.status]), [["example", "candidate"]]);
  f.adapters.inspectAgentInventory = async (id) => ({ ...(await inspect(id)), truncated: true });
  await assert.rejects(f.manager.discover(f.input), { status: 409 });
  f.adapters.inspectAgentInventory = async (id) => { const value = await inspect(id); value.homes[0].source = "用户共享"; return value; };
  await assert.rejects(f.manager.discover(f.input), { status: 404 });
  f.adapters.inspectAgentInventory = inspect;
  for (const input of [{ ...f.input, path: f.source }, { ...f.input, roots: [f.root] }, { ...f.input, targetId: "../outside" }])
    await assert.rejects(f.manager.discover(input), { status: 400 });
  assert.deepEqual(await f.repository.read(), before);
});
