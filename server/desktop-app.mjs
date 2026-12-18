// 数码世界桌面应用（desktop/app-shell，划词翻译在里面，#190）装没装：看「应用程序」「个人应用程序」里的数码世界.app，
// 按 Info.plist 的 CFBundleIdentifier 认身份（build.sh 写的是 XML plist），同名但不是本外壳的不算。
// 只在正式入口配置（server/index.mjs 传 discovery.desktopApp.home）；没配置就是不知道，不读宿主机。
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

export const DESKTOP_APP = "数码世界.app";
export const BUNDLE_ID = "cn.personal-ai-workbench.app";

export function desktopAppPaths(home, systemApps = "/Applications") {
  return [join(systemApps, DESKTOP_APP), join(home, "Applications", DESKTOP_APP)];
}

const missing = error => error?.code === "ENOENT" || error?.code === "ENOTDIR";

// 一处的结论："ours" 本外壳；"absent" 确定没有；"foreign" 同名别的应用；"unsure" 有包但认不出身份或读不了。
export async function inspectApp(app) {
  try { await stat(app); } catch (error) { return missing(error) ? "absent" : "unsure"; }
  let plist;
  try { plist = await readFile(join(app, "Contents/Info.plist"), "utf8"); } catch { return "unsure"; }
  const id = plist.match(/<key>CFBundleIdentifier<\/key>\s*<string>([^<]*)<\/string>/)?.[1];
  if (!id) return "unsure";
  return id === BUNDLE_ID ? "ours" : "foreign";
}

// true：任一处是本外壳；false：两处都确定不是；null：没配置，或有一处认不出、读不了。
export function desktopAppProbe(config) {
  if (!config?.home) return async () => null;
  return async () => {
    const found = await Promise.all(desktopAppPaths(config.home, config.systemApps).map(inspectApp));
    if (found.includes("ours")) return true;
    return found.includes("unsure") ? null : false;
  };
}
