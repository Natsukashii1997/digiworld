import React, { useCallback, useEffect, useRef, useState } from "react";
import { File, Image as ImageIcon, Link2, Pin, PinOff, Text, Trash2 } from "lucide-react";
import { Button, PageHeading } from "./components.jsx";
import { ago } from "./HomeOverviewContent.jsx";
import { request, writeState } from "./api.js";
import { latestOnly } from "./SelectionAssistant.jsx";
import { KIND, accessProblem, askClipboard, inShell, rowTitle } from "./clipboard-native.js";
import { TARGET, createTransfer, targetsOf } from "./clipboard-transfer.js";
import "./clipboard.css";

// 超级剪贴板（#195，PRD docs/product/2026-12-19-超级剪贴板-PRD.md）：同一份历史两个入口。
// #/clipboard 是菜单栏图标点开的小窗，选一条就贴回原应用；#clipboard 页看完整历史、管设置。先写个大概，UI 由常浩后续精修。

const ICON = { text: Text, link: Link2, image: ImageIcon, file: File };
const transfer = createTransfer({ request, writeState });

export function useClipboard(limit) {
  const [state, setState] = useState({ items: [], found: 0, status: null, loading: true, error: "" });
  const [query, setQuery] = useState("");
  const [note, setNote] = useState(null);
  const order = useRef(latestOnly()), live = useRef(true), search = useRef({ query, limit });
  search.current = { query, limit };
  const load = useCallback(async () => {
    const mine = order.current.start();
    try {
      const reply = await askClipboard("list", search.current);
      if (!live.current || !order.current.isLatest(mine)) return;
      setState({ items: reply?.items || [], found: reply?.found || 0, status: reply?.status || null, loading: false, error: reply?.status?.error || "" });
    } catch (error) {
      if (live.current && order.current.isLatest(mine)) setState(prev => ({ ...prev, loading: false, error: error?.message || "读不到剪贴板历史" }));
    }
  }, []);
  useEffect(() => { void load(); }, [load, query, limit]);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  // 改动类动作：做完重读列表；出错就地说明
  const act = useCallback(async (action, detail) => {
    setNote(null);
    try {
      const reply = await askClipboard(action, detail);
      // 历史库出错时状态里已经带着原因，不再说是被清掉了
      if (reply?.ok === false && !reply.status?.error) setNote({ tone: "error", text: "没成功：这条可能已经被清掉了，请重新选。" });
      await load();
      return reply;
    } catch (error) {
      setNote({ tone: "error", text: error?.message || "没成功，请重试。" });
      return null;
    }
  }, [load]);
  return { ...state, query, setQuery, note, setNote, load, act };
}

export async function transferItem(item, target, { ask = askClipboard, move = transfer } = {}) {
  const reply = await ask("text", { id: item.id });
  if (!reply?.text) throw Error("读不到这条的文字，可能已经被清掉了。");
  return move(target, reply.text);
}

export function ClipRow({ item, selected = false, busy = false, onUse, useLabel, onPin, onDelete, onTransfer, onExclude, onHover }) {
  const Icon = ICON[item.kind] || Text;
  const name = rowTitle(item);
  return <li className={"cb-row" + (selected ? " is-selected" : "")} onMouseMove={onHover} data-clip={item.id}>
    <button type="button" className="cb-main" onClick={onUse} aria-label={`${useLabel}：${name.slice(0, 60)}`}>
      <Icon size={16} aria-hidden="true" />
      <span className="cb-body">
        {item.thumb && <img className="cb-thumb" src={item.thumb} alt="" />}
        <span className="cb-title">{name}</span>
        <span className="cb-meta">{[KIND[item.kind], item.appName, ago(new Date(item.at).toISOString()), item.copies > 1 && `复制过 ${item.copies} 次`, item.pinned && "已固定"].filter(Boolean).join(" · ")}</span>
      </span>
    </button>
    <span className="cb-tools">
      {targetsOf(item).map(target => <button type="button" key={target} className="cb-tool" disabled={busy} onClick={() => onTransfer(target)}>存{TARGET[target]}</button>)}
      {onExclude && item.app && <button type="button" className="cb-tool" onClick={onExclude}>不再记这个应用</button>}
      <button type="button" className="cb-tool" onClick={onPin} aria-label={item.pinned ? "取消固定" : "固定"} title={item.pinned ? "取消固定" : "固定"}>{item.pinned ? <PinOff size={15} aria-hidden="true" /> : <Pin size={15} aria-hidden="true" />}</button>
      <button type="button" className="cb-tool" onClick={onDelete} aria-label="删除这条" title="删除这条"><Trash2 size={15} aria-hidden="true" /></button>
    </span>
  </li>;
}

export function Problem({ clip }) {
  const problem = accessProblem(clip.status);
  return <>
    {problem && <p className="cb-alert" role="alert">{problem} <button type="button" className="cb-tool" onClick={() => clip.act("allowAccess")}>去系统设置打开</button></p>}
    {clip.status?.paused && <p className="cb-alert" role="status">已暂停记录，现在复制的内容不会留下。 <button type="button" className="cb-tool" onClick={() => clip.act("resume")}>继续记录</button></p>}
    {clip.error && <p className="cb-alert" role="alert">{clip.error}</p>}
    {clip.note && <p className="cb-alert" role={clip.note.tone === "error" ? "alert" : "status"}>{clip.note.text}</p>}
  </>;
}

export const emptyText = clip => clip.loading ? "正在读取…" : clip.query.trim() ? "没有搜到，换个词试试。" : "还没有记录。复制点东西，这里就会出现。";

function useTransfer(clip, onDone) {
  const [busy, setBusy] = useState(false);
  const run = async (item, target) => {
    if (busy) return;
    setBusy(true);
    clip.setNote(null);
    try {
      const result = await transferItem(item, target);
      clip.setNote({ tone: "success", text: result.message });
      await onDone?.(target, result);
    } catch (error) {
      clip.setNote({ tone: "error", text: error?.message || "转存失败，请重试。" });
    } finally { setBusy(false); }
  };
  return { busy, run };
}

// 小窗按键：上下选、回车贴、Esc 关。输入法组字期间的回车和方向键归输入法。
export function popupKey(event, { index, count }) {
  if (event.isComposing || event.keyCode === 229) return null;
  if (event.key === "Escape") return { type: "close" };
  if (event.key === "ArrowDown") return { type: "move", index: Math.min(index + 1, count - 1) };
  if (event.key === "ArrowUp") return { type: "move", index: Math.max(index - 1, 0) };
  if (event.key === "Enter" && count > 0) return { type: "use", index };
  return null;
}

export function ClipboardPopup() {
  const clip = useClipboard(60);
  const [index, setIndex] = useState(0);
  const input = useRef(null), list = useRef(null);
  const { load, setQuery, setNote } = clip;
  const { busy, run } = useTransfer(clip);
  useEffect(() => {
    document.documentElement.classList.add("cb-root");
    const onNative = event => {
      if (event.detail === "open") { setQuery(""); setIndex(0); setNote(null); input.current?.focus(); }
      void load();
    };
    window.addEventListener("dw-clipboard", onNative);
    const nav = Number(new URLSearchParams(window.location.search).get("nav"));
    void askClipboard("ready", { nav: Number.isInteger(nav) && nav > 0 ? nav : null });
    return () => window.removeEventListener("dw-clipboard", onNative);
  }, [load, setQuery, setNote]);
  const at = Math.min(index, Math.max(clip.items.length - 1, 0));
  useEffect(() => { list.current?.querySelector(".is-selected")?.scrollIntoView({ block: "nearest" }); }, [at]);
  const use = async item => {
    if (!item) return;
    const reply = await clip.act("paste", { id: item.id });
    if (reply?.ok && !reply.status?.accessibility) setNote({ tone: "success", text: "已复制。数码世界还没有辅助功能权限，回到输入框按 ⌘V 粘贴。" });
  };
  const onKeyDown = event => {
    // 焦点在行内按钮上时，回车归那个按钮
    if (event.key === "Enter" && event.target !== input.current) return;
    const step = popupKey(event.nativeEvent, { index: at, count: clip.items.length });
    if (!step) return;
    event.preventDefault();
    if (step.type === "close") void askClipboard("close");
    if (step.type === "move") setIndex(step.index);
    if (step.type === "use") void use(clip.items[step.index]);
  };
  return <main className="cb-popup" onKeyDown={onKeyDown}>
    <input ref={input} className="cb-search" type="search" autoCorrect="off" autoCapitalize="off" spellCheck={false} autoFocus aria-label="搜索剪贴板历史" placeholder="搜索复制过的内容" value={clip.query} onChange={e => { setQuery(e.target.value); setIndex(0); }} />
    <Problem clip={clip} />
    {clip.items.length ? <ul className="cb-list" ref={list}>
      {clip.items.map((item, i) => <ClipRow key={item.id} item={item} selected={i === at} busy={busy} useLabel="粘贴" onHover={() => setIndex(i)}
        onUse={() => use(item)} onPin={() => clip.act(item.pinned ? "unpin" : "pin", { id: item.id })} onDelete={() => clip.act("delete", { id: item.id })}
        onTransfer={target => run(item, target)} />)}
    </ul> : <p className="cb-empty">{emptyText(clip)}</p>}
    <footer className="cb-foot">
      <span>点一条或按回车粘贴，Esc 关闭</span>
      <button type="button" className="cb-tool" onClick={() => askClipboard("openPage")}>{clip.found > clip.items.length ? `看全部 ${clip.found} 条` : "打开超级剪贴板页"}</button>
    </footer>
  </main>;
}

const PAGE = 50;

export function ClipboardView({ clip, shell, busy, onTransfer, onMore }) {
  const [clearing, setClearing] = useState(false);
  const s = clip.status;
  if (!shell) return <section className="cb-card"><p className="cb-line" role="status">复制历史由「数码世界」桌面应用记录，只存在这台电脑上。用桌面应用打开这一页，才看得到历史。</p></section>;
  return <>
    <section className="cb-card" aria-labelledby="cb-status">
      <h2 id="cb-status" className="cb-h">记录</h2>
      <Problem clip={clip} />
      {s && <p className="cb-line">{s.paused ? "已暂停" : accessProblem(s) ? "没在记录" : "正在记录"}，共 {s.total} 条，其中固定 {s.pinned} 条。保留最近 {s.maxDays} 天、最多 {s.maxItems} 条，固定的一直留着。</p>}
      {s && !s.accessibility && <p className="cb-line">还没有辅助功能权限：从小窗选一条只会复制，要自己按 ⌘V。在「AI 划词助手」页可以授权。</p>}
      {s && <div className="cb-actions">
        <Button secondary onClick={() => clip.act(s.paused ? "resume" : "pause")}>{s.paused ? "继续记录" : "暂停记录"}</Button>
        {!clearing && <Button secondary disabled={!s.total} onClick={() => setClearing(true)}>清空历史</Button>}
        {clearing && <>
          <span className="cb-line" role="alert">{s.total} 条全部删掉，包括固定的，不能恢复。</span>
          <Button onClick={async () => { await clip.act("clear"); setClearing(false); }}>确认清空</Button>
          <Button secondary onClick={() => setClearing(false)}>取消</Button>
        </>}
      </div>}
      {s && <div className="cb-line">不记这些应用：{s.excluded.length ? <ul className="cb-apps">{s.excluded.map(app => <li key={app.id}>{app.name}<button type="button" className="cb-tool" onClick={() => clip.act("include", { app: app.id })} aria-label={`恢复记录${app.name}`}>恢复记录</button></li>)}</ul> : "没有"}</div>}
    </section>
    <section className="cb-card cb-history" aria-labelledby="cb-history">
      <h2 id="cb-history" className="cb-h">历史</h2>
      <input className="cb-search" type="search" autoCorrect="off" autoCapitalize="off" spellCheck={false} aria-label="搜索剪贴板历史" placeholder="搜索内容或来源应用" value={clip.query} onChange={e => clip.setQuery(e.target.value)} />
      {clip.items.length ? <ul className="cb-list">
        {clip.items.map(item => <ClipRow key={item.id} item={item} busy={busy} useLabel="复制"
          onUse={async () => { if ((await clip.act("copy", { id: item.id }))?.ok) clip.setNote({ tone: "success", text: "已复制，到要用的地方按 ⌘V。" }); }}
          onPin={() => clip.act(item.pinned ? "unpin" : "pin", { id: item.id })} onDelete={() => clip.act("delete", { id: item.id })}
          onExclude={() => clip.act("exclude", { app: item.app })} onTransfer={target => onTransfer(item, target)} />)}
      </ul> : <p className="cb-empty">{emptyText(clip)}</p>}
      {clip.found > clip.items.length && <div className="cb-actions"><Button secondary onClick={onMore}>再显示 {Math.min(PAGE, clip.found - clip.items.length)} 条（还有 {clip.found - clip.items.length} 条）</Button></div>}
    </section>
    <section className="cb-card" aria-labelledby="cb-how">
      <h2 id="cb-how" className="cb-h">怎么用</h2>
      <p className="cb-line">点菜单栏上的剪贴板图标，小窗列出复制过的内容；点一条就贴进刚才的输入框，打字可以搜。</p>
      <p className="cb-note">文字、带格式的文字、图片和文件都会记，单张图片超过 5MB 不记。标了密码、临时或自动生成的内容不记，系统「密码」和钥匙串访问默认不记。划词翻译借用剪贴板时的内容不记。历史只存在这台电脑上，不进完整备份，也不会发出去。</p>
    </section>
  </>;
}

export function ClipboardPage({ adoptState }) {
  const [limit, setLimit] = useState(PAGE);
  const clip = useClipboard(limit);
  const { load } = clip;
  // 存进去后让主窗口的随手记、提示词跟着更新
  const { busy, run } = useTransfer(clip, async (target, result) => {
    if (target === "collection") return;
    try { adoptState(result.workspace || await request("/workspace")); } catch { /* 已经存好，回到那一页时会重新读取 */ }
  });
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("focus", refresh);
    window.addEventListener("dw-clipboard", refresh);
    return () => { window.removeEventListener("focus", refresh); window.removeEventListener("dw-clipboard", refresh); };
  }, [load]);
  return <>
    <PageHeading page="clipboard" />
    <ClipboardView clip={clip} shell={inShell()} busy={busy} onTransfer={run} onMore={() => setLimit(n => n + PAGE)} />
  </>;
}
