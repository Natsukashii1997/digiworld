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

// true：任一处是本外壳；false：两处都确定不是；null：没配置，或有一处认不出、读不了。
export function desktopAppProbe(config) {
  if (!config?.home) return async () => null;
  return async () => {
    const found = await Promise.all(desktopAppPaths(config.home, config.systemApps).map(inspectApp));
    if (found.includes("ours")) return true;
    return found.includes("unsure") ? null : false;
  };
}

// 只认结构完整的 XML plist 根字典里的顶层字段：根必须是 dict、以 </plist> 收尾；注释、嵌套容器、数组里的同名值、
// 截断或二进制文件都不算（返回 null）。
export function topLevelString(xml, key) {
  if (typeof xml !== "string") return null;
  const body = xml.replace(/<!--[\s\S]*?-->/g, "").replace(/<\?[\s\S]*?\?>/g, "").replace(/<!DOCTYPE[^>]*>/gi, "");
  const tokens = [...body.matchAll(/<(\/?)([A-Za-z]+)(?:\s[^>]*?)?(\/?)>|([^<]+)|(<)/g)];
  const stack = [];          // 打开着的元素名
  let rootDone = false, plistClosed = false, pendingKey = null, found = null, value = null, expectKey = true; // 根字典须 key、值严格交替
  for (const [, slash, name, selfClose, text, stray] of tokens) {
    if (stray) return null;                    // 不成标签的「<」：文件不完整
    if (text !== undefined) { if (value && stack.length === value.depth) value.text += text; else if (text.trim() && stack.length < 2) return null; continue; }
    if (plistClosed) return null;
    if (!slash && !selfClose) {
      if (stack.length === 0 && name !== "plist") return null;
      if (stack.length === 1 && (name !== "dict" || rootDone)) return null; // 根只能是一个 dict
      stack.push(name);
      if (stack.length === 3) value = { name, depth: 3, text: "", nested: false };   // 根字典的一个值（或 key）
      else if (stack.length > 3 && value) value.nested = true;
      continue;
    }
    if (selfClose) {
      if (stack.length <= 1) return null;      // plist 外或根位置上的空元素（如 <array/>）
      if (stack.length === 2) {                // <true/> 之类的值
        if (expectKey || name === "key") return null;
        pendingKey = null; expectKey = true;
      }
      continue;
    }
    if (stack.at(-1) !== name) return null;   // 标签不配对
    stack.pop();
    if (stack.length === 2 && value) {
      if ((name === "key") !== expectKey) return null; // 缺值的 key、连着两个值都不算
      expectKey = name !== "key";
      if (name === "key") pendingKey = value.nested ? null : value.text;
      else {
        if (pendingKey === key && name === "string" && !value.nested && found === null) found = value.text;
        pendingKey = null;
      }
      value = null;
    } else if (stack.length === 1 && name === "dict") { if (!expectKey) return null; rootDone = true; }
    else if (stack.length === 0 && name === "plist") plistClosed = true;
  }
  return plistClosed && rootDone ? found : null;
}
