// AI 划词助手（#185，PRD docs/product/2026-12-18-AI划词助手-PRD.md 6.2 B）：只读 Easydict 装没装、版本号、在不在运行。
// 划词、截图翻译都由 Easydict 自己做，数码世界不调用 AI、不经手翻译文字。
// 这里只看安装路径、Info.plist 的版本号和进程名；不读 Easydict 的配置、历史、收藏，不写任何东西，不启动它。
import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
export const EASYDICT_BUNDLE = "com.izual.Easydict";
// 外部链接：「试一下」用 Easydict 公开的 URL scheme（官方指南「URL Scheme 与 PopClip」）。
export const EASYDICT_TRY_URL = "easydict://query?text=Hello%20world";
export const EASYDICT_INSTALL = "brew install --cask easydict";

// systemApps 只为测试可换。
export function easydictPaths(home, systemApps = "/Applications") {
  return [join(systemApps, "Easydict.app"), ...(home ? [join(home, "Applications/Easydict.app")] : [])];
}

// 有这个目录 true；确定没有 false（不存在、不是目录）；没权限等读不了 null，不冒充「没装」。
async function exists(path) {
  try { return (await stat(path)).isDirectory(); }
  catch (error) { return ["ENOENT", "ENOTDIR"].includes(error?.code) ? false : null; }
}

// Info.plist 可能是二进制格式，交给系统的 plutil 转成 JSON 再读。
async function plistVersion(app, run) {
  try {
    const { stdout } = await run("/usr/bin/plutil", ["-convert", "json", "-o", "-", join(app, "Contents/Info.plist")]);
    const info = JSON.parse(stdout);
    return {
      version: typeof info.CFBundleShortVersionString === "string" ? info.CFBundleShortVersionString : null,
      bundleId: typeof info.CFBundleIdentifier === "string" ? info.CFBundleIdentifier : null,
    };
  } catch {
    return { version: null, bundleId: null };
  }
}

// pgrep 找到进程返回 0，找不到返回 1；其他情况（命令跑不起来）算不知道，不冒充「没在运行」。
async function processRunning(run) {
  try { await run("/usr/bin/pgrep", ["-x", "Easydict"]); return true; }
  catch (error) { return error?.code === 1 ? false : null; }
}

// installed：true 确认是 Easydict；false 确认没装；null 有疑似的包但核实不了身份（空包、Info.plist 读不了、目录没权限）。
export async function readSelectionAssistant({ home, now = Date.now(), systemApps, run = exec } = {}) {
  const at = new Date(now).toISOString();
  const base = { at, installed: false, path: null, version: null, bundleId: null, running: null,
    tryUrl: EASYDICT_TRY_URL, install: EASYDICT_INSTALL };
  if (!home) return { ...base, state: "unconfigured", installed: null };
  let unverified = null;
  for (const path of easydictPaths(home, systemApps)) {
    const found = await exists(path);
    if (found === false) continue;
    if (found === null) { unverified ||= path; continue; }
    const info = await plistVersion(path, run);
    // 只有 bundle id 对得上才算装了；同名异包不认；读不到 bundle id 的先记下，继续找下一个位置的正版。
    if (info.bundleId === EASYDICT_BUNDLE) return { ...base, state: "installed", installed: true, path, ...info, running: await processRunning(run) };
    if (!info.bundleId) unverified ||= path;
  }
  return unverified ? { ...base, state: "unknown", installed: null, path: unverified } : { ...base, state: "missing" };
}

// 「AI 接入」与 #selection 页共用的探测：只在正式入口配置了 selection 时读本机；没配置返回 null（未知），不回退到宿主机。
export function selectionProbe(selection) {
  if (!selection?.home) return async () => null;
  return async () => (await readSelectionAssistant(selection)).installed;
}
