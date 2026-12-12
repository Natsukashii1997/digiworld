// 旧的 Agent 发布记录（只读）。发布功能已下线，数据目录里的记录还在：
// 资产删除靠它判断这件资产有没有发布过，有就不让删。
import { isAbsolute, resolve } from "node:path";
import { createConfigJournal } from "./config-journal.mjs";
import { failure } from "./repository.mjs";

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const HASH = /^[a-f0-9]{64}$/;
const ID = /^[-\w]{1,100}$/;
const NAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const FIELDS = ["schema", "id", "kind", "targetId", "targetSignature", "homeSignature", "programSignature", "name",
  "from", "to", "beforeHash", "afterHash", "directoryIdentity", "mode", "at", "restores", "assetId", "versionId",
  "sourceTargetId", "sourceSignature", "sourceHash", "generation", "captureId"];
const exact = (v, keys) => v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const validGeneration = (v) => typeof v === "string" && (v === "initial" || UUID.test(v)) || Number.isSafeInteger(v) && v >= 0;
const safeAbsolute = (p) => typeof p === "string" && isAbsolute(p) && resolve(p) === p && !/[\x00-\x1f\x7f]/.test(p) &&
  p.length <= 4000;

// 逐条照搬原 agent-write.mjs 的 validateOperation（含正则对非字符串的隐式转换），不放宽也不收紧。
function validateRecord(row) {
  if (!exact(row, FIELDS) || row.schema !== 1 || !UUID.test(row.id) ||
    !["publish", "disable", "enable", "rollback", "ownership"].includes(row.kind) ||
    typeof row.targetId !== "string" || !ID.test(row.targetId) || !NAME.test(row.name) ||
    ![row.targetSignature, row.homeSignature, row.programSignature, row.afterHash].every((v) => HASH.test(v)) ||
    row.beforeHash !== null && !HASH.test(row.beforeHash) || row.from !== null && !safeAbsolute(row.from) ||
    !safeAbsolute(row.to) || !Number.isInteger(row.mode) || row.mode < 0 || row.mode > 0o777 ||
    typeof row.at !== "string" || !Number.isFinite(Date.parse(row.at)) || !validGeneration(row.generation) ||
    row.captureId !== null && !UUID.test(row.captureId) || row.restores !== null && !UUID.test(row.restores) ||
    row.directoryIdentity !== null && typeof row.directoryIdentity !== "string" ||
    ![row.assetId, row.versionId, row.sourceTargetId].every((v) => v === null || typeof v === "string" && ID.test(v)) ||
    ![row.sourceSignature, row.sourceHash].every((v) => v === null || typeof v === "string" && HASH.test(v)))
    throw failure("Agent Skill 操作记录无效，未继续写入", 503);
  return row;
}

export async function publishedAssetReferences(directory, assetId) {
  const journal = createConfigJournal(directory, {
    folder: "agent-write-operations", validate: validateRecord, label: "Agent Skill", readLimit: 512 * 1024,
  });
  return (await journal.list()).filter((row) => row.kind === "publish" && row.assetId === assetId);
}
