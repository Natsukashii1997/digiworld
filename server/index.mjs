import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { readDaemonCodeRevision } from "./daemon-code-revision.mjs";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const daemonRuntimeCodeRevision = await readDaemonCodeRevision(root);
const { startServer } = await import("./http.mjs");
const { homedir } = await import("node:os");
const { createKnowledgeAgentStatus } = await import("./knowledge-agent-status.mjs");
const { workbenchDataDirectory } = await import("./launch-agent.mjs");
if (await readDaemonCodeRevision(root) !== daemonRuntimeCodeRevision) throw new Error("工作台代码在启动期间变化，请在构建完成后重新启动");
const app = await startServer({
  // 实战（读取会话里的技能使用）默认打开（常浩 10-29：「都给我默认打开」）；只在正式入口打开，测试里起的服务默认关。
  // 资产仓库 Skill 页（#93 第二批）只读本机 my-skills 与 agent-kit 调用记录：同样只在正式入口打开。
  // 磁盘清理页（2026-12-17）只读磁盘瘦身的状态文件：同样只在正式入口打开。
  // 文件整理器（#199）要给出个人目录才能选文件夹：同样只在正式入口打开。
  discovery: { daemonRuntimeCodeRevision, daemonCurrentPid: process.pid, skillUsage: { enabled: async () => true }, mySkills: { home: homedir() }, diskSlim: { home: homedir() }, desktopApp: { home: homedir() }, organizer: { home: homedir() } },
  directory: process.env.WORKBENCH_DATA_DIR || workbenchDataDirectory(homedir()),
  port: Number(process.env.PORT || 5178),
  staticRoot: join(root, "dist"),
  // 本机登记从数字分身名册派生（#73）：启动时同步一次；之后由项目空间「按名册刷新」触发。
  syncRosterOnStart: true,
  mcpClientHealth: createKnowledgeAgentStatus(),
  // 个人说明 MCP 服务（切片 3.3）：默认 127.0.0.1:5179；WORKBENCH_MCP_PORT=off 关闭。
  mcpPort:
    process.env.WORKBENCH_MCP_PORT === "off"
      ? undefined
      : Number(process.env.WORKBENCH_MCP_PORT || 5179),
});
console.log(`数码世界 ${app.url}`);
if (app.mcpUrl) console.log(`个人说明 MCP ${app.mcpUrl}`);
let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    await app.close();
    process.exit(0);
  });
