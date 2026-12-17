import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { request } from "./api.js";
import { Button, PageHeading, SourceReadError } from "./components.jsx";
import { fmtTime } from "./cockpit-ui.jsx";
import "./disk-slim.css";

// 磁盘清理（小工具合集，常浩 2026-12-17）：只读磁盘瘦身的状态、给一个打开它面板的入口，不重写清理功能。
// 两边按 disk-slim docs/PRD.md 3.5 的约定说话：状态文件（由 /api/disk-slim 只读）加 `diskslim://` 链接，不开本地端口。
const LEVEL_WORD = { ok: "充足", low: "偏紧", critical: "告急" };
export const gb = bytes => Number.isFinite(bytes) ? (bytes / 1e9).toFixed(bytes >= 100e9 ? 0 : 1) : "—";

// 链接带上按钮在屏幕上的位置（点，主屏左上为原点），磁盘瘦身把面板开在它旁边；宽高超出 0–400 点会被拒收，这里夹住。
export function diskSlimLink(rect, view = window) {
  const chrome = Math.max(0, (view.outerHeight || 0) - (view.innerHeight || 0));
  const clamp = n => Math.min(400, Math.max(1, n));
  const x = (view.screenX || 0) + rect.left, y = (view.screenY || 0) + chrome + rect.top;
  return `diskslim://panel/toggle?x=${x.toFixed(1)}&y=${y.toFixed(1)}&w=${clamp(rect.width).toFixed(1)}&h=${clamp(rect.height).toFixed(1)}`;
}

// 只认最后发出的那次读取：定时刷新和回到前台的读取重叠时，先发后到的旧结果不覆盖新的。
export function latestOnly() {
  let last = 0;
  return { begin: () => ++last, isLatest: token => token === last };
}

// 读状态：进页面读一次，窗口回到前台再读；之后每分钟读一次（磁盘瘦身至少每 5 分钟重写一次文件）。
export function useDiskSlim() {
  const [read, setRead] = useState({ data: null, error: "", busy: true });
  const live = useRef(true);
  const order = useRef(null);
  if (!order.current) order.current = latestOnly();
  const load = useCallback(async () => {
    const token = order.current.begin();
    const current = () => live.current && order.current.isLatest(token);
    setRead(prev => ({ ...prev, busy: true }));
    try {
      const data = await request("/disk-slim");
      if (current()) setRead({ data, error: "", busy: false });
    } catch (error) {
      if (current()) setRead(prev => ({ ...prev, error: error.message || "读取失败", busy: false }));
    }
  }, []);
  useEffect(() => {
    live.current = true;
    void load();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60000);
    const onFocus = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("focus", onFocus);
    return () => { live.current = false; clearInterval(timer); window.removeEventListener("focus", onFocus); };
  }, [load]);
  return { ...read, reload: load };
}

function stateLine(data) {
  if (!data) return "";
  if (!data.installed && data.state === "missing") return "这台电脑上没找到磁盘瘦身（/Applications/DiskSlim.app）。";
  if (data.state === "missing") return "还没读到磁盘瘦身的状态：打开一次它的面板就会写出来。";
  if (data.state === "unreadable") return "磁盘瘦身的状态文件读不懂，先打开它的面板刷新一次。";
  if (data.state === "stale") return `磁盘瘦身超过 1 小时没更新状态，可能没在运行；上次记录在 ${fmtTime(data.updatedAt)}。`;
  return "";
}

export function OpenDiskSlim({ className = "", children }) {
  // 链接在点下的那一刻按按钮的实际位置算；浏览器会先问一次是否打开磁盘瘦身，桌面外壳直接交给系统。
  return (
    <a className={"dk-open " + className} href="diskslim://panel/toggle" rel="noopener"
      onClick={event => { event.currentTarget.href = diskSlimLink(event.currentTarget.getBoundingClientRect()); }}>
      {children || <>打开磁盘瘦身 <ArrowUpRight size={14} aria-hidden="true" /></>}
    </a>
  );
}

function Gauge({ data }) {
  const used = data.totalBytes ? Math.min(1, Math.max(0, 1 - data.availableBytes / data.totalBytes)) : null;
  return used == null ? null : (
    <div className="dk-bar" role="img" aria-label={`已用 ${Math.round(used * 100)}%，可用 ${gb(data.availableBytes)} GB`}>
      <i style={{ width: `${(used * 100).toFixed(1)}%` }} />
    </div>
  );
}

// 首页第 4 块的内容（常浩 12-17：「就把原本第四个的项目空间改为磁盘清理」），模块外框与位置不变。
export function DiskSlimScreen({ read }) {
  const { data, error } = read;
  const fresh = data?.state === "fresh";
  return <>
    <SourceReadError title="磁盘瘦身状态" error={error} retained={!!data} onRetry={read.reload} />
    {!data && !error && <p className="hx-state" role="status">正在读取磁盘瘦身状态…</p>}
    {data && <div className={"dk-home" + (fresh ? " level-" + data.level : " unknown")}>
      {fresh ? <>
        <p className="dk-line"><span className="dk-level">{LEVEL_WORD[data.level]}</span>
          <span>可用 <b className="mono">{gb(data.availableBytes)}</b> GB{data.totalBytes ? <> / 共 <span className="mono">{gb(data.totalBytes)}</span> GB</> : null}</span></p>
        <Gauge data={data} />
        <p className="dk-meta">磁盘瘦身更新于 <time className="mono" dateTime={data.updatedAt}>{fmtTime(data.updatedAt)}</time>{data.panelOpen ? " · 面板开着" : ""}</p>
      </> : <p className="hx-empty">{stateLine(data)}</p>}
      {data.installed && <OpenDiskSlim className="dk-home-open" />}
    </div>}
  </>;
}

export function DiskSlimPage() {
  const read = useDiskSlim();
  const { data, error, busy } = read;
  const fresh = data?.state === "fresh";
  return <>
    <PageHeading page="diskslim" action={
      <Button secondary disabled={busy} onClick={read.reload}><RefreshCw size={16} />{busy ? "正在读取…" : "重新读取"}</Button>
    } />
    <section className={"dk-card" + (fresh ? " level-" + data.level : " unknown")} aria-labelledby="dk-card-title">
      <h2 id="dk-card-title" className="sr-only">磁盘空间</h2>
      <SourceReadError title="磁盘瘦身状态" error={error} retained={!!data} onRetry={read.reload} />
      {!data && !error && <p className="dk-meta" role="status">正在读取磁盘瘦身状态…</p>}
      {data && fresh && <>
        <p className="dk-big"><span className="dk-level">{LEVEL_WORD[data.level]}</span>
          <b className="mono">{gb(data.availableBytes)}</b><small>GB 可用</small>
          {data.totalBytes ? <span className="dk-total">共 <span className="mono">{gb(data.totalBytes)}</span> GB</span> : null}</p>
        <Gauge data={data} />
        <p className="dk-meta">磁盘瘦身更新于 <time className="mono" dateTime={data.updatedAt}>{fmtTime(data.updatedAt)}</time>
          {data.panelOpen ? " · 面板开着" : ""} · 低于 60 GB 偏紧、低于 30 GB 告急（磁盘瘦身的判定）</p>
      </>}
      {data && !fresh && <p className="dk-meta">{stateLine(data)}</p>}
      {data?.installed && <div className="dk-actions"><OpenDiskSlim className="button" /></div>}
      <p className="dk-note">清理在磁盘瘦身自己的面板里做，这里只看状态、给入口。浏览器里点「打开磁盘瘦身」会先问一次是否允许打开应用；数码世界桌面版直接打开。</p>
    </section>
  </>;
}
