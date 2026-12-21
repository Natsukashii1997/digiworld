// 超级剪贴板（#195）和桌面外壳之间的消息：历史存在外壳那边，网页只经 dwClipboard 读写，不经 5178 服务端。

export const inShell = () => typeof window !== "undefined" && !!window.webkit?.messageHandlers?.dwClipboard;

export async function askClipboard(action, detail = {}) {
  const handler = typeof window === "undefined" ? undefined : window.webkit?.messageHandlers?.dwClipboard;
  if (!handler) return null;
  return handler.postMessage({ action, ...detail });
}

export const KIND = { text: "文字", link: "链接", image: "图片", file: "文件" };

// 不能自动记录时说清原因和怎么开；能记就返回 null。
export function accessProblem(status) {
  if (!status) return null;
  if (status.access === "denied") return "系统设置里关掉了数码世界读取剪贴板的权限，现在记不了复制历史。";
  if (status.access === "ask") return "系统现在是「每次询问」，数码世界不会自动读剪贴板，记不了复制历史。把它改成「允许」就会开始记。";
  return null;
}

export function rowTitle(item) {
  if (item.kind === "image") return item.title ? `图片 · ${item.title}` : "图片";
  return item.title || "（空）";
}
