import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  AppWindow, ArrowLeftRight, BookOpen, Bookmark, Calendar, Check, ClipboardPlus, File, FolderOpen, Globe, HardDrive, Image as ImageIcon, KeyRound, LayoutGrid, Link2, Lock,
  MessageSquareText, Palette, Pause, Pin, Play, Power, PowerOff, RefreshCw, ScanSearch, SquareDashed, SquarePen, StickyNote, Text, TriangleAlert, Undo2, Workflow, X,
} from "lucide-react";
import { ICONS } from "./Home.jsx";
import { ago } from "./HomeOverviewContent.jsx";
import { Pixel } from "./pixel.jsx";
import { request, writeState } from "./api.js";
import { askClipboard } from "./clipboard-native.js";
import { createTransfer } from "./clipboard-transfer.js";
import { readDesignImage } from "./design-images.js";
import { NOTE_MAX } from "./rich-note.js";
import { askNative, askOverlay, askWheel, inShell } from "./wheel-native.js";
import { createRunner } from "./wheel-actions.js";
import {
  CLOSED, PER_PAGE, SIZE, SOURCES, aimsAtFan, badgeOf, delta, fanOf, itemsOf, pageDots, pageOf, placeCard, placeWheel, point, reduce, sectorPath, toolState, wheelKey, wheelTools, wrap, zoneAt,
} from "./tool-wheel.js";
import "./tool-wheel.css";

// 工具轮盘（#232）：在任何应用里按鼠标滚轮键或 ⌥Tab 呼出，第一圈是全部工具，指到哪个就在外面展开它的下一步。
// 外壳把这一页铺在鼠标所在的屏幕上（透明），位置、原应用名经 dw-wheel 事件给过来；在浏览器里打开 #/wheel 只能看样子和用网页能做的部分。

const ICON = {
  write: SquarePen, keep: ClipboardPlus, note: StickyNote, bookmark: Bookmark, pin: Pin, prompt: MessageSquareText, disk: HardDrive, collect: ScanSearch, design: Palette,
  text: Text, link: Link2, image: ImageIcon, file: File, key: KeyRound, play: Play, pause: Pause, folder: FolderOpen, undo: Undo2, window: AppWindow, region: SquareDashed,
  close: X, on: Power, off: PowerOff, swap: ArrowLeftRight, lock: Lock, retry: RefreshCw, wait: RefreshCw, ai: Workflow, book: BookOpen, calendar: Calendar, globe: Globe,
};
const EDGE = 1.5, TOP = SIZE.fanOuter + EDGE; // 流光细边的宽度；裁切图形的圆心位置
const slice = (r, count) => sectorPath(SIZE.hole + 4, r, -180 / count, 180 / count, 6);

function Card({ item, armed, pastes, peek, full, image }) {
  if (!item) return null;
  const given = item.peek ? { title: "刚复制的内容", text: peek?.text || peek?.reason || (peek ? "剪贴板里没有文字" : "正在读取…") } : item.preview;
  if (!given) return null;
  const text = given.clip && full ? full : given.text || "", long = text.length > 1200;
  return <>
    <h2 className="tw-card-title">{given.title}</h2>
    <p className="tw-card-meta">{[given.meta, given.at && ago(given.at), item.run?.type !== "undo" && text.length > 60 && `${text.length} 字`].filter(Boolean).join(" · ")}</p>
    {(given.image || image) && <img className="tw-card-image" src={given.image || image} alt="" />}
    {text && <p className="tw-card-text">{long ? text.slice(0, 1200) + "…" : text}</p>}
    {pastes && item.run?.type === "paste" && <p className="tw-card-meta">贴过去以后，剪贴板里也换成这一段。</p>}
    {armed && <p className="tw-card-warn" role="alert">再点一次就执行，点别处取消。</p>}
  </>;
}

function Compose({ draft, setDraft, busy, error, onSave }) {
  const box = useRef(null);
  useEffect(() => { const at = box.current; at.focus(); at.setSelectionRange(at.value.length, at.value.length); }, []); // 有草稿就接着往后写
  return <form className="tw-compose" onSubmit={event => { event.preventDefault(); onSave(); }}>
    <label className="tw-card-title" htmlFor="tw-note">记一条</label>
    <textarea id="tw-note" ref={box} className="tw-input" value={draft} maxLength={NOTE_MAX} placeholder="想到什么先写下来" onChange={event => setDraft(event.target.value)}
      onKeyDown={event => { if (event.key === "Enter" && event.metaKey && !event.nativeEvent.isComposing) { event.preventDefault(); onSave(); } }} />
    {error && <p className="tw-card-warn" role="alert">{error}</p>}
    <div className="tw-compose-foot"><span>⌘ 回车存下，Esc 收起，草稿会留着</span><button type="submit" className="tw-button" disabled={busy || !draft.trim()}>{busy ? "正在存…" : "存进随手记"}</button></div>
  </form>;
}

// 圆盘、第二圈、圆心和详情卡。只管画，状态和动作都从外面来。
export function WheelView({ frame, view, tools, ctx, items, pages, fan, spin = 0, busy = "", idle = "指到工具，展开下一步", card, compose, onTool, onItem }) {
  const count = tools.length, tool = tools[view.tool], item = items[view.item], side = placeCard(frame, frame.area);
  const fanShape = fan && sectorPath(0, SIZE.fanOuter, fan.axis - fan.half, fan.axis + fan.half, 16);
  const said = view.notice, hint = busy ? "正在处理…" : item ? (view.armed === item.id ? item.confirm : item.hint) : tool ? "点一下打开这一页" : idle;
  const title = item ? item.label : tool ? tool.name : "数码世界", state = !item && tool ? toolState(tool.id, ctx) : item?.at ? ago(item.at) : "";
  const active = view.item >= 0 && item ? `tw-item-${view.item}` : tool ? `tw-tool-${tool.id}` : undefined;
  return <div className={`tw-wheel${view.by === "key" ? " is-key" : ""}`} style={{ left: frame.x, top: frame.y }} role="menu" aria-label="工具轮盘" aria-activedescendant={active} data-side={side.side}>
    <svg className="tw-shade" viewBox="-300 -300 600 600" aria-hidden="true">
      {fan && <path key={tool.id} className="tw-grow" d={fanShape} />}
      <circle r={SIZE.disc} />
    </svg>
    {fan && <div key={`rim-${tool.id}`} className="tw-rim tw-grow" style={{ clipPath: `path("${sectorPath(0, TOP, fan.axis - fan.half - 0.4, fan.axis + fan.half + 0.4, 17, TOP)}")` }}><i /></div>}
    <div className="tw-rim tw-rim-disc"><i /></div>
    <svg className="tw-face" viewBox="-300 -300 600 600" aria-hidden="true">
      {fan && <path key={tool.id} className="tw-grow" d={fanShape} />}
      <circle r={SIZE.disc} />
      {tool && <path className="tw-sector" d={slice(SIZE.disc, count)} style={{ transform: `rotate(${spin}deg)` }} />}
    </svg>
    {tools.map((one, i) => {
      const at = point(SIZE.icon, (i * 360) / count), out = point(3, (i * 360) / count), Icon = ICONS[one.id] || LayoutGrid, badge = badgeOf(one.id, ctx);
      return <button key={one.id} type="button" role="menuitem" tabIndex={-1} id={`tw-tool-${one.id}`} aria-haspopup="true" aria-expanded={i === view.tool && !!fan} aria-label={`${one.name}${badge === "!" ? "，磁盘空间紧张" : badge === "停" ? "，已暂停记录" : badge ? `，开着 ${badge} 个` : ""}`}
        className={`tw-tool tw-c-${one.id}${i === view.tool ? " is-on" : ""}`} style={{ left: at.x, top: at.y, "--out-x": `${out.x.toFixed(1)}px`, "--out-y": `${out.y.toFixed(1)}px`, "--late": i }}
        onClick={event => { if (event.detail === 0) { event.stopPropagation(); onTool?.(i); } }}>
        <span className="tw-tile"><Icon size={20} strokeWidth={2} aria-hidden="true" />{badge && <b className="tw-badge">{badge}</b>}</span>
        <span className="tw-name">{one.label}</span>
      </button>;
    })}
    <div className={`tw-center${said ? ` is-${said.tone}` : ""}`} role={said ? "status" : undefined}>
      {said ? <><span className="tw-said">{said.tone === "ok" ? <Check size={18} aria-hidden="true" /> : <TriangleAlert size={18} aria-hidden="true" />}</span><p className="tw-say">{said.text}</p></> : <>
        {!tool && <Pixel sprite="egg" size={26} />}
        <p className="tw-title">{title}</p>
        {state && <p className="tw-state">{state}</p>}
        <p className="tw-hint">{hint}</p>
      </>}
    </div>
    {fan && <div className={`tw-items tw-c-${tool.id}`} key={`${tool.id}-${view.page}`} role="group" aria-label={`${tool.name}：下一步`}>
      {items.map((one, i) => {
        const at = point(SIZE.fan, fan.angles[i]), Icon = ICON[one.icon] || LayoutGrid;
        return <button key={one.id} type="button" role="menuitem" tabIndex={-1} id={`tw-item-${i}`} aria-disabled={!one.run || undefined} data-item={one.id}
          className={`tw-item${i === view.item ? " is-on" : ""}${one.run ? "" : " is-dim"}${view.armed === one.id ? " is-armed" : ""}`} style={{ left: at.x, top: at.y }}
          onClick={event => { if (event.detail === 0) { event.stopPropagation(); onItem?.(i); } }}>
          {one.thumb ? <img className="tw-thumb" src={one.thumb} alt="" /> : <Icon size={18} strokeWidth={1.9} aria-hidden="true" className={one.icon === "wait" ? "tw-wait" : ""} />}
          <span className="tw-item-name">{view.armed === one.id ? one.confirm : one.label}</span>
        </button>;
      })}
      {pages > 1 && pageDots(pages, fan).map((at, i) => <i key={i} className={`tw-dot${i === view.page ? " is-on" : ""}`} style={{ left: at.x, top: at.y }} aria-hidden="true" />)}
    </div>}
    {(card || compose) && <aside className={`tw-card is-${side.side}`} style={{ left: side.x, width: SIZE.card }} aria-label={compose ? "记一条" : "详情"} role={compose ? "dialog" : undefined}>{compose || card}</aside>}
  </div>;
}

// 轮盘这一页常驻，发布了新版网页也不会自己换。比对首页引用的脚本，换了就等收起后请外壳重新加载。
const outdated = async () => {
  const mine = document.querySelector('script[type="module"][src]')?.getAttribute("src"), reply = await fetch("/", { cache: "no-store" });
  return !!mine && reply.ok && !(await reply.text()).includes(mine);
};
const DRAFT = "dw-wheel-draft";
const draftStore = { read: () => { try { return localStorage.getItem(DRAFT) || ""; } catch { return ""; } }, write: text => { try { text ? localStorage.setItem(DRAFT, text) : localStorage.removeItem(DRAFT); } catch { /* 存不下就只留在这次 */ } } };
const READ = {
  workspace: async () => (await request("/workspace")) || { notes: [], assets: [], assetActivity: [] }, collection: () => request("/collection/notes"), disk: () => request("/disk-slim"), organizer: () => request("/organizer"), ai: () => request("/ai-access"),
  clips: () => askClipboard("list", { query: "", limit: 17 }), overlay: () => askOverlay("status"), native: () => askNative("status"),
};
const NATIVE = ["clips", "overlay", "native"], FIRST = ["workspace", "disk", "organizer", ...NATIVE]; // 一打开就读的；收藏和执行方指到才读

// 读数：先用上次的，读到新的再换；同一份重复读只认最后一次。
function useReadings(shell) {
  const [state, setState] = useState({ data: {}, errors: {} });
  const order = useRef({}), fresh = useRef(new Set());
  const load = useCallback(source => {
    if (NATIVE.includes(source) && !shell) return;
    const mine = order.current[source] = (order.current[source] || 0) + 1;
    const settle = patch => { if (order.current[source] === mine) setState(prev => ({ data: { ...prev.data, ...patch.data }, errors: { ...prev.errors, [source]: patch.error || "" } })); };
    fresh.current.add(source);
    READ[source]().then(value => settle({ data: { [source]: value } }), error => { fresh.current.delete(source); settle({ error: error?.message || "读取失败" }); });
  }, [shell]);
  const ensure = useCallback(sources => sources.forEach(source => { if (!fresh.current.has(source)) load(source); }), [load]);
  const renew = useCallback(() => { fresh.current = new Set(); FIRST.forEach(load); }, [load]);
  return { ...state, load, ensure, renew };
}

// 详情卡要另外取的：剪贴板现在的文字、一条历史的全文、设计资产的截图。换了条目就不要旧的。
function useCardExtras(item, shell) {
  const [extra, setExtra] = useState({ id: "", peek: null, full: "", image: "" });
  const id = item?.id || "", clip = item?.preview?.clip, design = item?.preview?.design, peeks = !!item?.peek;
  useEffect(() => {
    let live = true, made = "";
    setExtra({ id, peek: null, full: "", image: "" });
    const put = patch => { if (live) setExtra(prev => ({ ...prev, ...patch })); };
    const wait = setTimeout(() => { // 只是划过的不去取
      if (peeks) (shell ? askWheel("clipboard", { peek: true }) : Promise.resolve({ reason: "点一下就读刚复制的内容" })).then(peek => put({ peek: peek || {} }), error => put({ peek: { reason: error.message } }));
      if (clip) askClipboard("text", { id: clip }).then(reply => put({ full: reply?.text || "" }), () => {});
      if (design) readDesignImage(design).then(blob => { if (live) put({ image: made = URL.createObjectURL(blob) }); }, () => {});
    }, 90);
    return () => { live = false; clearTimeout(wait); if (made) URL.revokeObjectURL(made); };
  }, [id, clip, design, peeks, shell]);
  return extra.id === id ? extra : { peek: null, full: "", image: "" };
}

export function ToolWheel() {
  const shell = inShell(), tools = useMemo(() => wheelTools(), []);
  const [view, send] = useReducer(reduce, CLOSED);
  const [frame, setFrame] = useState(null), [busy, setBusy] = useState(""), [draft, setDraft] = useState(draftStore.read), [draftError, setDraftError] = useState("");
  const { data, errors, load, ensure, renew } = useReadings(shell);
  const root = useRef(null), trail = useRef([]), hold = useRef(null), settle = useRef(0), later = useRef(0), turned = useRef({ sum: 0, at: 0 }), angle = useRef(0), working = useRef(false), old = useRef(false), leaving = useRef(false), turnOf = useRef(0); // turnOf：每次打开、收起都加一，没办完的事据此认出不是这一次了

  const ctx = { data, errors, shell, app: frame?.app || "", canPaste: !!frame?.accessibility };
  const tool = tools[view.tool], all = tool ? itemsOf(tool.id, ctx) : [];
  const { pages, page, items } = pageOf(all, view.page), axis = (view.tool * 360) / tools.length;
  // 多页时每页扇面一样大，翻页时鼠标下面不会突然落空
  const fan = tool ? fanOf(pages > 1 ? PER_PAGE : items.length, axis) : null, item = items[view.item], extra = useCardExtras(view.compose ? null : item, shell);
  if (tool) angle.current += delta(axis, angle.current); // 灰底顺着近的方向滑过去

  const runner = useMemo(() => createRunner({ shell, wheel: askWheel, clipboard: askClipboard, overlay: askOverlay, native: askNative, request, transfer: createTransfer({ request, writeState }) }), [shell]);
  const now = useRef({}); // 事件里要用的都是最新的
  now.current = { view: { ...view, page }, fan, items, all, pages, tools, frame };

  const leave = useCallback(() => {
    clearTimeout(later.current); clearTimeout(settle.current);
    if (!shell) return send({ type: "close" });
    leaving.current = true; // 外壳还在淡出的这一瞬间，按键和点击都不算：刚取消的不能又执行
    void askWheel("close").catch(() => { leaving.current = false; });
  }, [shell]);

  const execute = useCallback(async run => {
    if (working.current) return null;
    const mine = turnOf.current;
    working.current = true; clearTimeout(later.current); setBusy(run.type);
    const result = await runner(run);
    working.current = false; setBusy("");
    result.refresh?.forEach(load);
    if (mine !== turnOf.current) return result;
    if (result.gone) { if (!shell) send({ type: "close" }); return result; }
    send({ type: "notice", notice: { tone: result.bad ? "bad" : "ok", text: result.bad || result.ok } });
    if (result.close && !now.current.view.compose) later.current = setTimeout(leave, result.close); // 等结果的时候已经开始写便签了，就别收
    return result;
  }, [runner, load, leave, shell]);

  const runTool = useCallback(index => execute({ type: "page", page: index < 0 ? "home" : now.current.tools[index].id }), [execute]);
  const runItem = useCallback(index => {
    const { items, view } = now.current, one = items[index];
    if (!one?.run) return;
    if (one.run.type === "compose") { clearTimeout(later.current); setDraftError(""); return send({ type: "compose", on: true }); }
    if (one.run.type === "reload") return load(one.run.source);
    if (one.confirm && view.armed !== one.id) return send({ type: "arm", id: one.id });
    void execute(one.run);
  }, [execute, load]);
  const saveNote = useCallback(async () => {
    const text = draftStore.read();
    if (!text.trim() || working.current) return;
    const mine = turnOf.current;
    setDraftError("");
    working.current = true; setBusy("note");
    const result = await runner({ type: "note", text });
    working.current = false; setBusy("");
    if (result.bad) return mine === turnOf.current ? setDraftError(result.bad) : undefined;
    const now = draftStore.read(), rest = now.startsWith(text) ? now.slice(text.length) : now, more = !!rest.trim(); // 正在存的时候又接着打的字，留着
    draftStore.write(more ? rest : ""); setDraft(more ? rest : "");
    result.refresh?.forEach(load);
    if (mine !== turnOf.current) return undefined;
    if (more) return send({ type: "notice", notice: { tone: "ok", text: "刚才那段已存，剩下的再存会另记一条" } });
    send({ type: "compose", on: false });
    send({ type: "notice", notice: { tone: "ok", text: result.ok } });
    later.current = setTimeout(leave, result.close);
  }, [runner, load, leave]);

  // 外壳：打开时给位置和原应用，画好了回一声再显示，免得闪一下上次的样子
  useEffect(() => {
    const html = document.documentElement;
    html.classList.add("tw-root");
    html.classList.toggle("tw-plain", !shell);
    const open = detail => {
      clearTimeout(later.current); clearTimeout(settle.current); turnOf.current++; leaving.current = false;
      const at = placeWheel({ x: detail.x, y: detail.y }, detail.area);
      setFrame({ ...detail, ...at });
      trail.current = []; hold.current = { x: detail.x - at.x, y: detail.y - at.y }; turned.current = { sum: 0, at: 0, since: performance.now() };
      setDraft(draftStore.read()); setDraftError("");
      send({ type: "open" });
      renew();
      root.current?.focus();
      if (!shell) return;
      requestAnimationFrame(() => requestAnimationFrame(() => void askWheel("shown", { seq: detail.seq }).catch(() => {})));
      outdated().then(yes => { old.current = yes; }, () => {});
    };
    const close = () => { turnOf.current++; send({ type: "close" }); if (old.current) { old.current = false; void askWheel("reload").catch(() => {}); } };
    const onNative = event => { if (event.detail?.type === "open") open(event.detail); else if (event.detail?.type === "close") close(); };
    window.addEventListener("dw-wheel", onNative);
    if (shell) {
      const nav = Number(new URLSearchParams(window.location.search).get("nav"));
      void askWheel("ready", { nav: Number.isInteger(nav) && nav > 0 ? nav : null }).catch(() => {});
    } else {
      const { innerWidth: right, innerHeight: bottom } = window;
      open({ seq: 1, x: right / 2, y: bottom / 2, area: { left: 0, top: 0, right, bottom }, app: "", accessibility: false });
    }
    return () => window.removeEventListener("dw-wheel", onNative);
  }, [shell, renew]);
  useEffect(() => () => { clearTimeout(later.current); clearTimeout(settle.current); }, []);
  useEffect(() => { if (tool && view.open) ensure(SOURCES[tool.id] || []); }, [tool, view.open, ensure]);
  useEffect(() => { if (view.open && !view.compose) root.current?.focus(); }, [view.open, view.compose]);

  const place = event => ({ x: event.clientX - now.current.frame.x, y: event.clientY - now.current.frame.y });
  const pickAt = useCallback((x, y) => { // 按现在的位置决定指到了谁
    const { fan, tools, items, view } = now.current, hit = zoneAt(x, y, { count: tools.length, fan });
    if (hit.zone === "tool") send({ type: "tool", index: hit.index });
    else if (hit.zone === "center") send({ type: "center" });
    else if (hit.zone === "item" && items[hit.index]) send({ type: "item", index: hit.index });
    return { hit, view };
  }, []);
  const onPointerMove = event => {
    if (!view.open || view.compose) return;
    const at = place(event), time = performance.now(); // 不用事件自带的时间：鼠标工具补发的事件，在 WebKit 里时间是 0
    if (hold.current && Math.hypot(at.x - hold.current.x, at.y - hold.current.y) < 6) return; // 刚打开、刚用过滚轮或键盘：手抖不算
    hold.current = null;
    const recent = trail.current.filter(one => time - one.time < 80);
    trail.current = [...(recent.length ? recent : trail.current.slice(-1)), { ...at, time }]; // 停了一会儿再动，方向从停住的地方算
    clearTimeout(settle.current);
    const { fan, tools, view: was } = now.current, hit = zoneAt(at.x, at.y, { count: tools.length, fan });
    if (hit.zone === "tool" && was.tool >= 0 && hit.index !== was.tool && aimsAtFan(trail.current[0], at, fan)) {
      settle.current = setTimeout(() => pickAt(at.x, at.y), 120); // 停在路上了，就算指到这一个
      return;
    }
    pickAt(at.x, at.y);
  };
  const turn = useCallback(step => {
    const { pages, view } = now.current, next = Math.min(pages - 1, Math.max(0, view.page + step));
    if (next !== view.page) send({ type: "page", page: next, item: view.by === "key" ? 0 : -1, by: view.by });
    return next !== view.page;
  }, []);
  useEffect(() => { // React 的滚轮监听是被动的，拦不住页面跟着滚
    const node = root.current;
    const onWheel = event => {
      if (event.target.closest?.(".tw-card")) return;
      event.preventDefault();
      const { frame, view, fan, tools } = now.current;
      if (!frame || !view.open || view.compose) return;
      const mark = turned.current, move = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX, time = performance.now();
      if (time - mark.since < 250) return; // 按滚轮键呼出时手指常带出一格滚动，不算
      if (time - mark.at > 250) mark.sum = 0;
      mark.sum += move * (event.deltaMode === 1 ? 16 : 1);
      if (Math.abs(mark.sum) < 24 || time - (mark.stepped || 0) < 70) { mark.at = time; return; }
      const step = Math.sign(mark.sum), at = { x: event.clientX - frame.x, y: event.clientY - frame.y };
      Object.assign(mark, { sum: 0, at: time, stepped: time });
      hold.current = at;
      if (zoneAt(at.x, at.y, { count: tools.length, fan }).zone === "item") turn(step);
      else send({ type: "tool", index: view.tool < 0 ? (step > 0 ? 0 : tools.length - 1) : wrap(view.tool + step, tools.length), by: "scroll" });
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [turn]);

  const onClick = event => {
    if (event.detail === 0 || !view.open || leaving.current || event.target.closest(".tw-card")) return;
    const at = place(event), { fan, tools, view: is } = now.current, hit = zoneAt(at.x, at.y, { count: tools.length, fan });
    if (hit.zone === "outside") return leave();
    if (is.compose) return send({ type: "compose", on: false });
    if (hit.zone === "center") return is.item >= 0 ? runItem(is.item) : void runTool(is.tool);
    if (hit.zone === "tool") { send({ type: "tool", index: hit.index }); return void runTool(hit.index); }
    if (items[hit.index]) { send({ type: "item", index: hit.index }); runItem(hit.index); }
  };
  const keys = useRef(null);
  keys.current = event => {
    if (!view.open || leaving.current) return;
    const step = wheelKey(event, now.current.view, { tools: tools.length, items: items.length });
    if (!step) return;
    event.preventDefault();
    hold.current = trail.current.at(-1) || hold.current;
    if (step.type === "leave") return leave();
    if (step.type === "turn") return void turn(step.by);
    if (step.type === "run") return view.item >= 0 && item ? runItem(view.item) : void runTool(view.tool);
    if (view.armed) clearTimeout(settle.current);
    send(step);
  };
  // 挂在 window 上：点过的条目换掉之后焦点会落空，Esc 和方向键也得一直管用
  useEffect(() => { const on = event => keys.current(event); window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on); }, []);
  const onMouseDown = event => { if (!event.target.closest(".tw-card, .tw-again")) event.preventDefault(); }; // 点条目不抢焦点

  return <main ref={root} className="tw" tabIndex={-1} onPointerMove={onPointerMove} onMouseDown={onMouseDown} onClick={onClick} onContextMenu={event => event.preventDefault()}>
    {frame && view.open && <WheelView key={frame.seq} frame={frame} view={{ ...view, page }} tools={tools} ctx={ctx} items={items} pages={pages} fan={fan} spin={angle.current} busy={busy}
      idle={shell ? "点这里打开数码世界" : "指到工具，展开下一步"} onTool={runTool} onItem={runItem}
      card={item && (item.peek || item.preview) ? <Card item={item} armed={view.armed === item.id} pastes={shell && ctx.canPaste} {...extra} /> : null}
      compose={view.compose ? <Compose draft={draft} setDraft={text => { setDraft(text); draftStore.write(text); }} busy={!!busy} error={draftError} onSave={saveNote} /> : null} />}
    {!shell && frame && !view.open && <button type="button" className="tw-button tw-again" onClick={event => { event.stopPropagation(); renew(); send({ type: "open" }); }}>再打开工具轮盘</button>}
  </main>;
}
