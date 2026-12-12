import { failure } from "./repository.mjs";
import { exact, identifier } from "./knowledge-compilation-schema.mjs";
import { createKnowledgeWriteFiles } from "./knowledge-write-files.mjs";
import { createKnowledgeWriteJournal } from "./knowledge-write-journal.mjs";

// 候选写回 Vault 已下线（2026-11-20，#163 删实现）：这里只剩旧保存记录的 history 和 check，
// 按记录核对目标文件当前状态；Vault 授权没开或来源不符时报「不可核验」。不写 Vault。
export function createKnowledgeWriteback(
  repository,
  {
    writer = createKnowledgeWriteFiles(),
    journal = createKnowledgeWriteJournal(repository.directory),
    clock = Date.now,
    settings,
  },
) {
  const stamp = () => new Date(clock()).toISOString();
  function sourceOf(state, id) {
    const source = state.connections?.knowledgeSources?.find(
      (value) => value.id === id,
    );
    if (!source || source.kind !== "obsidian")
      throw failure("请选择已连接的 Obsidian 知识库", 409);
    return {
      id: source.id,
      root: source.root,
      identity: source.identity,
      generation: source.generation,
    };
  }
  function authorized(state, source) {
    const current = sourceOf(state, source.id);
    if (JSON.stringify(current) !== JSON.stringify(source))
      throw failure("保存目标授权已变化，请重新连接并预览", 409);
  }
  async function authorizeVault(state, source) {
    if (!settings) throw failure("Vault 写入默认关闭，请先在设置授权", 409);
    const gate = await settings.assertEnabled("vault");
    authorized(state, source);
    if (gate.options.sourceId !== source.id)
      throw failure("候选写入须使用当前明确授权的Vault来源", 409);
  }
  async function operation(id) {
    identifier(id);
    const record = await journal.get(id);
    if (!record) throw failure("保存记录不存在", 404);
    return record;
  }
  async function observe(record, state) {
    const { row, applied, rollbackStarted, rolledBack } = record;
    let status = "unknown",
      current = null;
    try {
      await authorizeVault(state, row.source);
      current = await writer.inspect(row.source, row.path);
      if (!current) {
        const absent = await writer.preview(row.source, row.path);
        status =
          absent.parentIdentity !== row.parentIdentity
            ? "changed"
            : rolledBack || rollbackStarted
              ? "rolled_back"
              : applied
                ? "missing"
                : "not_applied";
      } else if (rolledBack) status = "changed";
      else if (
        current.sha256 === row.sha256 &&
        current.parentIdentity === row.parentIdentity
      )
        status =
          applied && current.fingerprint === applied.fingerprint
            ? "applied"
            : "matching_unverified";
      else status = "changed";
    } catch {
      status = "unavailable";
    }
    return {
      id: row.id,
      taskId: row.taskId,
      versionId: row.versionId,
      path: row.path,
      root: row.source.root,
      createdAt: row.createdAt,
      sha256: row.sha256,
      status,
      content: row.content,
      canRollback: status === "applied" && !rollbackStarted,
      recoveryOnly: !applied,
      checkedAt: stamp(),
    };
  }
  return {
    async history(input) {
      exact(input, ["taskId"]);
      identifier(input.taskId);
      return repository.withSnapshot({}, async (state) => ({
        items: await Promise.all(
          (await journal.list())
            .filter(({ row }) => row.taskId === input.taskId)
            .map((record) => observe(record, state)),
        ),
      }));
    },
    async check(input) {
      exact(input, ["operationId"]);
      identifier(input.operationId);
      return repository.withSnapshot({}, async (state) =>
        observe(await operation(input.operationId), state),
      );
    },
  };
}
