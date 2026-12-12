// 技能统计扫描测量（#174 批 0）：用当前代码里的 createSkillUsage，在临时目录里连跑两次 refresh，
// 记每次的耗时、CPU 和（新代码经 filesystem 读的）字节数；另报 30 天窗口内会话文件的总字节数（旧代码每次整份读这么多）。
// 只读真实会话记录做统计，不打印任何内容；统计结果写在临时目录，跑完删掉。
// 用法：node scripts/bench/skill-scan.mjs
import fs from "node:fs/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { createSkillUsage } from "../../server/skill-usage.mjs";
import { readRoster } from "../../server/project-roster.mjs";

const DAY = 86400000;
let readBytes = 0;
const counting = new Proxy(fs, {
  get(target, key) {
    if (key !== "open") return target[key];
    return async (...args) => {
      const handle = await target.open(...args);
      return new Proxy(handle, {
        get(h, k) {
          if (k !== "read") return typeof h[k] === "function" ? h[k].bind(h) : h[k];
          return async (...a) => { const r = await h.read(...a); readBytes += r.bytesRead; return r; };
        },
      });
    };
  },
});

async function windowBytes(root, recursive) {
  let n = 0, files = 0;
  const since = Date.now() - 30 * DAY;
  async function walk(dir, depth) {
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory() && (recursive || depth === 0)) await walk(p, depth + 1);
      else if (e.isFile() && e.name.endsWith(".jsonl")) {
        const s = await fs.stat(p).catch(() => null);
        if (s && s.mtimeMs >= since) { n += s.size; files++; }
      }
    }
  }
  await walk(root, 0);
  return { bytes: n, files };
}

const home = homedir();
const claude = await windowBytes(join(home, ".claude/projects"), false);
const codex = await windowBytes(join(home, ".codex/sessions"), true);
console.log("30 天窗口内会话文件：Claude", claude.files, "个", (claude.bytes / 1e6).toFixed(0), "MB；Codex", codex.files, "个", (codex.bytes / 1e6).toFixed(0), "MB");

const dir = await mkdtemp(join(tmpdir(), "skill-scan-bench-"));
try {
  const usage = createSkillUsage({ directory: dir, enabled: async () => true, roster: () => readRoster(), filesystem: counting });
  for (const label of ["第 1 次（冷启动，整份读）", "第 2 次（紧接着再刷新）"]) {
    readBytes = 0;
    const cpu = process.cpuUsage(), t = performance.now();
    const r = await usage.refresh();
    const used = process.cpuUsage(cpu);
    console.log(label.padEnd(16), "耗时", ((performance.now() - t) / 1000).toFixed(1), "秒  CPU", ((used.user + used.system) / 1e6).toFixed(1),
      "秒  经 filesystem 读", (readBytes / 1e6).toFixed(1), "MB  项目数", Object.keys(r.projects).length,
      " 调用合计", Object.values(r.projects).reduce((n, p) => n + p.calls, 0));
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
