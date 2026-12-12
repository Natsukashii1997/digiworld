// Agent 终端配置：只读查看当前设置，核对旧写入记录。写入、撤回从 2026-11-20 起回 410，实现随 #167 删除；
// 数据目录 config-operations 里的旧记录照旧能读、能核对。
import fs from "node:fs/promises";
import { join } from "node:path";
import { digest, failure } from "./repository.mjs";
import { inspectConfigDocument } from "./config-document.mjs";
import { readConfigFile } from "./config-file.mjs";
import { createConfigJournal } from "./config-journal.mjs";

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
    !fields.every((k) => Object.hasOwn(input, k))
  )
    throw failure("配置请求字段无效");
  for (const k of fields) {
    const v = input[k];
    if (typeof v !== "string" || !v || v.length > 100 || /[\x00-\x1f\x7f]/.test(v))
      throw failure("配置参数无效");
  }
}
function targetOf(state, id, expected) {
  const target = state?.connections?.agentTargets?.find((t) => t.id === id);
  if (!target) throw failure("管理目标已不存在", 409);
  if (
    !["codex", "hermes"].includes(target.agentId) ||
    target.program.kind !== "CLI"
  )
    throw failure("此目标暂不支持终端配置管理", 400);
  if (expected && signature(target) !== expected)
    throw failure("目标绑定已变化，请重新读取配置", 409);
  return target;
}
function textOf(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw failure("配置不是有效UTF-8，未读取正文", 400);
  }
}

export function createAgentConfig(
  repository,
  adapters,
  { clock = Date.now, filesystem = fs } = {},
) {
  const journal = createConfigJournal(repository.directory, { filesystem });
  const at = () => new Date(clock()).toISOString();
  async function scope(target, expected) {
    let inventory;
    try {
      inventory = await adapters.inspectAgentInventory(target.agentId);
    } catch {
      throw failure("目标目录检查未完成，不能读取配置", 409);
    }
    if (inventory.errors.length || inventory.truncated)
      throw failure("目标目录检查未完成，不能读取配置", 409);
    const home = inventory.homes.find(
      (h) =>
        h.id === target.home.id &&
        h.path === target.home.path &&
        !h.source.includes("用户共享"),
    );
    if (
      !home ||
      home.status !== "present" ||
      home.errors.length ||
      !home.identity
    )
      throw failure("目标Home不可用", 409);
    const homeSignature = digest(home.identity);
    if (expected && homeSignature !== expected)
      throw failure("目标目录身份已变化，请重新读取配置", 409);
    return {
      homeSignature,
      path: join(
        home.path,
        target.agentId === "codex" ? "config.toml" : "config.yaml",
      ),
    };
  }
  async function source(state, id, expected) {
    const target = targetOf(state, id, expected?.targetSignature);
    const place = await scope(target, expected?.homeSignature);
    const file = await readConfigFile(place.path, { filesystem });
    await scope(target, place.homeSignature);
    return { target, ...place, file, text: textOf(file.bytes) };
  }
  function summary(row) {
    return {
      id: row.id,
      targetId: row.targetId,
      agentId: row.agentId,
      key: row.key,
      kind: row.kind,
      restores: row.restores,
      beforeValue: row.beforeValue,
      afterValue: row.afterValue,
      at: row.at,
      completedAt: row.completedAt || null,
      adoption: "unverified",
    };
  }
  async function checkOperation(row, state) {
    try {
      const value = await source(state, row.targetId, row);
      const status =
        value.file.mode !== row.mode ||
        value.file.uid !== row.uid ||
        value.file.gid !== row.gid
          ? "changed"
          : value.file.hash === row.afterHash
            ? "matches_after"
            : value.file.hash === row.beforeHash
              ? "matches_before"
              : "changed";
      return {
        ...summary(row),
        status,
        checkedAt: at(),
        path: value.path,
        message:
          status === "matches_after"
            ? "当前文件符合修改后内容；运行采用未验证"
            : status === "matches_before"
              ? "当前文件符合修改前内容；不会重放旧操作"
              : "文件已有其他变动，不能覆盖或恢复旧版本",
      };
    } catch {
      return {
        ...summary(row),
        status: "unknown",
        checkedAt: at(),
        message: "无法核验当前目标或文件，请检查目标与访问范围；未自动重试",
      };
    }
  }
  return {
    async inspect(input) {
      shape(input, ["targetId"]);
      return repository.withSnapshot({}, async (state) => {
        const value = await source(state, input.targetId);
        const view = inspectConfigDocument(value.target.agentId, value.text);
        return {
          ...view,
          targetId: input.targetId,
          path: value.path,
          at: at(),
          revision: state.revision,
          adoption: "unverified",
          scope: "Home",
        };
      });
    },
    async check(input) {
      shape(input, ["id"]);
      const row = await journal.get(input.id);
      if (!row) throw failure("没有找到此配置操作", 404);
      return repository.withSnapshot({}, (state) => checkOperation(row, state));
    },
    async history(input) {
      shape(input, ["targetId"]);
      const rows = await journal.list();
      return {
        items: rows
          .filter((r) => r.targetId === input.targetId)
          .map((r) => ({ ...summary(r), status: "unchecked" })),
      };
    },
  };
}
