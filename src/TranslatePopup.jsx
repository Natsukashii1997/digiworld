import React, { useEffect, useRef, useState } from "react";
import "./selection-assistant.css";

// 划词翻译结果小窗（#190；2026-12-22 落地定稿方案 B · v2 精修：亮色数码流光卡，见 docs/DECIDED.md）。
// 桌面外壳的透明无框浮窗加载 #/translate，翻译在原生那边做完，经 dw-translate 事件送过来。
// 按钮经 dwTranslate 消息交回外壳：复制、替换（只在输入框里选中时给）、关闭；每条都带上这次请求的编号，外壳只认当前请求。

function post(message) {
  window.webkit?.messageHandlers?.dwTranslate?.postMessage(message);
}

function PixelEgg() {
  return (
    <svg className="tp-px" width="11" height="13" viewBox="0 0 12 14" aria-hidden="true">
      <path fill="var(--tp-ink)" d="M4 0h4v1H4zm-2 1h2v1H2zm6 0h2v1H8zM1 2h1v2H1zm9 0h1v2h-1zM0 4h1v6H0zm11 0h1v6h-1zM1 10h1v2H1zm9 0h1v2h-1zM2 12h2v1H2zm6 0h2v1H8zM4 13h4v1H4z" />
      <path fill="var(--tp-egg-shell)" d="M4 1h4v1h2v2h1v6h-1v2H8v1H4v-1H2v-2H1V4h1V2h2z" />
      <path fill="var(--orange)" d="M4 3h2v1H4zm-1 1h4v1H3zm2 1h2v1H5zM4 9h3v1H4z" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M2.5 2.5l7 7m0-7l-7 7" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 6h8M7 3l3 3-3 3" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="5" width="8" height="8" rx="1.5" />
      <path d="M3 11V4a1 1 0 0 1 1-1h7" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 8.5l3.5 3.5L13 4.5" />
    </svg>
  );
}

function ReplaceIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h9l-2.5-2.5M13 10H4l2.5 2.5" />
    </svg>
  );
}

export default function TranslatePopup() {
  const [data, setData] = useState(null);
  const [copied, setCopied] = useState(false);
  const box = useRef(null);
  const latest = useRef(null);
  useEffect(() => {
    document.documentElement.classList.add("tp-root");
    const onData = event => { latest.current = event.detail; setCopied(false); setData(event.detail); };
    const onKey = escapeToClose(latest, post);
    window.addEventListener("dw-translate", onData);
    window.addEventListener("keydown", onKey);
    post(readyMessage(window.location.search));
    return () => {
      window.removeEventListener("dw-translate", onData);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  useEffect(() => {
    if (box.current) post({ action: "height", value: Math.ceil(box.current.getBoundingClientRect().height) });
  }, [data, copied]);
  return <main ref={box} className="tp" aria-live="polite">
    <PopupView data={data} copied={copied} onAction={action => { post(actionMessage(action, data)); if (action === "copy") setCopied(true); }} />
  </main>;
}

// 就绪消息带上外壳这次加载给的导航编号（地址里的 ?nav=），外壳只认当前这次加载的就绪。
export function readyMessage(search) {
  const nav = Number(new URLSearchParams(search).get("nav"));
  return { action: "ready", nav: Number.isInteger(nav) && nav > 0 ? nav : null };
}

// 发回外壳的按钮消息：带上请求编号，旧请求的按钮不会作用到新的选区上。
export function actionMessage(action, data) {
  return { action, id: data?.id };
}

// Esc 关闭同样要带当前请求的编号，否则外壳当成旧页面的消息不理。监听只挂一次，所以每次按键时才取最新的请求。
export function escapeToClose(latest, send) {
  return event => { if (event.key === "Escape") send(actionMessage("close", latest.current)); };
}

export function PopupView({ data, copied = false, onAction }) {
  if (!data) return null;
  const isLoading = data.state === "loading";
  const isDone = data.state === "done";
  const isError = data.state === "error";
  const isLong = typeof data.result === "string" && (data.result.length > 26 || data.result.includes("\n"));
  const hasSource = Boolean(data.source);

  return (
    <div className={`tp-shell${isLoading ? " is-loading" : ""}`}>
      <div className="tp-inner">
        <div className="tp-body">
          <div className="tp-top">
            {hasSource ? <p className="tp-src">{data.source}</p> : (isDone ? <p className={`tp-out${isLong ? " is-long" : ""}`}>{data.result}</p> : null)}
            <button type="button" className="tp-close" aria-label="关闭" onClick={() => onAction("close")}>
              <CloseIcon />
            </button>
          </div>
          {isLoading && (
            <p className="tp-loading">
              <span className="tp-load-dots" aria-hidden="true"><i /><i /><i /></span>
              <span>正在翻译…</span>
            </p>
          )}
          {isError && <p className="tp-notice" role="alert">{data.message}</p>}
          {isDone && (
            <>
              {hasSource && <p className={`tp-out${isLong ? " is-long" : ""}`}>{data.result}</p>}
              {data.notice && <p className="tp-notice" role="alert">{data.notice}</p>}
            </>
          )}
        </div>
        {isDone && (
          <div className="tp-foot">
            <div className="tp-meta">
              <PixelEgg />
              {data.from && data.to && (
                <span className="tp-pair">
                  <span>{data.from}</span>
                  <ArrowIcon />
                  <span>{data.to}</span>
                </span>
              )}
            </div>
            <div className="tp-acts">
              {data.canReplace ? (
                <>
                  <button
                    type="button"
                    className={`tp-btn${copied ? " is-copied" : ""}`}
                    onClick={() => onAction("copy")}
                  >
                    {copied && <CheckIcon />}
                    <span>{copied ? "已复制" : "复制"}</span>
                  </button>
                  <button
                    type="button"
                    className="tp-btn is-pri"
                    onClick={() => onAction("replace")}
                  >
                    <ReplaceIcon />
                    <span>替换</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={`tp-btn is-soft-pri${copied ? " is-copied" : ""}`}
                  onClick={() => onAction("copy")}
                >
                  {copied ? <CheckIcon /> : <CopyIcon />}
                  <span>{copied ? "已复制" : "复制"}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
