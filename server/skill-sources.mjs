import { failure } from "./repository.mjs";
import { defaultSkillRoots, discoverSkills } from "./skill-files.mjs";

// 本机 Skill 来源：只给默认扫描范围和只读扫描。预览、收录、派生从 2026-11-20 起回 410，实现随 #167 删除；
// 已收录（origin.kind 为 local）和已派生（derived）的资产照旧能读、能核对来源更新。
export function createSkillSources() {
  let scanning = false;
  return {
    defaults: () => ({ roots: defaultSkillRoots() }),
    async discover(input) {
      if (scanning) throw failure("正在扫描，请稍候", 409);
      scanning = true;
      try {
        return await discoverSkills(input.roots);
      } finally {
        scanning = false;
      }
    },
  };
}
