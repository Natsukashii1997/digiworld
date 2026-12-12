import { failure } from "./repository.mjs";
import { exact, identifier } from "./knowledge-compilation-schema.mjs";

// 知识整理任务的创建、任务包、候选接收和归档已下线（2026-11-20，#163 删实现）：
// 这里只剩 check，按主库里已有任务的证据指针核对来源当前是否一致。
function assertEvidenceAuthorization(state, evidence) {
  for (const item of evidence) {
    const source = state.connections?.knowledgeSources?.find(
      (value) => value.id === item.sourceId,
    );
    if (
      !source ||
      source.generation !== item.generation ||
      source.identity !== item.identity ||
      source.root !== item.root
    )
      throw failure("整理任务的来源授权已失效，请重新选择资料", 409);
  }
}
export function createKnowledgeCompilation(
  repository,
  { files, clock = Date.now },
) {
  const stamp = () => new Date(clock()).toISOString();
  const taskOf = (state, taskId) => {
    const task = state.knowledgeTasks?.find((value) => value.id === taskId);
    if (!task) throw failure("整理任务不存在，请刷新", 404);
    return task;
  };
  const authorized = (evidence) =>
    repository.withSnapshot({}, (state) =>
      assertEvidenceAuthorization(state, evidence),
    );
  async function checkTask(task) {
    const items = [];
    for (const item of task.evidence) {
      const result = {
        evidenceId: item.id,
        status: "unchanged",
        message: "与创建时一致；不代表结论已核实",
      };
      try {
        await authorized([item]);
      } catch {
        result.status = "revoked";
        result.message = "授权已失效，请重新选择资料";
        items.push(result);
        continue;
      }
      try {
        const document = await files.read(
          { id: item.sourceId, generation: item.generation, root: item.root, identity: item.identity },
          {
            path: item.path,
            bytes: item.bytes,
            modifiedAt: item.modifiedAt,
            fingerprint: item.fingerprint,
          },
        );
        if (document.sha256 !== item.sha256) {
          result.status = "changed";
          result.message = "来源已变，请重新阅读并创建任务";
        }
      } catch (error) {
        result.status = error.status === 409 ? "changed" : "unavailable";
        result.message =
          error.status === 409
            ? "来源已变，请重新阅读并创建任务"
            : "无法安全核验来源，请检查后重试";
      }
      try {
        await authorized([item]);
      } catch {
        result.status = "revoked";
        result.message = "授权已失效，请重新选择资料";
      }
      items.push(result);
    }
    // One revoked authorization invalidates this whole observation. Do not leave
    // earlier green rows looking usable after a disconnect during later I/O.
    try {
      await authorized(task.evidence);
    } catch {
      for (const item of items) {
        item.status = "revoked";
        item.message = "本次核验期间授权失效，整次结果不可使用";
      }
    }
    const status =
      ["revoked", "unavailable", "changed"].find((value) =>
        items.some((item) => item.status === value),
      ) || "unchanged";
    return { taskId: task.id, checkedAt: stamp(), items, status };
  }
  return {
    async check(input) {
      exact(input, ["taskId"]);
      identifier(input.taskId);
      const task = await repository.withSnapshot({}, (state) =>
        taskOf(state, input.taskId),
      );
      return checkTask(task);
    },
  };
}
