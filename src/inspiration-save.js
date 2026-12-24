// 设计灵感采集（#199）存进 Design 资产的那几步：灵感采集页和工具轮盘（#240）共用。
import { request, writeState } from "./api.js";
import { uploadDesignImage } from "./design-images.js";
import { current, makeAsset } from "./store.js";
import { waitJob } from "./tool-job.js";
import { saveWorkspaceEdit } from "./workspace-refresh.js";

export const SOURCE = "设计灵感采集：";
export const inspirationsOf = state => (state?.assets || []).filter(asset => asset.type === "Design" && !asset.deletedAt && !asset.archived && String(current(asset).source || "").startsWith(SOURCE));

export function draftAsset(result, image) {
  const host = new URL(result.url).hostname.replace(/^www\./, "");
  return makeAsset({ type: "Design", title: (result.siteName || host).slice(0, 80), description: `${host} 的配色、字体和间距`,
    content: result.designMd, source: SOURCE + result.url, design: { kind: "prompt", image } });
}

const bytesOf = base64 => Uint8Array.from(atob(base64), c => c.charCodeAt(0));
/** 传好首屏截图，做出还没入库的资产。结果不明时重试要沿用同一份，才不会存两份。 */
export const draftOf = async result => draftAsset(result, await uploadDesignImage(new Blob([bytesOf(result.image)], { type: "image/jpeg" })));

/** 存进工作区，返回存好以后的工作区；已经在里面就不再存。 */
export async function saveDraft(asset) {
  const before = await request("/workspace");
  return before.assets.some(one => one.id === asset.id) ? before
    : saveWorkspaceEdit(before, { ...before, assets: [asset, ...before.assets] }, () => request("/workspace"), writeState);
}

/** 采集一个网页并存好，返回资产名字。 */
export async function collectDesign(url) {
  const asset = await draftOf(await waitJob("inspiration", await request("/inspiration", { url })));
  await saveDraft(asset);
  return current(asset).title;
}
