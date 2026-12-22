import { join } from "node:path";
import { readCockpitAgents } from "../server/cockpit-agents.mjs";
import { readCockpitRules } from "../server/cockpit-rules.mjs";

// 浏览器测试的宿主替身：这些读取默认指向本机真实的家目录、名册和日历助手，统一改指临时目录 base 里不存在的位置。
// 直接调用 startServer 的夹具把它展开在 discovery 最前面，再写自己的合成内容。
export function isolatedHost(base) {
  const home = join(base, "fake-home");
  return {
    calendarHelper: { platform: "linux", run: async () => { throw new Error("合成测试禁止宿主日历"); } },
    projectsSpace: { rosterPath: join(base, "no-roster.json") },
    mySkills: { home, git: async () => null },
    cockpitAgents: () => readCockpitAgents({ home }),
    cockpitRules: () => readCockpitRules({ home, git: async () => null }),
  };
}
