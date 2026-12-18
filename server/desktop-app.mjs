// 数码世界桌面应用（desktop/app-shell，划词翻译在里面，#190）装没装：只看「应用程序」「个人应用程序」里有没有本外壳的 Info.plist。
// 和旧的 Easydict 探测一样只在正式入口配置（server/index.mjs 传 discovery.desktopApp.home）；没配置就是不知道，不读宿主机。
import { access, constants } from "node:fs/promises";
import { join } from "node:path";

export const DESKTOP_APP = "数码世界.app";

export function desktopAppPaths(home, systemApps = "/Applications") {
  return [join(systemApps, DESKTOP_APP), join(home, "Applications", DESKTOP_APP)].map(app => join(app, "Contents/Info.plist"));
}

// true：找到；false：两处都确定没有；null：没配置，或有一处读不了（权限等），核实不了。
export function desktopAppProbe(config) {
  if (!config?.home) return async () => null;
  return async () => {
    let unsure = false;
    for (const path of desktopAppPaths(config.home, config.systemApps)) {
      try { await access(path, constants.R_OK); return true; } catch (error) {
        if (error?.code !== "ENOENT" && error?.code !== "ENOTDIR") unsure = true;
      }
    }
    return unsure ? null : false;
  };
}
