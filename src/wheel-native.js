// 轮盘和桌面外壳之间的消息（#232）：贴回原应用、读剪贴板、开主窗口都由外壳做，网页经 dwWheel 请求。
const handler = name => (typeof window === "undefined" ? undefined : window.webkit?.messageHandlers?.[name]);
const ask = name => async (action, detail = {}) => {
  const to = handler(name);
  if (!to) throw Error("要在数码世界桌面应用里用");
  return to.postMessage({ action, ...detail });
};
export const inShell = () => !!handler("dwWheel");
export const askWheel = ask("dwWheel");
export const askOverlay = ask("dwOverlay");
export const askNative = ask("dwNative");
