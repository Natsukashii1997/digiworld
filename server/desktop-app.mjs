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
  const id = topLevelString(plist, "CFBundleIdentifier");
  if (!id) return "unsure";
  return id === BUNDLE_ID ? "ours" : "foreign";
}

// 只认结构完整的 XML plist 根字典里的顶层字段：注释、嵌套字典里的同名键、截断或二进制文件都不算（返回 null）。
export function topLevelString(xml, key) {
  if (typeof xml !== "string" || !xml.includes("<plist")) return null;
  const body = xml.replace(/<!--[\s\S]*?-->/g, "");
  const tokens = [...body.matchAll(/<(\/?)([A-Za-z]+)(\s[^>]*)?(\/?)>|([^<]+)/g)];
  let depth = 0, inRoot = false, closed = false, pendingKey = null, capture = null, found = null;
  for (const [, slash, name, , selfClose, text] of tokens) {
    if (text !== undefined) { if (capture) capture.text += text; continue; }
    if (name === "plist" || name === "xml") continue;
    if (!slash && name === "dict" && !selfClose) { depth++; if (depth === 1) { if (inRoot || closed) return null; inRoot = true; } continue; }
    if (slash && name === "dict") { if (depth === 1) closed = true; depth--; continue; }
    if (depth !== 1) continue;
    if (!slash && !selfClose) { capture = { name, text: "" }; continue; }
    if (slash && capture && capture.name === name) {
      if (name === "key") pendingKey = capture.text;
      else { if (pendingKey === key && name === "string" && found === null) found = capture.text; pendingKey = null; }
      capture = null;
      continue;
    }
    if (selfClose) pendingKey = null;
  }
  return closed && depth === 0 ? found : null;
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
