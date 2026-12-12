import { randomUUID } from "node:crypto";
import { failure } from "./repository.mjs";

function shape(input, required) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !required.includes(k)) ||
    required.some((k) => !Object.hasOwn(input, k))
  )
    throw failure("目标请求字段无效");
  for (const key of required) {
    const value = input[key];
    if (
      typeof value !== "string" ||
      !value.trim() ||
      value.length > 100 ||
      /[\x00-\x1f\x7f]/.test(value)
    )
      throw failure("目标名称或身份无效");
  }
}

// 管理目标：只列出可选的程序、Home 和已登记目标的当前状态。保存、解除从 2026-11-20 起回 410，实现随 #167 删除；
// 主库里已登记的 agentTargets 照旧能读、能校验、随备份导出。返回的令牌原来给保存用，现在只是原样保留的返回字段。
export function createAgentTargets(repository, adapters, clock = Date.now) {
  async function inspect(agentId) {
    const [discovered, inventory] = await Promise.all([
      adapters.detectAgents(),
      adapters.inspectAgentInventory(agentId),
    ]);
    const agent = discovered.items.find((a) => a.id === agentId);
    const programs = await adapters.inspectAgentPrograms(
      agentId,
      agent?.programs || [],
    );
    const homes = inventory.homes.filter((h) => !h.source.includes("用户共享"));
    const errors = [
      ...(agent?.errors || []),
      ...inventory.errors.map((e) => `${e.path} · ${e.message}`),
      ...(inventory.truncated ? ["目录检查未完成，请刷新后重试"] : []),
      ...(!agent || agent.status === "unknown" ? ["程序入口检查未完成"] : []),
    ];
    return { programs, homes, errors };
  }
  return {
    async options(input) {
      shape(input, ["agentId"]);
      const { agentId } = input;
      if (!["codex", "hermes"].includes(agentId))
        throw failure("此 Agent 暂不支持管理目标");
      const result = await inspect(agentId);
      const state = await repository.read();
      const at = new Date(clock()).toISOString();
      const token = randomUUID();
      const targets = (state?.connections?.agentTargets || [])
        .filter((t) => t.agentId === agentId)
        .map((t) => {
          const program = result.programs.find(
            (p) => p.path === t.program.path && p.kind === t.program.kind,
          );
          const home = result.homes.find(
            (h) => h.id === t.home.id && h.path === t.home.path,
          );
          const status = result.errors.length
            ? "unknown"
            : program?.status === "blocked" || home?.status === "blocked"
              ? "blocked"
              : !program || program.status === "missing"
                ? "program_missing"
                : !home || home.status === "missing"
                  ? "home_missing"
                  : "available";
          return { id: t.id, status };
        });
      return {
        ...result,
        token,
        at,
        expiresAt: new Date(clock() + 300000).toISOString(),
        revision: state?.revision,
        targets,
      };
    },
  };
}
