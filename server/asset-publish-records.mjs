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
const KINDS = ["publish", "disable", "enable", "rollback", "ownership"];
const orNull = (check) => (value) => value === null || check(value);
const text = (pattern) => (value) => typeof value === "string" && pattern.test(value);
const uuid = text(UUID), hash = text(HASH), id = text(ID);
const path = (value) => typeof value === "string" && isAbsolute(value) && resolve(value) === value &&
  !/[\x00-\x1f\x7f]/.test(value) && value.length <= 4000;
const generation = (value) => value === "initial" || uuid(value) || (Number.isSafeInteger(value) && value >= 0);

function validateRecord(row) {
  const valid = row && typeof row === "object" && !Array.isArray(row) &&
    Object.keys(row).length === FIELDS.length && FIELDS.every((key) => Object.hasOwn(row, key)) &&
    row.schema === 1 && uuid(row.id) && KINDS.includes(row.kind) && id(row.targetId) && text(NAME)(row.name) &&
    [row.targetSignature, row.homeSignature, row.programSignature, row.afterHash].every(hash) &&
    [row.beforeHash, row.sourceSignature, row.sourceHash].every(orNull(hash)) &&
    orNull(path)(row.from) && path(row.to) &&
    Number.isInteger(row.mode) && row.mode >= 0 && row.mode <= 0o777 &&
    typeof row.at === "string" && Number.isFinite(Date.parse(row.at)) && generation(row.generation) &&
    [row.captureId, row.restores].every(orNull(uuid)) &&
    orNull((value) => typeof value === "string")(row.directoryIdentity) &&
    [row.assetId, row.versionId, row.sourceTargetId].every(orNull(id));
  if (!valid) throw failure("Agent Skill 操作记录无效，未继续写入", 503);
  return row;
}

export async function publishedAssetReferences(directory, assetId) {
  const journal = createConfigJournal(directory, {
    folder: "agent-write-operations", validate: validateRecord, label: "Agent Skill", readLimit: 512 * 1024,
  });
  return (await journal.list()).filter((row) => row.kind === "publish" && row.assetId === assetId);
}
