import React, { useEffect, useRef, useState } from "react";
import { Button } from "./components.jsx";
import "./selection-assistant.css";

// 划词翻译结果小窗（#190）：桌面外壳的浮窗加载 #/translate，翻译在原生那边做完，经 dw-translate 事件送过来。
// 按钮经 dwTranslate 消息交回外壳：复制、替换（只在输入框里选中时给）、关闭；每条都带上这次请求的编号，外壳只认当前请求。先写个大概，UI 由常浩后续精修。

function post(message) {
  window.webkit?.messageHandlers?.dwTranslate?.postMessage(message);
}

export default function TranslatePopup() {
  const [data, setData] = useState(null);
  const [copied, setCopied] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    document.documentElement.classList.add("tp-root");
    const onData = event => { setCopied(false); setData(event.detail); };
    window.addEventListener("dw-translate", onData);
    post(readyMessage(window.location.search));
    return () => window.removeEventListener("dw-translate", onData);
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

export function PopupView({ data, copied = false, onAction }) {
  if (!data) return null;
  return <>
    <p className="tp-src">{data.source}</p>
    {data.state === "loading" && <p className="tp-meta">正在翻译…</p>}
    {data.state === "error" && <p className="tp-err" role="alert">{data.message}</p>}
    {data.state === "done" && <>
      <p className="tp-out">{data.result}</p>
      {data.notice && <p className="tp-err" role="alert">{data.notice}</p>}
      <p className="tp-meta">{data.from ? `${data.from} → ${data.to} · ` : ""}Apple 翻译（本机）</p>
    </>}
    <div className="tp-actions">
      {data.state === "done" && data.canReplace && <Button onClick={() => onAction("replace")}>替换</Button>}
      {data.state === "done" && <Button secondary onClick={() => onAction("copy")}>{copied ? "已复制" : "复制"}</Button>}
      <Button secondary onClick={() => onAction("close")}>关闭</Button>
    </div>
  </>;
}
