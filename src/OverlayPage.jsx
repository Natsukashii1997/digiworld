import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button, PageHeading } from "./components.jsx";
import "./new-tools.css";

// 万物悬浮窗（#199）：悬浮窗由「数码世界」桌面应用开，这一页经 dwOverlay 消息管理；菜单栏图标里也能直接开。
const handler = () => typeof window === "undefined" ? undefined : window.webkit?.messageHandlers?.dwOverlay;
export const KIND = { window: "窗口", region: "屏幕区域", image: "图片" };

export function OverlayView({ shell, status, error, act }) {
  if (!shell) return <section className="nt-card"><p className="nt-line" role="status">悬浮窗由「数码世界」桌面应用来开。用最新版桌面应用打开这一页，就能悬浮窗口、屏幕区域和图片。</p></section>;
  const items = status?.items || [], full = status ? items.length >= status.max : true;
  return <>
    <section className="nt-card" aria-labelledby="ov-new">
      <h2 id="ov-new" className="nt-h">开一个悬浮窗</h2>
      {error && <p className="nt-alert" role="alert">{error}</p>}
      {status?.note && <p className="nt-alert" role="status">{status.note}</p>}
      <div className="nt-actions">
        <Button disabled={full} onClick={() => act("pickWindow")}>悬浮一个窗口</Button>
        <Button secondary disabled={full} onClick={() => act("pickRegion")}>框选屏幕区域</Button>
        <Button secondary disabled={full} onClick={() => act("pickImage")}>悬浮一张图片</Button>
      </div>
      {status && full && <p className="nt-line">最多同时开 {status.max} 个，先关掉一个。</p>}
      {status?.exactReturn === false && <p className="nt-line">这台 Mac 的系统早于 macOS 15.2，有的窗口认不出是哪个应用的，悬浮窗上就没有「回原应用」；升级系统后没有这个限制。</p>}
      {status && !status.screenRecording && <p className="nt-line">框选屏幕区域要「屏幕录制」权限，现在还没有；打开后要退出数码世界再打开一次。悬浮窗口和图片不受影响。 <button type="button" className="nt-tool" onClick={() => act("openScreenRecordingSettings")}>去系统设置打开</button></p>}
    </section>
    <section className="nt-card" aria-labelledby="ov-list">
      <h2 id="ov-list" className="nt-h">正在悬浮</h2>
      {items.length ? <>
        <ul className="nt-list">{items.map(item => <li key={item.id} className="nt-row">
          <span><span className="nt-name">{item.title}</span><span className="nt-meta">{[KIND[item.kind], item.app, item.problem, item.away && "原窗口最小化了或在别的桌面，画面可能停住"].filter(Boolean).join(" · ")}</span></span>
          <span className="nt-tools">
            <label>不透明度<input type="range" min="20" max="100" step="5" value={Math.round(item.opacity * 100)} aria-label={`${item.title}的不透明度`} onChange={e => act("opacity", { id: item.id, value: Number(e.target.value) / 100 })} /></label>
            {item.canReturn && <button type="button" className="nt-tool" onClick={() => act("source", { id: item.id })}>回原应用</button>}
            <button type="button" className="nt-tool" onClick={() => act("close", { id: item.id })} aria-label={`关掉${item.title}`}>关掉</button>
          </span>
        </li>)}</ul>
        <div className="nt-actions"><Button secondary onClick={() => act("closeAll")}>全部关掉</Button></div>
      </> : <p className="nt-line">{status ? "现在没有悬浮窗。" : "正在读取…"}</p>}
    </section>
    <section className="nt-card" aria-labelledby="ov-how">
      <h2 id="ov-how" className="nt-h">怎么用</h2>
      <p className="nt-line">拖动挪位置，拖边缘缩放，点一下回到原应用。鼠标移上去能调透明度和关掉。要悬浮网页，就选浏览器的窗口。</p>
      <p className="nt-note">悬浮窗只显示画面，不能在里面直接操作。原窗口最小化后画面会停住；有些应用（比如放受保护视频的）会显示黑屏。画面只在内存里，不保存、不外发。</p>
    </section>
  </>;
}

export function OverlayPage() {
  const [state, setState] = useState({ status: null, error: "" });
  const live = useRef(true);
  const act = useCallback(async (action, detail = {}) => {
    try {
      const status = await handler()?.postMessage({ action, ...detail });
      if (live.current && status) setState({ status, error: "" });
    } catch (error) {
      if (live.current) setState(prev => ({ ...prev, error: error?.message || "桌面应用没有回应，请重试。" }));
    }
  }, []);
  useEffect(() => {
    live.current = true;
    const refresh = () => void act("status");
    refresh();
    window.addEventListener("dw-overlay", refresh);
    window.addEventListener("focus", refresh);
    return () => { live.current = false; window.removeEventListener("dw-overlay", refresh); window.removeEventListener("focus", refresh); };
  }, [act]);
  return <><PageHeading page="overlay" /><OverlayView shell={!!handler()} {...state} act={act} /></>;
}
