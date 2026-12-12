import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { digest, failure } from "./repository.mjs";
import { discoverSkills, readLocalSkill } from "./skill-files.mjs";
import {materializeSkillVersion} from "../src/skill-version.js";
import {skillMediaReader} from "./skill-version-media.mjs";
import { compareSkillCopy } from "../src/skill-copy-diff.js";

const signature = (t) =>
  digest(
    JSON.stringify([
      t.agentId,
      t.program.path,
      t.program.kind,
      t.home.id,
      t.home.path,
      t.bindingId || null,
    ]),
  );
function shape(input, fields) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).length !== fields.length ||
    Object.keys(input).some((key) => !fields.includes(key))
  )
    throw failure("副本请求字段无效");
  for (const field of fields)
    if (typeof input[field] !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(input[field]))
      throw failure("副本身份或主库版本无效");
}

// A relationship is a fixed-version pointer, never an install or activation claim.
// 副本关联只剩查找候选与核对旧关联。预览、关联、解除从 2026-11-20 起回 410，实现随 #167 删除；
// 主库里已有的 skillCopies 照旧能读、能校验、能核对。查找返回的令牌原来给预览用，现在只是原样保留的返回字段。
export function createSkillCopies(repository, adapters, clock = Date.now) {
  const at = () => new Date(clock()).toISOString();
  function selection(state, input) {
    const target = state?.connections?.agentTargets?.find(
      (t) => t.id === input.targetId,
    );
    if (!target) throw failure("管理目标已不存在，请重新选择", 409);
    const asset = state.assets.find(
      (a) => a.id === input.assetId && a.type === "Skill" && !a.archived,
    );
    const version = asset?.versions.find((v) => v.id === input.versionId);
    if (!version) throw failure("Skill 或固定版本不可用，请重新选择", 409);
    return {
      target,
      asset,
      version,
      versionNumber: asset.versions.indexOf(version) + 1,
    };
  }
  async function scope(target) {
    const inventory = await adapters.inspectAgentInventory(target.agentId);
    if (inventory.errors.length || inventory.truncated)
      throw failure("目标目录检查不完整，请稍后重试", 409);
    const home = inventory.homes.find(
      (h) =>
        h.id === target.home.id &&
        h.path === target.home.path &&
        !h.source.includes("用户共享"),
    );
    if (!home || home.status === "missing")
      throw failure("目标 Home 目录不存在", 404);
    if (home.status !== "present" || home.errors.length || !home.identity)
      throw failure("无法核验目标 Home 目录", 403);
    const roots = home.skills.filter(
      (r) => r.path === join(home.path, "skills"),
    );
    if (!roots.length || roots.every((r) => r.status === "missing"))
      throw failure("目标 Skills 目录不存在", 404);
    if (roots.some((r) => r.status !== "present" || !r.identity))
      throw failure("无法核验目标 Skills 目录", 403);
    return {
      roots: roots.map((r) => r.path),
      signature: digest(
        JSON.stringify([home.identity, roots.map((r) => [r.path, r.identity])]),
      ),
    };
  }
  async function verifiedScope(target, expected) {
    const current = await scope(target);
    if (expected && expected.signature !== current.signature)
      throw failure("目标目录身份已变化，请重新预览", 409);
    return current;
  }
  return {
    async discover(input) {
      shape(input, ["assetId", "versionId", "targetId"]);
      const state = await repository.read(),
        { target } = selection(state, input),
        targetScope = await scope(target);
      const result = await discoverSkills(targetScope.roots);
      await verifiedScope(target, targetScope);
      return {
        ...result,
        token: randomUUID(),
        expiresAt: new Date(clock() + 300000).toISOString(),
        revision: state.revision,
        at: at(),
      };
    },
    async check(input) {
      shape(input, ["id"]);
      const state = await repository.read(),
        copy = state?.connections?.skillCopies?.find((c) => c.id === input.id);
      if (!copy) throw failure("副本关联已不存在", 404);
      const asset = state.assets.find((a) => a.id === copy.assetId),
        version = asset?.versions.find((v) => v.id === copy.versionId);
      const base = {
        id: copy.id,
        at: at(),
        location: copy.location,
        versionId: copy.versionId,
        versionNumber: version ? asset.versions.indexOf(version) + 1 : null,
        hasNewVersion: Boolean(
          version && asset.versions.at(-1).id !== version.id,
        ),
      };
      const result = (status, message, extra = {}) => ({
        ...base,
        status,
        message,
        ...extra,
      });
      const target = state.connections.agentTargets?.find(
        (t) => t.id === copy.targetId,
      );
      if (!target)
        return result("target_missing", "管理目标已解除；原目录未修改");
      if (signature(target) !== copy.targetSignature)
        return result("target_changed", "管理目标已改绑，请重新关联");
      if (!version || asset.type !== "Skill" || asset.archived)
        return result("asset_unavailable", "资产或固定版本不可用");
      try {
        const targetScope = await scope(target);
        if (
          targetScope.signature !== copy.scopeSignature ||
          !targetScope.roots.includes(copy.root)
        )
          return result("target_changed", "目标目录身份已变化，请重新关联");
        const pkg = await readLocalSkill(targetScope.roots, copy.location);
        if (pkg.location !== copy.location)
          return result("blocked", "关联路径已指向其他位置，请重新关联");
        await verifiedScope(target, targetScope);
        const comparison = compareSkillCopy((await materializeSkillVersion(version,{readMedia:adapters.readReverseMedia||skillMediaReader(repository)})).files, pkg.files);
        if ((await repository.read()).revision !== state.revision)
          return result("blocked", "核对期间主库已变化，请重新核对");
        return result(
          comparison.status,
          {
            identical: "文件内容与已知权限一致；不代表已启用",
            different: "副本与固定版本存在差异",
            unverified: "内容一致，部分权限尚无法核验",
          }[comparison.status],
          { comparison },
        );
      } catch (error) {
        return result(
          error.status === 404 ? "missing" : "blocked",
          error.message || "副本核对失败",
        );
      }
    },
  };
}
