import { failure } from "./repository.mjs";
import { exact, revision } from "./knowledge-compilation-schema.mjs";
import { createKnowledgeWriteJournal } from "./knowledge-write-journal.mjs";

// Impact is a point-in-time observation over fixed evidence, never a new
// knowledge-validity registry. The journal contributes historical pointers only.
// 重新整理（预览、创建、恢复）已下线（2026-11-20，#163 删实现），只剩 impact。
export function createKnowledgeMaintenance(
  repository,
  { compilation, clock = Date.now },
) {
  const journal = createKnowledgeWriteJournal(repository.directory);
  return {
    async impact(input) {
      exact(input, ["offset", "expectedRevision"]);
      revision(input.expectedRevision);
      revision(input.offset);
      const tasks = await repository.withSnapshot(
        { expectedRevision: input.expectedRevision },
        (state) => state.knowledgeTasks || [],
      );
      if (input.offset > tasks.length)
        throw failure("检查位置无效，请重新检查", 409);
      let rows = [],
        recordsAvailable = true;
      try {
        rows = await journal.list();
      } catch {
        recordsAvailable = false;
      }
      const items = [],
        started = clock();
      for (const task of tasks.slice(input.offset, input.offset + 5)) {
        if (items.length && clock() - started >= 5000) break;
        const check = await compilation.check({ taskId: task.id });
        const affected = new Set(
          check.items
            .filter((item) => item.status !== "unchanged")
            .map((item) => item.evidenceId),
        );
        items.push({
          ...check,
          question: task.question,
          archived: task.archived,
          items: check.items.map((item) => ({
            ...item,
            path: task.evidence.find((e) => e.id === item.evidenceId).path,
            sourceName: task.evidence.find((e) => e.id === item.evidenceId)
              .sourceName,
          })),
          candidates: affected.size
            ? task.candidates.map((version) => ({
                id: version.id,
                title: version.candidate.title,
                claims: version.candidate.claims
                  .filter((claim) =>
                    claim.evidenceIds.some((id) => affected.has(id)),
                  )
                  .map(({ id, text }) => ({ id, text })),
                conflicts: version.candidate.conflicts.filter((item) =>
                  item.evidenceIds.some((id) => affected.has(id)),
                ),
                relations: version.candidate.relations.filter((item) =>
                  item.evidenceIds.some((id) => affected.has(id)),
                ),
              }))
            : [],
          saved: {
            status: recordsAvailable ? "available" : "unavailable",
            items: rows
              .filter((item) => item.row.taskId === task.id)
              .map((item) => ({
                operationId: item.row.id,
                versionId: item.row.versionId,
                root: item.row.source.root,
                path: item.row.path,
                createdAt: item.row.createdAt,
                receipt: item.rolledBack
                  ? "withdrawn"
                  : item.rollbackStarted || !item.applied
                    ? "pending"
                    : "saved",
              })),
          },
        });
      }
      await repository.withSnapshot(
        { expectedRevision: input.expectedRevision },
        () => {},
      );
      const end = input.offset + items.length;
      return {
        revision: input.expectedRevision,
        checkedAt: new Date(clock()).toISOString(),
        total: tasks.length,
        offset: input.offset,
        nextOffset: end < tasks.length ? end : null,
        items,
      };
    },
  };
}
