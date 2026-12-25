import React, { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  AppWindow, ArrowLeftRight, Bookmark, Check, ClipboardPlus, Download, File, FolderCheck, FolderInput, FolderMinus, FolderOpen, FolderPlus, FolderSearch, FolderX, HardDrive, Image as ImageIcon, KeyRound, Languages, LayoutGrid, Link2, Lock,
  MessageSquareText, Paintbrush, Pin, Power, PowerOff, RefreshCw, ScanSearch, Send, Sparkles, Square, SquareCheck, SquareDashed, StickyNote, Text, TriangleAlert, Undo2, Workflow, X,
} from "lucide-react";
import { ICONS } from "./Home.jsx";
import { ago } from "./HomeOverviewContent.jsx";
import { request, writeState } from "./api.js";
import { askClipboard } from "./clipboard-native.js";
import { createTransfer } from "./clipboard-transfer.js";
import { collectDesign } from "./inspiration-save.js";
import { askNative, askOverlay, askWheel, inShell } from "./wheel-native.js";
import { GET_ONLY, createRunner, hasPlugin, hostOf } from "./wheel-actions.js";
import { glassParts } from "./wheel-glass.js";
import { SortCard, useSorting } from "./WheelOrganizer.jsx";
import { Dial, Fan, ToolMark } from "./WheelDial.jsx";
import {
  CLOSED, SIZE, SOURCES, SPAN, turnAt, aimsAtCard, aimsAtFan, badgeOf, barOf, cardSide, delta, dragTo, fanOf, itemAt, itemsOf, placeCard, placeWheel, point, polar, reduce, ringAt, ringOf, ringText, sharpSize, shotOf, stepsOf, toolState, wheelKey, wheelTools, wrap, zoneAt,
} from "./tool-wheel.js";
import "./tool-wheel.css";

// 工具轮盘（#232）：在任何应用里按鼠标滚轮键或 ⌥Tab 呼出，第一圈是全部工具，指到哪个就在外面展开它的下一步。
// 外壳把这一页铺在鼠标所在的屏幕上（透明），位置、原应用名经 dw-wheel 事件给过来；在浏览器里打开 #/wheel 只能看样子和用网页能做的部分。

const ICON = {
  keep: ClipboardPlus, note: StickyNote, bookmark: Bookmark, get: Sparkles, pin: Pin, prompt: MessageSquareText, disk: HardDrive, sweep: Paintbrush, collect: ScanSearch,
  text: Text, link: Link2, image: ImageIcon, file: File, key: KeyRound, folder: FolderOpen, download: Download, undo: Undo2, window: AppWindow, region: SquareDashed,
  close: X, on: Power, off: PowerOff, swap: ArrowLeftRight, translate: Languages, lock: Lock, retry: RefreshCw, wait: RefreshCw, ai: Workflow,
  send: Send, go: FolderInput, ticked: SquareCheck, blank: Square, "folder-on": FolderCheck, "folder-some": FolderMinus, "folder-off": FolderX, "folder-new": FolderPlus, nowhere: FolderSearch, // 文件整理（#256）
};
// 详情卡：指到哪一条就说哪一条。圆心是空的，所以点下去会怎样、办成没办成都写在这里。
// peek 是眼前那个网页（外壳认出来的）：先让人看清收的是哪一页，再点。
export function Card({ item, busy, armed, pastes, peek, full, sharp }) {
  const given = item.peek ? { title: item.label, meta: hostOf(peek?.url), text: !peek ? "正在认这个网页…" : peek.reason || (item.run.mode === "get" && !hasPlugin(peek.url) ? GET_ONLY : peek.title || peek.url) } : item.preview;
  const text = given ? (given.clip && full ? full : given.text || "") : item.hint || "", long = text.length > 1200;
  const foot = armed ? item.confirm : (given ? item.hint : item.detail) || "", Mark = { retry: RefreshCw, key: KeyRound }[item.icon] || (item.run ? Check : null); // 对勾只给点了就能办的；重试、去授权用它们自己的图标
  return <>
    <h2 className="tw-card-title">{given?.title || item.label}</h2>
    <p className="tw-card-meta">{given && [given.meta, given.at && ago(given.at), item.run?.type !== "undo" && text.length > 60 && `${text.length} 字`].filter(Boolean).join(" · ")}</p>
    {given?.image && <Shot src={given.image} sharp={sharp} clear={!!given.shot} />}
    {text && <p className="tw-card-text">{long ? text.slice(0, 1200) + "…" : text}</p>}
    {pastes && item.run?.type === "paste" && <p className="tw-card-meta">贴过去以后，剪贴板里也换成这一段。</p>}
    {armed && !busy && <p className="tw-card-warn" role="alert">再点一次就执行，点别处取消。</p>}
    {busy ? <Working /> : foot && <p className="tw-card-foot">{Mark && <Mark size={15} strokeWidth={2.4} aria-hidden="true" />}<span>{foot}</span></p>}
  </>;
}
// 图片预览（#247）：先摆小图占好位置，清楚的来了原地换上。clear 为 false 是旧版外壳给不了清楚的，照原来的样子摆。
const ratioNow = () => (typeof window === "undefined" ? 1 : window.devicePixelRatio || 1);
function Shot({ src, sharp, clear }) {
  const size = clear ? shotOf(src) : null;
  if (!size) return <img className="tw-card-image" src={src} alt="" />;
  if (size.small) return <img className="tw-card-image is-small" src={src} alt="" />;
  const { w, h } = sharp ? sharpSize(size, sharp, ratioNow()) : size;
  return <img className={`tw-card-image is-shot${sharp ? " is-sharp" : ""}`} style={{ width: w, aspectRatio: `${w} / ${h}` }} src={sharp || src} alt="" />;
}
export const Working = () => <p className="tw-card-foot" role="status"><RefreshCw className="tw-wait" size={15} strokeWidth={2.4} aria-hidden="true" /><span>正在处理…</span></p>;
const Said = ({ tone, text }) => <p className={`tw-said is-${tone}`} role="status">{tone === "ok" ? <Check size={18} aria-hidden="true" /> : <TriangleAlert size={18} aria-hidden="true" />}<span>{text}</span></p>;

// 换工具时第二圈从旧位置那一侧顺着环滑过来：返回起始角度，第一次展开返回 null。
function useSwing(index, axis) {
  const was = useRef({ index: -1, axis: 0, from: null }), now = was.current;
  if (now.index !== index) Object.assign(now, { from: now.index < 0 || index < 0 ? null : Math.max(-9, Math.min(9, delta(now.axis, axis))), index, axis });
  return now.from;
}
// 桌面外壳在网页下面垫玻璃：形状、位置一变就告诉它。旧版外壳不认识这件事，frame.glass 是空的，就不发。
// 返回 true：外壳说形状不对，没铺成。请它把已经铺的撤掉，网页改画近实色底，这一次打开不再发。
function useGlass({ frame, fan, tool, swing, card }) {
  const last = useRef(""), [flat, setFlat] = useState(false);
  useLayoutEffect(() => {
    if (!frame.glass || flat) return undefined;
    const send = () => {
      const parts = glassParts({ frame, fan, tool, swing, card: card.current?.getBoundingClientRect() }), mark = JSON.stringify(parts.map(({ id, key, box, corner }) => [id, key, box, corner, id === "fan" && fan.count]));
      if (mark === last.current) return;
      last.current = mark;
      askWheel("glass", { seq: frame.seq, parts }).catch(() => { setFlat(true); void askWheel("glass", { seq: frame.seq, parts: [] }).catch(() => {}); });
    };
    send();
    if (!card.current) return undefined;
    const watch = new ResizeObserver(send); // 全文读进来了，卡片会变高
    watch.observe(card.current, { box: "border-box" });
    return () => watch.disconnect();
  });
  return flat;
}

const LIST = 420; // 列着文件的详情卡多宽，和看图片的一样
// 表盘、第二圈和详情卡。只管画，状态和动作都从外面来。
export function WheelView({ frame, view, tools, ctx, ring, fan, card, onTool, onItem }) {
  const { items } = ring, turning = ringText(ring);
  const count = tools.length, tool = tools[view.tool], item = items[view.item], side = placeCard(frame, frame.area, view.notice ? undefined : item?.list ? LIST : item?.preview?.shot ? shotOf(item.preview.image)?.card : undefined, cardSide(tool?.id, (view.tool * 360) / count)), shown = (view.notice && <Said {...view.notice} />) || card;
  const turned = useSwing(view.tool, (view.tool * 360) / count), swing = frame.still ? null : turned, box = useRef(null), ids = useMemo(() => tools.map(one => one.id), [tools]); // still：旧系统的模糊层不跟着滑，两边都只淡入
  const flat = useGlass({ frame, fan, tool: view.tool, swing, card: box });
  const active = view.item >= 0 && item ? `tw-item-${view.item}` : tool ? `tw-tool-${tool.id}` : undefined;
  return <div className={`tw-wheel${view.by === "key" ? " is-key" : ""}${tool ? " is-picked" : ""}${frame.glass ? " is-glass" : ""}${frame.still ? " is-still" : ""}${flat ? " is-flat" : ""}`} style={{ left: frame.x, top: frame.y }} role="menu" aria-label="工具轮盘" aria-activedescendant={active} data-side={side.side}>
    <Dial ids={ids} picked={view.tool} still={!!turning} text={turning || (tool ? toolState(tool.id, ctx) || tool.name : "DIGITAL WORLD")} />
    {fan && <Fan key={`fan-${tool.id}`} id={tool.id} fan={fan} picked={item ? view.item : -1} armed={!!item && view.armed === item.id} swing={swing} bar={ring.last ? barOf(ring, fan) : null} />}
    {tools.map((one, i) => {
      const at = point(SIZE.icon, (i * 360) / count), badge = badgeOf(one.id, ctx), notes = [badge === "!" ? "磁盘空间紧张" : "", toolState(one.id, ctx)].filter(Boolean); // 表圈上的读数是画出来的，读屏从这里读
      return <button key={one.id} type="button" role="menuitem" tabIndex={-1} id={`tw-tool-${one.id}`} aria-haspopup="true" aria-expanded={i === view.tool && !!fan} aria-label={[one.name, ...notes].join("，")}
        className={`tw-tool tw-c-${one.id}${i === view.tool ? " is-on" : ""}`} style={{ left: at.x, top: at.y }}
        onClick={event => { if (event.detail === 0) { event.stopPropagation(); onTool?.(i); } }}>
        <ToolMark id={one.id} fallback={ICONS[one.id] || LayoutGrid} />
        <span className="tw-name">{one.label}</span>
        {badge && <b className="tw-badge">{badge}</b>}
      </button>;
    })}
    {fan && <div className={`tw-items tw-c-${tool.id}${ring.last ? " is-ring" : ""}`} key={tool.id} role="group" aria-label={`${tool.name}：${turning || "下一步"}`}>
      {items.map((one, i) => {
        const at = (ring.last ? ringAt : itemAt)(fan.angles[i]), Icon = ICON[one.icon] || LayoutGrid;
        return <button key={one.id} type="button" role="menuitem" tabIndex={-1} id={`tw-item-${i}`} aria-disabled={!one.run || undefined} data-item={one.id}
          className={`tw-item${i === view.item ? " is-on" : ""}${one.run ? "" : " is-dim"}${one.dim ? " is-none" : ""}${view.armed === one.id ? " is-armed" : ""}`} style={{ left: at.x, top: at.y }}
          onClick={event => { if (event.detail === 0) { event.stopPropagation(); onItem?.(i); } }}>
          {one.thumb ? <img className="tw-thumb-image" src={one.thumb} alt="" /> : <Icon size={20} strokeWidth={1.8} aria-hidden="true" className={one.icon === "wait" ? "tw-wait" : ""} />}
          <span className="tw-item-name">{view.armed === one.id ? one.confirm : one.label}</span>
        </button>;
      })}
    </div>}
    {shown && <aside ref={box} className={`tw-card is-${side.side}${tool ? ` tw-c-${tool.id}` : ""}`} style={{ left: side.x, width: side.width }} aria-label="详情">{shown}</aside>}
  </div>;
}

// 轮盘这一页常驻，发布了新版网页也不会自己换。比对首页引用的脚本，换了就等收起后请外壳重新加载。
const outdated = async () => {
  const mine = document.querySelector('script[type="module"][src]')?.getAttribute("src"), reply = await fetch("/", { cache: "no-store" });
  return !!mine && reply.ok && !(await reply.text()).includes(mine);
};
const READ = {
  workspace: async () => (await request("/workspace")) || { notes: [], assets: [], assetActivity: [] }, collection: () => request("/collection/notes"), disk: () => request("/disk-slim"), organizer: () => request("/organizer"), ai: () => request("/ai-access"),
  clips: (limit = 20) => askClipboard("list", { query: "", limit }), overlay: () => askOverlay("status"), native: () => askNative("status"),
};
const NATIVE = ["clips", "overlay", "native"], FIRST = ["workspace", "disk", "organizer", ...NATIVE]; // 一打开就读的；收藏和执行方指到才读

// 读数：先用上次的，读到新的再换；同一份重复读只认最后一次。
function useReadings(shell) {
  const [state, setState] = useState({ data: {}, errors: {} });
  const order = useRef({}), fresh = useRef(new Set());
  const load = useCallback((source, ...how) => {
    if (NATIVE.includes(source) && !shell) return;
    const mine = order.current[source] = (order.current[source] || 0) + 1;
    const settle = patch => { if (order.current[source] === mine) setState(prev => ({ data: { ...prev.data, ...patch.data }, errors: { ...prev.errors, [source]: patch.error || "" } })); };
    fresh.current.add(source);
    READ[source](...how).then(value => settle({ data: { [source]: value } }), error => { fresh.current.delete(source); settle({ error: error?.message || "读取失败" }); });
  }, [shell]);
  const ensure = useCallback(sources => sources.forEach(source => { if (!fresh.current.has(source)) load(source); }), [load]);
  const renew = useCallback(() => { fresh.current = new Set(); FIRST.forEach(source => load(source)); }, [load]);
  return { ...state, load, ensure, renew };
}

// 详情卡要另外取的：眼前是哪个网页、一条剪贴板历史的全文或看得清的图。换了条目就不要旧的。
function useCardExtras(item) {
  const [extra, setExtra] = useState({ id: "", peek: null, full: "", sharp: "" });
  const id = item?.id || "", clip = item?.preview?.clip, peeks = !!item?.peek;
  const size = item?.preview?.shot ? shotOf(item.preview.image) : null, shot = size && !size.small ? item.preview.shot : null, long = size ? Math.max(size.w, size.h) : 0; // 小图本来就是原图，不用再要
  useEffect(() => {
    let live = true;
    setExtra({ id, peek: null, full: "", sharp: "" });
    const put = patch => { if (live) setExtra(prev => ({ ...prev, ...patch })); };
    const wait = setTimeout(() => { // 只是划过的不去取
      if (peeks) askWheel("page").then(peek => put({ peek }), error => put({ peek: { reason: error?.message || "没认出这个网页" } }));
      if (clip) askClipboard("text", { id: clip }).then(reply => put({ full: reply?.text || "" }), () => {});
      if (shot) askClipboard("image", { id: shot, most: Math.round(long * ratioNow()) }).then(reply => put({ sharp: reply?.image || "" }), () => {}); // 取不到就还是小图
    }, 90);
    return () => { live = false; clearTimeout(wait); };
  }, [id, clip, shot, long, peeks]);
  return extra.id === id ? extra : { peek: null, full: "", sharp: "" };
}

// 旧版轮盘里写了一半、还没存的便签（#232）：那个输入框没有了，存成一条便签再清掉，不悄悄丢。
async function keepOldDraft(transfer) {
  const key = "dw-wheel-draft";
  try {
    const text = localStorage.getItem(key);
    if (text?.trim()) await transfer("note", text);
    if (text != null && localStorage.getItem(key) === text) localStorage.removeItem(key);
  } catch { /* 没存成就留着，下次加载再试 */ }
}

export function ToolWheel() {
  const shell = inShell(), tools = useMemo(() => wheelTools(), []);
  const [view, send] = useReducer(reduce, CLOSED);
  const [frame, setFrame] = useState(null), [busy, setBusy] = useState("");
  const { data, errors, load, ensure, renew } = useReadings(shell);
  const root = useRef(null), trail = useRef([]), hold = useRef(null), settle = useRef(0), later = useRef(0), turned = useRef({ sum: 0, at: 0 }), working = useRef(false), old = useRef(false), leaving = useRef(false), jobs = useRef(0), turnOf = useRef(0), drag = useRef(null); // jobs：收起后还在办的有几件；turnOf：每次打开、收起都加一，没办完的事据此认出不是这一次了

  const armedAt = useRef(0); // 什么时候变成「再点一次」的
  const said = useRef(null); // 整理走完一步要在盘上说的话，等第二圈换好了再说
  const [sort, sorting] = useSorting(note => {
    load("organizer");
    if (now.current.view.open && !leaving.current) said.current = note.open ? { tone: note.bad ? "bad" : "ok", text: note.text } : null; // 还开着：清单、方案直接换上来，只有办完和没办成才说
    else void askWheel("say", { text: note.text, bad: true }).catch(() => {}); // bad 只是让外壳多留几秒，字和颜色一样
  });
  const ctx = { data, errors, shell, sort, app: frame?.app || "", canPaste: !!frame?.accessibility, acts: !!frame?.acts }; // acts：外壳认得 #240 的几个动作
  const tool = tools[view.tool], ring = ringOf(tool?.id, tool ? itemsOf(tool.id, ctx) : [], view.from, data.clips?.status?.total), { items } = ring, axis = (view.tool * 360) / tools.length;
  const fan = tool ? fanOf(items.length, axis) : null, item = items[view.item], extra = useCardExtras(item);

  const transfer = useMemo(() => createTransfer({ request, writeState }), []);
  const runner = useMemo(() => createRunner({ shell, wheel: askWheel, clipboard: askClipboard, overlay: askOverlay, native: askNative, request, transfer, collectDesign }), [shell, transfer]);
  useEffect(() => { void keepOldDraft(transfer); }, [transfer]);
  const now = useRef({}); // 事件里要用的都是最新的
  now.current = { view, fan, items, tools, frame, ring, sort };

  const leave = useCallback(() => {
    clearTimeout(later.current); clearTimeout(settle.current);
    if (!shell) return send({ type: "close" });
    leaving.current = true; // 外壳还在淡出的这一瞬间，按键和点击都不算：刚取消的不能又执行
    void askWheel("close").catch(() => { leaving.current = false; });
  }, [shell]);

  // 轮盘已经收起的，在鼠标旁边说一声；又打开了就写在详情卡上
  const tell = useCallback(async (text, bad) => {
    if (now.current.view.open) return send({ type: "notice", notice: { tone: bad ? "bad" : "ok", text } });
    await askWheel("say", { text, bad: !!bad }).catch(() => {});
  }, []);
  // 发布了新版网页，趁收着的时候换上。有事在办、有清单或方案等人点头就先不换：换了网页，那份东西就没了
  const freshen = useCallback(() => {
    if (!old.current || now.current.view.open || jobs.current || sorting.state.stage !== "idle") return;
    old.current = false; void askWheel("reload").catch(() => {});
  }, [sorting]);
  // 要等一会儿的：先收起，不挡着人，办完再说结果
  const away = useCallback(async ({ aside, work }) => {
    jobs.current++;
    try {
      await askWheel("say", { text: aside, leave: true });
      await tell(await work());
    } catch (error) { await tell(error?.message || "没成功，请重试。", true); }
    finally { jobs.current--; freshen(); }
  }, [tell, freshen]);

  const execute = useCallback(async run => {
    if (working.current) return null;
    const mine = turnOf.current;
    working.current = true; clearTimeout(later.current); setBusy(run.type);
    const result = await runner(run);
    working.current = false; setBusy("");
    result.refresh?.forEach(source => load(source));
    if (mine !== turnOf.current) return result;
    if (result.work) { void away(result); return result; }
    if (result.gone) { if (!shell) send({ type: "close" }); return result; }
    send({ type: "notice", notice: { tone: result.bad ? "bad" : "ok", text: result.bad || result.ok } });
    if (result.close) later.current = setTimeout(leave, result.close);
    return result;
  }, [runner, load, leave, away, shell]);

  const runTool = useCallback(index => { // 整理到一半点进页面的，清单和方案跟着过去
    const page = index < 0 ? "home" : now.current.tools[index].id;
    return execute({ type: "page", page, detail: page === "organizer" ? sorting.handOver() : undefined });
  }, [execute, sorting]);
  const runItem = useCallback(index => {
    const { items, view } = now.current, one = items[index];
    if (!one?.run) return;
    if (one.run.type === "reload") return load(one.run.source);
    if (one.confirm && view.armed !== one.id) { armedAt.current = performance.now(); return send({ type: "arm", id: one.id }); }
    if (one.run.type === "sort" && one.confirm && performance.now() - armedAt.current < 400) return; // 手快双击的第二下不算看过了
    if (one.run.type === "sort") return void sorting.act(one.run); // 文件整理一步步在盘上走，不占着别的格子
    void execute(one.run);
  }, [execute, load, sorting]);
  // 整理走了一步，第二圈换了一批：鼠标正指着哪条就亮哪条，没指着就亮第一条，再说这一步的结果
  useEffect(() => {
    const { view, fan, tools, items } = now.current, note = said.current, here = tools[view.tool]?.id === "organizer";
    said.current = null;
    if (!sort.step) return;
    if (!view.open) return freshen(); // 收着的时候办完了：结果已经说过，轮到换网页
    if (here && view.item >= 0) {
      const last = view.by ? null : trail.current.at(-1), hit = last ? zoneAt(last.x, last.y, { count: tools.length, fan }) : null;
      send({ type: "turn", from: 0, by: view.by });
      send({ type: "item", index: hit?.zone === "item" && items[hit.index] ? hit.index : 0, by: view.by });
    }
    if (here || note) send({ type: "notice", notice: note });
  }, [sort.step, freshen]);
  useEffect(() => { sorting.catchUp(data.organizer?.runs); }, [data.organizer, sorting]);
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
      send({ type: "open" });
      renew(); sorting.wake();
      root.current?.focus();
      if (!shell) return;
      requestAnimationFrame(() => requestAnimationFrame(() => void askWheel("shown", { seq: detail.seq }).catch(() => {})));
      outdated().then(yes => { old.current = yes; freshen(); }, () => {}); // 网页旧了不等于清单过期：服务那边没有了会回 410，到时再从头来
    };
    const close = () => { turnOf.current++; now.current.view = CLOSED; send({ type: "close" }); freshen(); };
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
  }, [shell, renew, sorting, freshen]);
  useEffect(() => () => { clearTimeout(later.current); clearTimeout(settle.current); }, []);
  useEffect(() => { if (tool && view.open) ensure(SOURCES[tool.id] || []); }, [tool, view.open, ensure]);
  useEffect(() => { if (view.open) root.current?.focus(); }, [view.open]);
  // 剪贴板历史翻到哪读到哪：离读进来的末尾不到两屏就多读一些（20、60、180、全部），缩略图多，不在呼出时一次读完
  const loaded = ring.last ? ring.last + SPAN : 0, near = loaded && loaded < ring.total && ring.last - ring.from < 10 ? loaded * 3 : 0;
  useEffect(() => { if (near) load("clips", near); }, [near, load]);

  const place = event => ({ x: event.clientX - now.current.frame.x, y: event.clientY - now.current.frame.y });
  const pickAt = useCallback((x, y) => { // 按现在的位置决定指到了谁
    const { fan, tools, items, view } = now.current, hit = zoneAt(x, y, { count: tools.length, fan });
    if (hit.zone === "tool") send({ type: "tool", index: hit.index });
    else if (hit.zone === "center") send({ type: "center" });
    else if (hit.zone === "item" && items[hit.index]) send({ type: "item", index: hit.index });
    return { hit, view };
  }, []);
  const onPointerMove = event => {
    if (!view.open) return;
    const at = place(event), time = performance.now(); // 不用事件自带的时间：鼠标工具补发的事件，在 WebKit 里时间是 0
    if (drag.current && event.buttons & 1) { // 按着外圈拖：条目跟着指针走，松手不算点
      const { fan, ring } = now.current, a = polar(at.x, at.y).a, inside = zoneAt(at.x, at.y, { count: now.current.tools.length, fan }).zone === "item";
      if (drag.current.moved || !inside || Math.abs(delta(a, drag.current.angle)) >= 5) { // 滚动条贴着边，手容易偏出去：按着滑出外圈也算拖起来了
        drag.current.moved = true;
        if (fan && ring.last) send({ type: "turn", from: Math.min(ring.last, Math.max(0, dragTo(drag.current, a, fan))) });
        if (inside) pickAt(at.x, at.y);
        return;
      }
      hold.current = null; // 没拖够 5 度松手算点，高亮照常跟着指针：点到的就是亮着的那条
    }
    if (hold.current && Math.hypot(at.x - hold.current.x, at.y - hold.current.y) < 6) return; // 刚打开、刚用过滚轮或键盘：手抖不算
    hold.current = null;
    const recent = trail.current.filter(one => time - one.time < 80);
    trail.current = [...(recent.length ? recent : trail.current.slice(-1)), { ...at, time }]; // 停了一会儿再动，方向从停住的地方算
    clearTimeout(settle.current);
    const { fan, tools, items, frame, view: was } = now.current, hit = zoneAt(at.x, at.y, { count: tools.length, fan });
    const card = items[was.item]?.list && root.current.querySelector(".tw-card")?.getBoundingClientRect(); // 卡片上有东西要点的：过去的路上不换到别的格子。刚从工具划到这一格就拐过去也算，所以只看最后一小段的方向
    if (card) {
      if (event.target.closest(".tw-card")) return;
      const box = { left: card.left - frame.x, right: card.right - frame.x, top: card.top - frame.y, bottom: card.bottom - frame.y };
      if (hit.zone !== "outside" && !(hit.zone === "item" && hit.index === was.item) && aimsAtCard(turnAt(trail.current), at, box)) { settle.current = setTimeout(() => pickAt(at.x, at.y), 240); return; }
    }
    if (hit.zone === "tool" && was.tool >= 0 && hit.index !== was.tool && aimsAtFan(trail.current[0], at, fan)) {
      settle.current = setTimeout(() => pickAt(at.x, at.y), 120); // 停在路上了，就算指到这一个
      return;
    }
    pickAt(at.x, at.y);
  };
  useEffect(() => { // React 的滚轮监听是被动的，拦不住页面跟着滚
    const node = root.current;
    const onWheel = event => {
      if (event.target.closest?.(".tw-card")) return;
      event.preventDefault();
      const { frame, view, fan, tools, ring } = now.current;
      if (!frame || !view.open) return;
      const mark = turned.current, move = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX, time = performance.now();
      if (time - mark.since < 250) return; // 按滚轮键呼出时手指常带出一格滚动，不算
      if (time - mark.at > 250) mark.sum = 0;
      mark.sum += move * (event.deltaMode === 1 ? 16 : 1);
      if (Math.abs(mark.sum) < 24 || time - (mark.stepped || 0) < 70) { mark.at = time; return; }
      const sum = mark.sum, step = Math.sign(sum), at = { x: event.clientX - frame.x, y: event.clientY - frame.y };
      Object.assign(mark, { sum: 0, at: time, stepped: time });
      hold.current = at;
      if (zoneAt(at.x, at.y, { count: tools.length, fan }).zone === "item") { // 外圈上翻历史，圆盘上换工具
        if (!ring.last) return;
        hold.current = null; // 翻完接着就点，高亮要一直跟着指针
        send({ type: "turn", from: Math.min(ring.last, Math.max(0, ring.from + stepsOf(sum))) }); pickAt(at.x, at.y);
      } else send({ type: "tool", index: view.tool < 0 ? (step > 0 ? 0 : tools.length - 1) : wrap(view.tool + step, tools.length), by: "scroll" });
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, []);

  const onPointerDown = event => {
    drag.current = null;
    if (!view.open || event.button !== 0 || !ring.last || event.target.closest(".tw-card")) return;
    const at = place(event);
    if (zoneAt(at.x, at.y, { count: tools.length, fan }).zone === "item") drag.current = { angle: polar(at.x, at.y).a, from: ring.from, moved: false };
  };
  const onClick = event => {
    if (event.detail && drag.current?.moved) { drag.current = null; return; }
    if (event.detail === 0 || !view.open || leaving.current || event.target.closest(".tw-card")) return;
    const at = place(event), { fan, tools } = now.current, hit = zoneAt(at.x, at.y, { count: tools.length, fan });
    if (hit.zone === "outside" || hit.zone === "center") return leave(); // 中间是空的，和点圆盘外面一样只收起（#245）
    if (hit.zone === "tool") { send({ type: "tool", index: hit.index }); return void runTool(hit.index); }
    if (items[hit.index]) { send({ type: "item", index: hit.index }); runItem(hit.index); }
  };
  const keys = useRef(null);
  keys.current = event => {
    if (!view.open || leaving.current) return;
    const step = wheelKey(event, now.current.view, { tools: tools.length, items: items.length, ring });
    if (!step) return;
    event.preventDefault();
    if (step.type === "held") return;
    hold.current = trail.current.at(-1) || hold.current;
    if (step.type === "leave") return leave();
    if (step.type === "run") return view.item >= 0 && item ? runItem(view.item) : void runTool(view.tool);
    if (view.armed) clearTimeout(settle.current);
    send(step);
  };
  // 挂在 window 上：点过的条目换掉之后焦点会落空，Esc 和方向键也得一直管用
  useEffect(() => { const on = event => keys.current(event); window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on); }, []);
  const onMouseDown = event => { if (!event.target.closest(".tw-card, .tw-again")) event.preventDefault(); }; // 点条目不抢焦点

  return <main ref={root} className="tw" tabIndex={-1} onPointerMove={onPointerMove} onPointerDown={onPointerDown} onMouseDown={onMouseDown} onClick={onClick} onContextMenu={event => event.preventDefault()}>
    {frame && view.open && <WheelView key={frame.seq} frame={frame} view={{ ...view, ...(busy && { armed: "", notice: null }) }} tools={tools} ctx={ctx} ring={ring} fan={fan} onTool={runTool} onItem={runItem}
      card={item?.list ? <SortCard key={item.id} item={item} sort={sort} executor={data.organizer?.executor} armed={view.armed === item.id} act={sorting.act} onRun={() => runItem(view.item)} /> : item && (item.peek || item.preview || item.hint) ? <Card item={item} busy={!!busy} armed={view.armed === item.id} pastes={shell && ctx.canPaste} {...extra} /> : busy ? <Working /> : null} />}
    {!shell && frame && !view.open && <button type="button" className="tw-button tw-again" onClick={event => { event.stopPropagation(); renew(); send({ type: "open" }); }}>再打开工具轮盘</button>}
  </main>;
}
