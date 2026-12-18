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

async function exists(path) {
  try { return (await stat(path)).isDirectory(); } catch { return false; }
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

export async function readSelectionAssistant({ home, now = Date.now(), systemApps, run = exec } = {}) {
  const at = new Date(now).toISOString();
  const base = { at, installed: false, path: null, version: null, bundleId: null, running: null,
    tryUrl: EASYDICT_TRY_URL, install: EASYDICT_INSTALL };
  if (!home) return { ...base, state: "unconfigured" };
  for (const path of easydictPaths(home, systemApps)) {
    if (!(await exists(path))) continue;
    const [info, running] = await Promise.all([plistVersion(path, run), processRunning(run)]);
    // 同名但不是 Easydict 的应用不认。读不到 bundle id 时照样算装了，版本号如实写「读不到」。
    if (info.bundleId && info.bundleId !== EASYDICT_BUNDLE) continue;
    return { ...base, state: "installed", installed: true, path, ...info, running };
  }
  return { ...base, state: "missing" };
}
