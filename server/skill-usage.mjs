// 项目空间第二版第 2 批（issue #9）：实战——本机会话里用过哪些技能。默认关闭。
// 只记四样：技能名、次数、最近日期、归到哪个名册项目；不读、不存对话正文与会话路径。
// 开关关着时不碰会话目录（连目录列表都不读）。结果缓存到数据目录 skill-usage.json，只存统计值。
// 增量读取的进度（每个会话文件读到哪、按目录记的计数）只在服务进程内存里，不落盘；服务重启后第一次整份重读。
// 这一版不接设置页开关（用户 2026-10-29）：enabled 默认恒为 false，等设置页那一批连同能力授权迁移一起接。
import fs from "node:fs/promises";
import { homedir } from "node:os";
import { join, basename, dirname, resolve } from "node:path";
import { failure } from "./repository.mjs";

const DAY = 86400000;
const WINDOW_DAYS = 30;
const FILE_LIMIT = 5000;
const NAME = /^[\w.-]{1,80}$/;
// Claude Code 内置命令不算技能。
export const BUILTIN = new Set([
  "add-dir", "agents", "bashes", "bug", "clear", "compact", "config", "context", "cost", "doctor", "effort",
  "exit", "export", "fast", "help", "hooks", "ide", "init", "install-github-app", "login", "logout", "mcp",
  "memory", "model", "output-style", "permissions", "plugin", "plugins", "pr-comments", "privacy-settings",
  "release-notes", "rename", "resume", "review", "rewind", "status", "statusline", "terminal-setup", "theme",
  "todos", "upgrade", "usage", "vim",
]);

// 插件前缀合并到技能名：mattpocock-skills:tdd → tdd（来源记为插件名）。
export function skillName(raw) {
  const value = String(raw || "").trim().replace(/^\//, "");
  const at = value.lastIndexOf(":");
  const name = at >= 0 ? value.slice(at + 1) : value;
  const plugin = at >= 0 ? value.slice(0, at) : "";
  return NAME.test(name) ? { name, plugin: NAME.test(plugin) ? plugin : "" } : null;
}

// 会话目录在某个 Git worktree 里时，找出主仓库目录：往上找 .git，是文件且 gitdir 指向 <主仓库>/.git/worktrees/<名字>。
// 只读 .git 文件，不起 git 进程；不是 worktree、目录已删或读不到时返回 null。
export async function worktreeMain(cwd, filesystem = fs) {
  if (typeof cwd !== "string" || !cwd.startsWith("/")) return null;
  for (let dir = resolve(cwd), depth = 0; depth < 40; depth++) {
    try {
      const dot = join(dir, ".git");
      const info = await filesystem.stat(dot);
      if (!info.isFile()) return null;
      const m = /^gitdir:\s*(.+?)\s*$/m.exec(await filesystem.readFile(dot, "utf8"));
      const gitdir = m && resolve(dir, m[1]);
      return gitdir && /\/\.git\/worktrees\/[^/]+$/.test(gitdir) ? dirname(dirname(dirname(gitdir))) : null;
    } catch {}
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
  return null;
}

// 会话目录归到名册项目：在项目目录里（含仓库内 worktree）；或路径里某一段就是仓库名（外置 worktree）。
export function projectOf(cwd, projects) {
  if (typeof cwd !== "string" || !cwd.startsWith("/")) return null;
  const path = resolve(cwd);
  // 名册里目录嵌套时归到最深的那个。
  const inside = projects.filter((p) => path === p.path || path.startsWith(p.path + "/"))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (inside) return inside.id;
  const parts = path.split("/");
  return projects.find((p) => parts.includes(basename(p.path)))?.id || null;
}

const COMMAND = /<command-name>\/?([\w:.-]+)<\/command-name>/g;
const textOf = (content) =>
  typeof content === "string" ? content
    : Array.isArray(content) ? content.map((c) => (c && typeof c.text === "string" ? c.text : "")).join(" ") : "";

// Claude Code 一行记录里的技能使用：Skill 工具调用 + 用户输入的斜杠命令（排除内置命令）。
export function claudeSkillsInLine(record) {
  const message = record?.message, out = [];
  if (!message) return out;
  if (Array.isArray(message.content))
    for (const c of message.content)
      if (c?.type === "tool_use" && c.name === "Skill" && typeof c.input?.skill === "string") out.push(c.input.skill);
  if (message.role === "user")
    for (const m of textOf(message.content).matchAll(COMMAND)) out.push(m[1]);
  return out.map(skillName).filter((s) => s && !BUILTIN.has(s.name));
}

// Codex 一行记录里用户点名的 $技能名（只认本机已装技能）；读技能文件不算。
// 不看是否已装：增量读取先记下所有点名，汇总时再按当时已装的技能筛（装了新技能后，旧记录里的点名也能算上）。
export function codexMentionsInLine(record) {
  const p = record?.payload;
  const user = p?.type === "user_message" || (p?.type === "message" && p.role === "user");
  if (!user) return [];
  const text = typeof p.message === "string" ? p.message : textOf(p.content);
  return [...text.matchAll(/\$([a-z][\w-]{2,})/g)].map((m) => m[1]);
}
export const codexSkillsInLine = (record, installed) => codexMentionsInLine(record).filter((n) => installed.has(n));

// 增量读取（#174）：会话记录只往后追加，所以每个文件记住读到哪个字节，下次只读新增部分。
// 只按整行推进：末尾没有换行的半行不记进度，下次从它开头重读（这一次先按「暂记」算进结果，不会重复计数）。
// 文件比上次短，或者开头、上次读到处之前各 256 字节跟上次不一样，就当被改写过，整份重读。
// 同一路径换成了别的文件（设备号或 inode 变了）也整份重读。前提是会话记录只往后追加：同一个文件里长度不变、
// 只改了中段（两处核对之外）的改写发现不了，要等服务重启后整份重读才纠正。
const CHUNK = 4 << 20, PROBE = 256;
async function readProbe(handle, position, length) {
  if (length <= 0) return "";
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead).toString("latin1");
}
// 从 offset 读到 size，每读到一整行交给 onLine；返回读完整行后的 offset 和末尾没换行的半行。
// 按字节找换行（UTF-8 多字节字符里不会出现 0x0A），一行跨块时拼起来再解码。
// onLine 返回 false 时停在这一行之后（Codex 会话归不到名册项目时不往下读）。
async function readLinesFrom(handle, offset, size, onLine) {
  let position = offset, carry = Buffer.alloc(0), committed = offset;
  while (position < size) {
    const buffer = Buffer.alloc(Math.min(CHUNK, size - position));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, position);
    if (!bytesRead) break;
    position += bytesRead;
    const data = carry.length ? Buffer.concat([carry, buffer.subarray(0, bytesRead)]) : buffer.subarray(0, bytesRead);
    const dataStart = position - data.length;
    let start = 0;
    for (let nl = data.indexOf(10); nl >= 0; nl = data.indexOf(10, start)) {
      const go = await onLine(data.toString("utf8", start, nl));
      start = nl + 1;
      committed = dataStart + start;
      if (go === false) return { offset: committed, tail: "", stopped: true };
    }
    carry = Buffer.from(data.subarray(start));
  }
  return { offset: committed, tail: carry.length ? carry.toString("utf8") : "", stopped: false };
}

const dayOf = (record) => (typeof record?.timestamp === "string" && /^\d{4}-\d\d-\d\d/.test(record.timestamp) ? record.timestamp.slice(0, 10) : "");

export function createSkillUsage({
  directory,
  enabled = async () => false,
  roster = async () => ({ state: "error" }),
  clock = Date.now,
  filesystem = fs,
  home = homedir(),
  claudeRoot = join(home, ".claude/projects"),
  codexRoot = join(home, ".codex/sessions"),
  skillDirs = {
    "自建": join(home, "Documents/ChatGPT/个人/work/my-skills/skills"),
    "Matt Pocock": join(home, ".agents/skills"),
    "Claude": join(home, ".claude/skills"),
    "Codex": join(home, ".codex/skills"),
  },
} = {}) {
  const cachePath = join(directory, "skill-usage.json");
  // 外置 worktree（如 work-desk-ui-bitmap）归到主仓库所在的项目；同一目录只查一次。
  async function ownerOf(cwd, projects, seen) {
    if (!seen.has(cwd)) seen.set(cwd, worktreeMain(cwd, filesystem).then((main) => (main && projectOf(main, projects)) || projectOf(cwd, projects)));
    return seen.get(cwd);
  }
  let running = null;

  async function recentFiles(root, recursive) {
    const out = [], since = clock() - WINDOW_DAYS * DAY;
    async function walk(dir, depth) {
      let entries;
      try {
        entries = await filesystem.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (out.length >= FILE_LIMIT) return;
        const path = join(dir, e.name);
        if (e.isDirectory() && (recursive || depth === 0)) await walk(path, depth + 1);
        else if (e.isFile() && e.name.endsWith(".jsonl")) {
          try {
            const info = await filesystem.stat(path);
            if (info.mtimeMs >= since) out.push({ path, size: info.size, mtimeMs: info.mtimeMs, dev: info.dev, ino: info.ino });
          } catch {}
        }
      }
    }
    await walk(root, 0);
    return out;
  }

  async function installedSkills() {
    const names = new Map();
    for (const [src, dir] of Object.entries(skillDirs)) {
      try {
        for (const n of await filesystem.readdir(dir)) if (NAME.test(n) && !n.startsWith(".") && !names.has(n)) names.set(n, src);
      } catch {}
    }
    return names;
  }

  // 每个会话文件的读取进度（只在内存）：读到的字节、开头与读到处之前各一小段（判断有没有被改写）、
  // 已读整行里的技能计数（按 会话目录 + 名字 + 插件 + 日期 记；归属和来源等汇总时再按当时的名册、已装技能算），
  // 以及末尾半行的暂记计数（只在文件没再变时沿用）。
  const progress = new Map();
  const key = (...parts) => JSON.stringify(parts);
  const count = (events, cwd, name, plugin, day) => {
    const k = key(cwd ?? null, name, plugin, day);
    const e = events.get(k);
    if (e) e.n++;
    else events.set(k, { cwd, name, plugin, day, n: 1 });
  };
  const claudeLine = (events) => (line) => {
    if (!line.includes('"Skill"') && !line.includes("command-name")) return;
    let record;
    try { record = JSON.parse(line); } catch { return; }
    const day = dayOf(record);
    if (!day) return;
    for (const s of claudeSkillsInLine(record)) count(events, record.cwd, s.name, s.plugin, day);
  };
  const codexLine = (events, cwd) => (line) => {
    if (!line.includes("$")) return;
    let record;
    try { record = JSON.parse(line); } catch { return; }
    const day = dayOf(record);
    if (!day) return;
    for (const n of codexMentionsInLine(record)) count(events, cwd, n, "", day);
  };

  // 把一个会话文件的进度推到最新。owner 给 Codex 用：判断第一行里的会话目录能不能归到名册项目。
  async function sync(file, kind, owner) {
    let st = progress.get(file.path);
    const handle = await filesystem.open(file.path, "r");
    try {
      // 先核对再决定沿用（#174 审查 DW174-P1-01）：换了文件（设备号、inode 不同）、变短、开头或读到处之前那段变了，
      // 都整份重读；任何沿用（包括下面归不到项目的 Codex 会话）都在核对之后（第 2 轮：之前 Codex 不归属的跳过在核对前面）。
      if (st && (file.dev !== st.dev || file.ino !== st.ino || file.size < st.offset
        || (await readProbe(handle, 0, st.head.length)) !== st.head
        || (await readProbe(handle, st.offset - st.probe.length, st.probe.length)) !== st.probe)) st = null;
      // 上次因为归不到名册项目停在第一行的 Codex 会话，名册改了能归上时要接着读，哪怕文件没变。
      const resume = kind === "codex" && st?.stopped && !!(await owner(st.cwd));
      // 归不到名册项目的 Codex 会话不往下读（汇总时也不算）。
      if (st && kind === "codex" && st.cwdKnown && !resume && !(await owner(st.cwd))) return st;
      if (st && st.size === file.size && st.mtimeMs === file.mtimeMs && !resume) return st;
      if (!st) st = { offset: 0, head: "", probe: "", events: new Map(), cwdKnown: false, cwd: undefined, stopped: false, dev: file.dev, ino: file.ino };
      let tail = "";
      if (kind === "claude") {
        const r = await readLinesFrom(handle, st.offset, file.size, claudeLine(st.events));
        st.offset = r.offset;
        tail = r.tail;
      } else {
        const onLine = async (line) => {
          // 第一行是会话元数据，只取会话目录；归不到名册项目的会话不再往下读。
          if (!st.cwdKnown) {
            st.cwdKnown = true;
            try { st.cwd = JSON.parse(line)?.payload?.cwd; } catch {}
            return (await owner(st.cwd)) ? undefined : false;
          }
          codexLine(st.events, st.cwd)(line);
        };
        const r = await readLinesFrom(handle, st.offset, file.size, onLine);
        st.offset = r.offset;
        st.stopped = r.stopped;
        tail = st.cwdKnown && !r.stopped ? r.tail : "";
      }
      st.tailEvents = new Map();
      if (tail) (kind === "claude" ? claudeLine : (events) => codexLine(events, st.cwd))(st.tailEvents)(tail);
      st.head = await readProbe(handle, 0, Math.min(PROBE, st.offset));
      st.probe = await readProbe(handle, Math.max(0, st.offset - PROBE), Math.min(PROBE, st.offset));
      st.size = file.size;
      st.mtimeMs = file.mtimeMs;
      progress.set(file.path, st);
      return st;
    } catch (error) {
      progress.delete(file.path);
      throw error;
    } finally {
      await handle.close();
    }
  }

  async function scan(projects) {
    const sinceDay = new Date(clock() - WINDOW_DAYS * DAY).toISOString().slice(0, 10);
    const installed = await installedSkills();
    const result = Object.fromEntries(projects.map((p) => [p.id, { skills: new Map(), codex: new Map(), sessions: new Set() }]));
    const bump = (map, name, src, day, n, session, sessions) => {
      const e = map.get(name) || { name, src, n: 0, last: "" };
      e.n += n;
      if (day > e.last) e.last = day;
      if (!e.src && src) e.src = src;
      map.set(name, e);
      if (sessions) sessions.add(session);
    };
    const seen = new Map();
    const owner = (cwd) => ownerOf(cwd, projects, seen);
    const claudeFiles = await recentFiles(claudeRoot, false), codexFiles = await recentFiles(codexRoot, true);
    const live = new Set([...claudeFiles, ...codexFiles].map((f) => f.path));
    for (const path of progress.keys()) if (!live.has(path)) progress.delete(path);
    // 按文件、按行的先后汇总（来源取第一条有来源的记录，和整份读时一致）。
    // 窗口外的旧计数先丢掉，不管这个文件这次算不算进结果（DW174-P3-01：归不到项目的 Codex 会话也清）。
    const prune = (st) => { for (const [k, e] of st.events) if (e.day < sinceDay) st.events.delete(k); };
    const each = async (st, fn) => {
      for (const e of st.events.values()) await fn(e);
      for (const e of st.tailEvents.values()) if (e.day >= sinceDay) await fn(e);
    };
    for (const file of claudeFiles) {
      const st = await sync(file, "claude", owner);
      prune(st);
      await each(st, async (e) => {
        const id = await owner(e.cwd);
        if (id) bump(result[id].skills, e.name, e.plugin || installed.get(e.name) || "", e.day, e.n, file.path, result[id].sessions);
      });
    }
    for (const file of codexFiles) {
      const st = await sync(file, "codex", owner);
      prune(st);
      const id = st.cwdKnown ? await owner(st.cwd) : null;
      if (!id) continue;
      await each(st, async (e) => { if (installed.has(e.name)) bump(result[id].codex, e.name, "", e.day, e.n, file.path, null); });
    }
    const files = claudeFiles.length + codexFiles.length;
    const sorted = (map) => [...map.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
    return {
      files,
      projects: Object.fromEntries(Object.entries(result).map(([id, r]) => {
        const skills = sorted(r.skills).map(({ name, src, n, last }) => ({ name, src, n, last }));
        return [id, {
          skills,
          calls: skills.reduce((a, s) => a + s.n, 0),
          sessions: r.sessions.size,
          codex: sorted(r.codex).map(({ name, n, last }) => ({ name, n, last })),
        }];
      })),
    };
  }

  async function readCache() {
    try {
      const value = JSON.parse(await fs.readFile(cachePath, "utf8"));
      return value?.schema === 1 && value.projects && typeof value.projects === "object" ? value : null;
    } catch {
      return null;
    }
  }

  return {
    // 开关关着：只回“未开启”，不读缓存也不碰会话目录。正式入口 server/index.mjs 默认打开（常浩 10-29：「都给我默认打开」）。
    async read() {
      if (!(await enabled())) return { state: "off" };
      const cached = await readCache();
      return cached ? { state: "ok", ...cached } : { state: "empty" };
    },
    async refresh(input = {}) {
      if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length)
        throw failure("刷新不接受参数");
      if (!(await enabled())) throw failure("读取会话里的技能使用：未开启", 409);
      if (running) return running;
      running = (async () => {
        const r = await roster();
        if (r.state !== "ok") throw failure("名册读不到，无法归属技能使用", 409);
        const { projects } = await scan(r.projects);
        const value = { schema: 1, at: new Date(clock()).toISOString(), days: WINDOW_DAYS, projects };
        const tmp = `${cachePath}.${process.pid}.tmp`;
        await fs.writeFile(tmp, JSON.stringify(value) + "\n", { mode: 0o600 });
        await fs.rename(tmp, cachePath);
        const saved = await readCache();
        if (saved?.at !== value.at) throw failure("技能使用统计写后回读不一致", 500);
        return { state: "ok", ...saved };
      })().finally(() => { running = null; });
      return running;
    },
  };
}
