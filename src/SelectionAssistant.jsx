import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { Button, PageHeading } from "./components.jsx";
import "./selection-assistant.css";

// AI 划词助手 v2（#190，PRD docs/product/2026-12-18-AI划词助手-PRD-v2.md，常浩 12-18 定稿）。
// 划词翻译、译文替换做在数码世界桌面外壳里（desktop/app-shell）：取字和替换用系统辅助功能，翻译只用 Apple 翻译（本机）。
// 这一页只显示外壳报来的状态（dwNative 消息），先写个大概，UI 由常浩后续精修。

export const STEPS = [
  { id: "read", title: "看不懂的外文", how: ["在任意应用里选中文字", "旁边浮出数码世界小图标", "点一下，小窗出中文"] },
  { id: "reply", title: "中文要发成英文", how: ["在输入框里选中自己写的中文", "点小图标，小窗出英文", "点「替换」，原地换成英文"] },
];
export const PACK_HINT = "系统设置 → 通用 → 语言与地区 → 翻译语言，下载「中文（普通话，简体）」和「英语」（美国或英国都行）";
const AX_SETTINGS = "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility";
export const LANGUAGE_SETTINGS = "x-apple.systempreferences:com.apple.Localization-Settings.extension";

function native() {
  return typeof window !== "undefined" ? window.webkit?.messageHandlers?.dwNative : undefined;
}

export async function askNative(action = "status") {
  const handler = native();
  if (!handler) return null;
  return handler.postMessage({ action });
}

const PACK = { installed: "已下载", supported: "没下载", unsupported: "系统不支持" };
const LOGIN = { enabled: "已开", requiresApproval: "等你在系统设置「登录项」里允许", off: "没开" };

export function statusRows(s) {
  if (!s) return [];
  const packs = s.languagePacks || {};
  return [
    ["划词翻译", s.enabled ? "开着" : "关着"],
    ["辅助功能权限", s.accessibility ? "已授权" : "没授权（划词取不到字）"],
    ["中文 → 英文语言包", PACK[packs["zh-en"]] || "读不到"],
    ["英文 → 中文语言包", PACK[packs["en-zh"]] || "读不到"],
    ["开机自动打开", LOGIN[s.loginItem] || "读不到"],
  ];
}

// 请求先后：只认最后发出的那一次（先点「关掉」、早先的「读取」后回来，不会把状态盖回「开着」）。
export function latestOnly() {
  let seq = 0;
  return { start: () => ++seq, isLatest: token => token === seq };
}

function useNativeStatus() {
  const [state, setState] = useState({ status: null, inShell: !!native(), busy: true, error: "" });
  const live = useRef(true);
  const order = useRef(latestOnly());
  const run = useCallback(async action => {
    const mine = order.current.start();
    setState(prev => ({ ...prev, busy: true }));
    try {
      const status = await askNative(action);
      if (live.current && order.current.isLatest(mine)) setState({ status, inShell: !!native(), busy: false, error: "" });
    } catch (error) {
      if (live.current && order.current.isLatest(mine)) setState(prev => ({ ...prev, busy: false, error: error?.message || "读不到桌面应用的状态" }));
    }
  }, []);
  useEffect(() => {
    live.current = true;
    void run("status");
    const onFocus = () => { if (document.visibilityState === "visible") void run("status"); };
    window.addEventListener("focus", onFocus);
    return () => { live.current = false; window.removeEventListener("focus", onFocus); };
  }, [run]);
  return { ...state, run };
}

export function SelectionView({ read }) {
  const { status, inShell, error, run } = read;
  const packs = Object.values(status?.languagePacks || {});
  // 「没下载」才给下载入口；「系统不支持」（macOS 26 以下）下载也没用，单独说明
  const packsMissing = packs.includes("supported");
  const packsUnsupported = packs.includes("unsupported");
  return <>
    <section className="sa-card" aria-labelledby="sa-status-title">
      <h2 id="sa-status-title" className="sa-h">状态</h2>
      {!inShell && <p className="sa-status" role="status">划词翻译在「数码世界」桌面应用里运行。用桌面应用打开这一页，才看得到状态。</p>}
      {inShell && !status && !error && <p className="sa-status" role="status">正在读取桌面应用的状态…</p>}
      {error && <p className="sa-status" role="alert">{error}</p>}
      {status && <dl className="sa-rows">{statusRows(status).map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>}
      {status && <div className="sa-actions">
        {!status.accessibility && <Button onClick={() => run("requestAccessibility")}>授权辅助功能</Button>}
        {!status.accessibility && <a className="sa-link" href={AX_SETTINGS} rel="noopener">打开系统设置 <ArrowUpRight size={14} aria-hidden="true" /></a>}
        <Button secondary onClick={() => run(status.enabled ? "disable" : "enable")}>{status.enabled ? "关掉划词翻译" : "打开划词翻译"}</Button>
      </div>}
      {packsMissing && <p className="sa-note">语言包要自己下载一次：{PACK_HINT}。 <a className="sa-link" href={LANGUAGE_SETTINGS} rel="noopener">打开语言与地区 <ArrowUpRight size={14} aria-hidden="true" /></a></p>}
      {packsUnsupported && <p className="sa-note">这台电脑的系统不支持 Apple 翻译的这个方向（要 macOS 26 或更新），下载语言包也用不了。</p>}
    </section>
    <section className="sa-card" aria-labelledby="sa-how-title">
      <h2 id="sa-how-title" className="sa-h">怎么用</h2>
      <ol className="sa-steps">
        {STEPS.map(step => <li key={step.id}>
          <b>{step.title}</b>
          <span className="sa-how">{step.how.map((part, i) => <React.Fragment key={i}>{i > 0 && <i aria-hidden="true">→</i>}<span>{part}</span></React.Fragment>)}</span>
        </li>)}
      </ol>
      <p className="sa-note">鼠标划过图标不翻译，点了才翻译。「替换」只在选中时光标在输入框里才出现；网页正文、聊天记录里选中的文字只看译文。中文译成英文，其他语言译成中文。</p>
      <p className="sa-note">翻译用 macOS 自带的 Apple 翻译，在本机完成，文字不出这台电脑；数码世界不保存选中的文字和译文。选中的文字先用辅助功能读取，不经剪贴板；辅助功能读不到的应用（如微信），点了图标才对原应用发一次「拷贝」取字，取完把剪贴板按原样还原（你自己复制了新内容不覆盖），这类应用只给复制、不给替换。替换时只读选区位置和原位置那一小段核对，不读整个输入框。替换优先直接写回输入框；明确没写进去才临时借用剪贴板（只在本机），输入框接收后、剪贴板没被别人改过才还原，期间你自己复制的新内容不会被覆盖。</p>
    </section>
  </>;
}

export function SelectionAssistantPage() {
  const read = useNativeStatus();
  return <>
    <PageHeading page="selection" action={read.inShell &&
      <Button secondary disabled={read.busy} onClick={() => read.run("status")}><RefreshCw size={16} />{read.busy ? "正在读取…" : "重新读取"}</Button>
    } />
    <SelectionView read={read} />
  </>;
}
