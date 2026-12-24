// 磁盘清理（小工具合集，2026-12-17）：只读磁盘瘦身（disk-slim，本机独立的 macOS 程序）写下的状态文件。
// 两边按 disk-slim docs/PRD.md 3.5 的约定说话：状态文件加 `diskslim://` 链接，不开本地网络端口。
// 这里只读文件、不写、不启动程序；打开面板的链接由页面交给浏览器或桌面外壳，见 src/DiskSlim.jsx。
// 判读规则与驿窗（postpane src/crates/host/src/disk_slim/mod.rs）一致：超过 1 小时没更新算过期，不报读数。
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

export const STALE_SECONDS = 3600;
const LEVELS = ["ok", "low", "critical"];

// systemApps 只为测试可换（本机真有 /Applications/DiskSlim.app 时测试不受影响）。
export function diskSlimPaths(home, systemApps = "/Applications") {
  return {
    status: join(home, "Library/Application Support/disk-slim/status.json"),
    apps: [join(home, "Applications/DiskSlim.app"), join(systemApps, "DiskSlim.app")],
  };
}

// 纯函数：按读到的文本和当前时间给出页面要的读数。读不到、坏的、过期的都如实标出，不冒充正常。
// readFailed：文件在但读不出来（如权限不足），和「没有文件」分开报。
export function diskSlimReading({ installed, text, now, readFailed = false }) {
  const result = { installed, state: "missing", availableBytes: null, totalBytes: null, level: null, updatedAt: null, panelOpen: false, pickedBytes: null, cleanLink: false };
  if (readFailed) return { ...result, state: "unreadable" };
  if (text == null) return result;
  let file;
  try { file = JSON.parse(text); } catch { return { ...result, state: "unreadable" }; }
  if (!file || typeof file !== "object") return { ...result, state: "unreadable" };
  const updated = Date.parse(file.updatedAt);
  if (!Number.isFinite(updated)) return { ...result, state: "unreadable" };
  const age = Math.floor((now - updated) / 1000);
  const total = Number.isSafeInteger(file.totalBytes) && file.totalBytes > 0 ? file.totalBytes : null;
  // 可用比总量还大说明文件写坏了，不当正常读数展示。
  const valid = LEVELS.includes(file.level) && Number.isSafeInteger(file.availableBytes) && file.availableBytes >= 0
    && (total == null || file.availableBytes <= total);
  if (!valid) return { ...result, state: "unreadable", updatedAt: new Date(updated).toISOString() };
  const reading = {
    ...result,
    updatedAt: new Date(updated).toISOString(),
    availableBytes: file.availableBytes,
    totalBytes: total,
    level: file.level,
    panelOpen: file.panelOpen === true,
    // 一键能清多少；认不认得「直接清」的链接（disk-slim#56，旧版两项都没有）
    pickedBytes: Number.isSafeInteger(file.pickedBytes) && file.pickedBytes >= 0 ? file.pickedBytes : null,
    cleanLink: file.cleanLink === true,
  };
  // 和驿窗一样：时钟比磁盘瘦身慢 1 分钟以内照常读；超过 1 小时或时间在未来太远都算过期。
  if (age < -60 || age >= STALE_SECONDS) return { ...reading, state: "stale", level: null, panelOpen: false, pickedBytes: null };
  return { ...reading, state: "fresh" };
}

async function exists(path) {
  try { await stat(path); return true; } catch { return false; }
}

export async function readDiskSlim({ home, now = Date.now(), systemApps } = {}) {
  const at = new Date(now).toISOString();
  if (!home) return { at, ...diskSlimReading({ installed: false, text: null, now }), source: "未配置" };
  const paths = diskSlimPaths(home, systemApps);
  const installed = (await Promise.all(paths.apps.map(exists))).some(Boolean);
  let text = null, readFailed = false;
  try { text = await readFile(paths.status, "utf8"); } catch (error) { readFailed = error?.code !== "ENOENT"; }
  return { at, ...diskSlimReading({ installed, text, now, readFailed }), source: "~/Library/Application Support/disk-slim/status.json" };
}
