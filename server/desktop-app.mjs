// 数码世界桌面应用（desktop/app-shell，划词翻译在里面，#190）装没装：看「应用程序」「个人应用程序」里的数码世界.app，
// 用系统自带的 plutil 读 Info.plist 根字典的 CFBundleIdentifier 认身份，同名但不是本外壳的不算；
// plist 残缺、畸形、字段不是字符串，plutil 都会报错，按「认不出」报未知。不自己解析 plist。
// 只在正式入口配置（server/index.mjs 传 discovery.desktopApp.home）；没配置就是不知道，不读宿主机。
import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

export const DESKTOP_APP = "数码世界.app";
export const BUNDLE_ID = "cn.personal-ai-workbench.app";

export function desktopAppPaths(home, systemApps = "/Applications") {
  return [join(systemApps, DESKTOP_APP), join(home, "Applications", DESKTOP_APP)];
}

const missing = error => error?.code === "ENOENT" || error?.code === "ENOTDIR";

export const PLUTIL = "/usr/bin/plutil";

function execText(file, args) {
  return new Promise((resolve, reject) => execFile(file, args, { timeout: 5000 }, (error, stdout) => error ? reject(error) : resolve(stdout)));
}

/** 读 Bundle ID：成功给字符串，文件没有、读不了、畸形或字段不是字符串都给 null。只会调用 plutil 一个命令，读不到文件就不调用。
 *  plutil 不管 </plist> 后面多出来的内容，所以 XML plist 另查一次：结尾必须正好是唯一的 </plist>。 */
export function plutilReader(run = execText) {
  return async plistPath => {
    const raw = await readFile(plistPath).catch(() => null);
    if (!raw) return null;
    if (raw.subarray(0, 6).toString("latin1") !== "bplist") {
      const text = raw.toString("utf8").trimEnd();
      if (!text.endsWith("</plist>") || text.indexOf("</plist>") !== text.length - "</plist>".length) return null;
    }
    const out = await run(PLUTIL, ["-extract", "CFBundleIdentifier", "raw", "-expect", "string", "-o", "-", plistPath]).catch(() => null);
    return out?.replace(/\n$/, "") || null;
  };
}

export const plutilBundleId = plutilReader();

// 一处的结论："ours" 本外壳；"absent" 确定没有；"foreign" 同名别的应用；"unsure" 有包但认不出身份或读不了。
export async function inspectApp(app, readId = plutilBundleId) {
  try { await stat(app); } catch (error) { return missing(error) ? "absent" : "unsure"; }
  const id = (await readId(join(app, "Contents/Info.plist")))?.trim();
  // Bundle ID 只许字母、数字、点和连字符；不合法或空白都认不出。按 Apple 规定比较时不分大小写。
  if (!id || !/^[A-Za-z0-9.-]+$/.test(id)) return "unsure";
  return id.toLowerCase() === BUNDLE_ID.toLowerCase() ? "ours" : "foreign";
}

// true：任一处是本外壳；false：两处都确定不是；null：没配置，或有一处认不出、读不了。
export function desktopAppProbe(config) {
  if (!config?.home) return async () => null;
  return async () => {
    const found = await Promise.all(desktopAppPaths(config.home, config.systemApps).map(app => inspectApp(app, config.readId)));
    if (found.includes("ours")) return true;
    return found.includes("unsure") ? null : false;
  };
}
