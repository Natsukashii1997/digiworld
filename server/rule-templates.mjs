// 规则模板：只核对旧的装入记录、列出各项目文件的装入情况（资产删除靠它挡住装过的模板）。
// 装入、升级、撤回从 2026-11-20 起回 410，实现随 #167 删除；数据目录 rule-operations 里的旧记录照旧能读、能校验、能核对。
import fs from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { failure } from "./repository.mjs";
import { readConfigFile } from "./config-file.mjs";
import { createConfigJournal } from "./config-journal.mjs";

const RULE_FILES = ["AGENTS.md", "CLAUDE.md"];
const LIMIT = 256 * 1024;
// 操作记录存区块前后两段（各 ≤ 256 KiB），读取上限 1 MiB（D-R6）。
const RECORD_LIMIT = 1024 * 1024;
const identifier = (v) => typeof v === "string" && /^[A-Za-z0-9-]{1,100}$/.test(v);
const bytes = (text) => Buffer.byteLength(text);

// ---------- 操作记录 ----------

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hash = /^[a-f0-9]{64}$/;
const ROW_KEYS = [
  "schema",
  "id",
  "kind",
  "restores",
  "projectId",
  "root",
  "file",
  "path",
  "assetId",
  "versionId",
  "previousAssetId",
  "previousVersionId",
  "action",
  "drift",
  "beforeHash",
  "afterHash",
  "mode",
  "uid",
  "gid",
  "patch",
  "at",
];
const rowInvalid = () =>
  failure("规则模板变更记录无效或不可访问，已停止变更；请保留本机记录。", 503);
const safeText = (v, max) =>
  typeof v === "string" && v.length <= max && !/[\x00-\x1f\x7f]/.test(v);
const optionalId = (v) => v === null || identifier(v);
const owner = (v) => Number.isSafeInteger(v) && v >= 0 && v <= 0xffffffff;

function validateRuleOperation(r) {
  if (
    !r ||
    typeof r !== "object" ||
    Array.isArray(r) ||
    Object.keys(r).length !== ROW_KEYS.length ||
    !ROW_KEYS.every((k) => Object.hasOwn(r, k))
  )
    throw rowInvalid();
  const created = r.action === "create";
  const p = r.patch;
  if (
    r.schema !== 1 ||
    !uuid.test(r.id) ||
    !["apply", "restore"].includes(r.kind) ||
    (r.kind === "apply" ? r.restores !== null : !uuid.test(r.restores)) ||
    !["create", "append", "upgrade", "restore"].includes(r.action) ||
    (r.kind === "restore") !== (r.action === "restore") ||
    !safeText(r.projectId, 200) ||
    !r.projectId ||
    !safeText(r.root, 4096) ||
    !isAbsolute(r.root) ||
    !RULE_FILES.includes(r.file) ||
    !safeText(r.path, 4096) ||
    !isAbsolute(r.path) ||
    resolve(r.path) !== r.path ||
    !r.path.endsWith("/" + r.file) ||
    ![r.assetId, r.versionId, r.previousAssetId, r.previousVersionId].every(
      optionalId,
    ) ||
    (r.kind === "apply" && (!r.assetId || !r.versionId)) ||
    typeof r.drift !== "boolean" ||
    (created ? r.beforeHash !== null : !hash.test(r.beforeHash)) ||
    !hash.test(r.afterHash) ||
    r.beforeHash === r.afterHash ||
    (created
      ? r.mode !== null || r.uid !== null || r.gid !== null
      : !Number.isInteger(r.mode) ||
        r.mode < 0 ||
        r.mode > 0o777 ||
        !owner(r.uid) ||
        !owner(r.gid)) ||
    typeof r.at !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(r.at) ||
    !p ||
    typeof p !== "object" ||
    Object.keys(p).length !== 3 ||
    !Number.isSafeInteger(p.offset) ||
    p.offset < 0 ||
    p.offset > LIMIT ||
    typeof p.before !== "string" ||
    typeof p.after !== "string" ||
    bytes(p.before) > LIMIT ||
    bytes(p.after) > LIMIT ||
    p.before === p.after
  )
    throw rowInvalid();
  return r;
}

// ---------- 服务 ----------

function shape(input, fields) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).length !== fields.length ||
    !fields.every((k) => Object.hasOwn(input, k))
  )
    throw failure("规则模板请求字段无效");
  for (const k of fields)
    if (!(safeText(input[k], 200) && input[k].length > 0)) throw failure("规则模板参数无效");
}
function fileFailure(error) {
  const status = error?.status;
  if (status === 404) return null;
  if (status === 413) return failure("目标文件超过 256 KiB，未装入", 413);
  if (status === 409) return failure("目标文件在读取期间变化，请重新预览", 409);
  if (status === 403 || status === 400)
    return failure(
      "目标文件须为本人所有、无链接及特殊权限的普通文件，路径中不能有链接",
      403,
    );
  return failure("无法安全读取目标文件", 503);
}
async function readTarget(path, filesystem) {
  try {
    return await readConfigFile(path, { filesystem });
  } catch (error) {
    const mapped = fileFailure(error);
    if (mapped) throw mapped;
    return null;
  }
}
export function createRuleTemplates(
  repository,
  { clock = Date.now, filesystem = fs } = {},
) {
  const journal = createConfigJournal(repository.directory, {
    filesystem,
    folder: "rule-operations",
    validate: validateRuleOperation,
    label: "规则模板",
    readLimit: RECORD_LIMIT,
  });
  const at = () => new Date(clock()).toISOString();

  function summary(row) {
    return {
      id: row.id,
      kind: row.kind,
      action: row.action,
      restores: row.restores,
      projectId: row.projectId,
      root: row.root,
      file: row.file,
      path: row.path,
      assetId: row.assetId,
      versionId: row.versionId,
      previousAssetId: row.previousAssetId,
      previousVersionId: row.previousVersionId,
      drift: row.drift,
      at: row.at,
      completedAt: row.completedAt || null,
    };
  }
  async function checkOperation(row) {
    try {
      const file = await readTarget(row.path, filesystem);
      const sameOwner =
        !file ||
        row.mode === null ||
        (file.mode === row.mode && file.uid === row.uid && file.gid === row.gid);
      const status = !file
        ? row.beforeHash === null
          ? "matches_before"
          : "changed"
        : !sameOwner
          ? "changed"
          : file.hash === row.afterHash
            ? "matches_after"
            : file.hash === row.beforeHash
              ? "matches_before"
              : "changed";
      return {
        ...summary(row),
        status,
        checkedAt: at(),
        message:
          status === "matches_after"
            ? "文件符合本次写入后的内容"
            : status === "matches_before"
              ? "文件符合写入前的内容；不会重放旧操作"
              : "文件之后有其他改动，不能覆盖或撤回",
      };
    } catch {
      return {
        ...summary(row),
        status: "unknown",
        checkedAt: at(),
        message: "无法核验目标文件，请检查访问范围；未自动重试",
      };
    }
  }
  return {
    // 核对经过主库串行队列：排在它前面的写入（含同一操作）结束后才读文件，
    // 不会在 rename 前给出“写入前”的结论（D-R5）。
    async check(input) {
      shape(input, ["id"]);
      if (!uuid.test(input.id)) throw failure("操作标识无效");
      return repository.withSnapshot({}, async () => {
        const row = await journal.get(input.id);
        if (!row) throw failure("没有找到这次写入记录", 404);
        return checkOperation(row);
      });
    },
    // 每个项目目录下的每个文件：当前版本只取最近一次“已完成”的写入（D-R4）；
    // 比它更新、却没有完成回执的写入单列为 pending，不冒充已装版本。不读取项目文件。
    async installs(input) {
      shape(input, []);
      const done = new Map(),
        open = new Map();
      for (const row of await journal.list()) {
        const key = `${row.projectId}\0${row.root}\0${row.file}`;
        const bucket = row.completedAt ? done : open;
        const stamp = row.completedAt || row.at;
        const current = bucket.get(key);
        if (!current || stamp > (current.completedAt || current.at)) bucket.set(key, row);
      }
      const items = [];
      for (const key of new Set([...done.keys(), ...open.keys()])) {
        const base = done.get(key),
          waiting = open.get(key);
        const pending =
          waiting && (!base || waiting.at >= base.at)
            ? {
                id: waiting.id,
                kind: waiting.kind,
                action: waiting.action,
                assetId: waiting.assetId,
                versionId: waiting.versionId,
                at: waiting.at,
              }
            : null;
        if (base?.assetId) items.push({ ...summary(base), pending });
        else if (pending) {
          const { projectId, root, file, path } = waiting;
          items.push({ projectId, root, file, path, id: null, assetId: null, versionId: null, completedAt: null, pending });
        }
      }
      return { items };
    },
  };
}
