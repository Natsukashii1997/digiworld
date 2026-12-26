import { join } from "node:path";
import { readCockpitAgents } from "../server/cockpit-agents.mjs";
import { readCockpitRules } from "../server/cockpit-rules.mjs";
import { createGhRunner } from "../server/project-github.mjs";

// 浏览器测试的宿主替身：这些读取默认指向本机真实的家目录、名册和日历助手，统一改指临时目录 base 里不存在的位置；
// GitHub 查询默认用本机已登录的 gh，AI HOT、设计灵感采集器默认连外网，都换成不可用。
// AI 接入默认到真实家目录找 claude、桌面版 Codex，统一当作已安装，页面文字不随本机变。
// 文件整理器没有家目录就不能用（server/organizer.mjs），不用替身。
// 直接调用 startServer 的夹具把它展开在 discovery 最前面，再写自己的合成内容。
export function isolatedHost(base) {
  const home = join(base, "fake-home");
  return {
    aiAccessProbes: { claude: async () => true, codex: async () => true },
    calendarHelper: { platform: "linux", run: async () => { throw new Error("合成测试禁止宿主日历"); } },
    projectsSpace: { rosterPath: join(base, "no-roster.json") },
    mySkills: { home, git: async () => null },
    cockpitAgents: () => readCockpitAgents({ home }),
    cockpitRules: () => readCockpitRules({ home, git: async () => null }),
    githubCli: createGhRunner({ paths: [] }),
    repoVisibility: async () => ({ state: "unknown", message: "合成测试不查询 GitHub" }),
    aihotFetch: async () => { throw new Error("合成测试禁止外网"); },
    inspiration: { worker: async () => { throw new Error("合成测试禁止外网"); } },
  };
}
