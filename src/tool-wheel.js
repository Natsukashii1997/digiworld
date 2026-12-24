// 工具轮盘（#232）：形状、落点判定、键盘走法，以及每个工具在第二圈能做什么。全是纯函数，界面在 ToolWheel.jsx。
// 形制参考 LumaRing（github.com/potatoQi/LumaRing，MIT）的双圈轮盘，只参考做法，没有搬代码。
// 角度一律从正上方算起、顺时针为正，单位是度；坐标以圆心为原点，y 向下。
import { NAV, page } from "./pages.js";
import { usageByAsset } from "./asset-usage.js";
import { firstLine } from "./clipboard-transfer.js";
import { KIND, accessProblem, rowTitle } from "./clipboard-native.js";
import { plainText } from "./rich-note.js";
import { current } from "./store.js";
import { gb } from "./DiskSlim.jsx";
import { SOURCE, inspirationsOf } from "./InspirationPage.jsx";

// ---------- 形状 ----------

// hole 中间掏空的半径；rim 表圈外沿，lug 四角凸耳的外沿；disc 落点算作第一圈的范围；icon 图标中心；
// keyIn、keyOut 十格按键的内外沿；fanIn、fanOuter 第二圈的内外沿，fan 条目中心。样子是 2026-12-24 定稿的 A（#236）。
export const SIZE = { hole: 84, keyIn: 89, icon: 124, keyOut: 159.5, rim: 180, lug: 186, disc: 190, fanIn: 193, fan: 237.5, fanOuter: 282, margin: 12, card: 300, cardGap: 16 };
export const PER_PAGE = 6;

export const norm = a => ((a % 360) + 360) % 360;
export const delta = (a, b) => norm(a - b + 180) - 180; // a 比 b 顺时针多几度，-180..180
export const polar = (x, y) => ({ r: Math.hypot(x, y), a: norm((Math.atan2(x, -y) * 180) / Math.PI) });
export const point = (r, a) => ({ x: r * Math.sin((a * Math.PI) / 180), y: -r * Math.cos((a * Math.PI) / 180) });

// 第二圈：以所指工具的方向为中轴向两边排开；条目少就排松一点。
// 顺序照着读的方向走：在上下两边从左到右，在左右两边从上到下，所以下半圈和左半圈要反着转（turn 为 -1）。
export function fanOf(count, axis) {
  if (!count) return null;
  const step = count <= 4 ? 28 : 25, turn = norm(axis + 45) < 180 ? 1 : -1;
  return { count, axis, step, turn, half: (count / 2) * step, angles: Array.from({ length: count }, (_, i) => axis + turn * (i - (count - 1) / 2) * step) };
}
// 第二圈条目的中心：越靠两侧越往里收一点，长名字离内外沿差不多远。
export const itemAt = a => point(SIZE.fan - 3 * Math.abs(Math.sin((a * Math.PI) / 180)), a);

// 指针落在哪：圆心、第几个工具、第二圈第几条，还是外面。
export function zoneAt(x, y, { count, fan }) {
  const { r, a } = polar(x, y);
  if (r <= SIZE.hole) return { zone: "center" };
  if (r <= SIZE.disc) return { zone: "tool", index: Math.round(a / (360 / count)) % count };
  if (fan && r <= SIZE.fanOuter) {
    const off = delta(a, fan.axis);
    if (Math.abs(off) <= fan.half) return { zone: "item", index: Math.min(fan.count - 1, Math.max(0, Math.round((fan.turn * off) / fan.step + (fan.count - 1) / 2))) };
  }
  return { zone: "outside" };
}

// 从图标斜着划向第二圈靠边的条目，会路过旁边工具的扇区。朝第二圈去的、而且沿这个方向出圆盘时落在第二圈里，就先不切换。
// 97 度这条线：从图标划向最靠边那条，方向偏中轴约 95 度；沿着圈走到旁边那个工具，至少偏 99 度。
export function aimsAtFan(from, to, fan) {
  if (!fan || !from) return false;
  const vx = to.x - from.x, vy = to.y - from.y, out = to.x * vx + to.y * vy, r = Math.hypot(to.x, to.y);
  if (Math.hypot(vx, vy) < 0.5 || out <= 0 || r >= SIZE.disc) return false;
  if (Math.abs(delta(polar(vx, vy).a, fan.axis)) > 97) return false;
  const a = vx * vx + vy * vy, b = 2 * out, c = r * r - SIZE.disc * SIZE.disc;
  const t = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
  return Math.abs(delta(polar(to.x + vx * t, to.y + vy * t).a, fan.axis)) <= fan.half;
}

// 圆心放在鼠标处；靠边时往里收，第二圈往哪边展开都不出屏。area 是能用的范围（去掉菜单栏和程序坞）。
export function placeWheel(at, area) {
  const need = SIZE.fanOuter + SIZE.margin;
  const fit = (v, low, high) => (high < low ? (low + high) / 2 : Math.min(high, Math.max(low, v)));
  return { x: Math.round(fit(at.x, area.left + need, area.right - need)), y: Math.round(fit(at.y, area.top + need, area.bottom - need)) };
}

// 详情卡放右边，右边放不下放左边，两边都放不下就挑宽的一边、贴着屏幕边。返回相对圆心的左边位置。
export function placeCard(center, area) {
  const reach = SIZE.fanOuter + SIZE.cardGap, right = area.right - center.x - reach, left = center.x - area.left - reach;
  if (right >= SIZE.card + SIZE.margin) return { side: "right", x: reach };
  if (left >= SIZE.card + SIZE.margin) return { side: "left", x: -reach - SIZE.card };
  return right >= left ? { side: "right", x: area.right - center.x - SIZE.margin - SIZE.card } : { side: "left", x: area.left - center.x + SIZE.margin };
}

const xy = (r, a) => { const p = point(r, a); return `${p.x.toFixed(2)} ${p.y.toFixed(2)}`; };
// 环上的一格：四个角都是圆角。按键、第二圈、高亮块都用它。
export function blockPath(inner, outer, from, to, round) {
  const deg = 180 / Math.PI, o = Math.asin(round / (outer - round)) * deg, i = Math.asin(round / (inner + round)) * deg;
  const out = (outer - round) * Math.cos(o / deg), into = (inner + round) * Math.cos(i / deg), large = d => (d > 180 ? 1 : 0), corner = to => `A${round} ${round} 0 0 1 ${to}`;
  return `M${xy(outer, from + o)}A${outer} ${outer} 0 ${large(to - from - 2 * o)} 1 ${xy(outer, to - o)}${corner(xy(out, to))}L${xy(into, to)}${corner(xy(inner, to - i))}`
    + `A${inner} ${inner} 0 ${large(to - from - 2 * i)} 0 ${xy(inner, from + i)}${corner(xy(into, from))}L${xy(out, from)}${corner(xy(outer, from + o))}Z`;
}
// 表盘外形：圆环外沿四角各有一块凸耳，照首页那台暴龙机。shrink 是整体往里收多少，描边用。
export function dialPath(shrink = 0) {
  const r = SIZE.rim - shrink, lug = SIZE.lug - shrink, hole = SIZE.hole + shrink;
  const outer = [45, 135, 225, 315].map(a => `A${r} ${r} 0 0 1 ${xy(r, a - 12)}L${xy(lug, a - 9.8)}A${lug} ${lug} 0 0 1 ${xy(lug, a + 9.8)}L${xy(r, a + 12)}`).join("");
  return `M${xy(r, 0)}${outer}A${r} ${r} 0 0 1 ${xy(r, 0)}ZM${xy(hole, 0)}A${hole} ${hole} 0 1 0 ${xy(hole, 180)}A${hole} ${hole} 0 1 0 ${xy(hole, 0)}Z`;
}
export const fanPath = fan => blockPath(SIZE.fanIn, SIZE.fanOuter, fan.axis - fan.half, fan.axis + fan.half, 11);

// 翻页的小点：贴着第二圈内沿排一小段弧，和条目同一个方向。
export const pageDots = (pages, fan) => Array.from({ length: pages }, (_, i) => point(SIZE.fanIn + 8, fan.axis + fan.turn * (i - (pages - 1) / 2) * 2.8));

// 表圈上刻的字占多宽（从正中到一边，单位度）：这一段的刻度要让开。汉字按字号算，西文按六成。
export const textSpan = text => Math.max(18, Math.ceil(([...text].reduce((sum, c) => sum + (c > "\u2e80" ? 11.5 : 6.8), 0) / 2 / 172 * 180) / Math.PI) + 3);

// ---------- 走法 ----------

// by：这个选择是怎么来的。"key" 键盘、"scroll" 滚轮，空的是鼠标指到的；前两种不跟着鼠标的小抖动跑。
export const CLOSED = { open: false, tool: -1, item: -1, page: 0, by: "", compose: false, notice: null, armed: "" };

// 状态只在这里变：换工具就回到第一页，换条目就收回「再点一次确认」。
export function reduce(state, action) {
  switch (action.type) {
    case "open": return { ...CLOSED, open: true };
    case "close": return CLOSED;
    case "tool": {
      const by = action.by || "";
      if (state.compose || (state.tool === action.index && state.item < 0 && state.by === by)) return state;
      if (state.tool === action.index) return { ...state, item: -1, by, armed: "" };
      return { ...state, tool: action.index, item: -1, page: 0, by, notice: null, armed: "" };
    }
    case "item": {
      const by = action.by || "";
      if (state.compose || (state.item === action.index && state.by === by)) return state;
      return state.item === action.index ? { ...state, by } : { ...state, item: action.index, by, notice: null, armed: "" };
    }
    case "center": return state.compose || state.by || (state.tool < 0 && !state.notice) ? state : { ...state, tool: -1, item: -1, page: 0, notice: null, armed: "" };
    case "page": return state.compose || action.page === state.page ? state : { ...state, page: action.page, item: action.item ?? -1, by: action.by || "", armed: "" };
    case "compose": return { ...state, compose: action.on, notice: null, armed: "" };
    case "notice": return { ...state, notice: action.notice, armed: "" };
    case "arm": return { ...state, armed: action.id, notice: null }; // 上次没办成的提示让开，别盖住「再点一次」
    default: return state;
  }
}

export const wrap = (i, n) => ((i % n) + n) % n;
// 键盘：左右、Tab 转；往下进第二圈，往上退回；回车执行；Esc 收起。输入法组字时的按键归输入法。
export function wheelKey(event, state, { tools, items }) {
  if (event.isComposing || event.keyCode === 229) return null;
  if (event.key === "Escape") return state.compose ? { type: "compose", on: false } : { type: "leave" };
  if (state.compose || event.metaKey || event.ctrlKey) return null;
  const next = ["ArrowRight", "Tab"].includes(event.key) && !event.shiftKey, back = event.key === "ArrowLeft" || (event.key === "Tab" && event.shiftKey);
  const inFan = state.item >= 0 && items > 0;
  if (next || back) {
    const step = next ? 1 : -1;
    if (inFan) return { type: "item", index: wrap(state.item + step, items), by: "key" };
    return { type: "tool", index: state.tool < 0 ? (next ? 0 : tools - 1) : wrap(state.tool + step, tools), by: "key" };
  }
  if (event.key === "ArrowDown") return state.tool < 0 ? { type: "tool", index: 0, by: "key" } : items && !inFan ? { type: "item", index: 0, by: "key" } : null;
  if (event.key === "ArrowUp") return inFan ? { type: "tool", index: state.tool, by: "key" } : null;
  if (event.key === "PageDown") return { type: "turn", by: 1 };
  if (event.key === "PageUp") return { type: "turn", by: -1 };
  if (event.key === "Enter") return { type: "run" }; // 空格不算：轮盘刚弹出来时手上可能还在打字
  return null;
}

export function pageOf(items, wanted) {
  const pages = Math.max(1, Math.ceil(items.length / PER_PAGE)), now = Math.min(pages - 1, Math.max(0, wanted));
  return { pages, page: now, items: items.slice(now * PER_PAGE, (now + 1) * PER_PAGE) };
}

// ---------- 工具 ----------

// 圆盘上放得下的短名；没写的用页面全名。工具清单跟着侧栏走：以后侧栏加了新工具，这里自动多一格。
const SHORT = { inspiration: "灵感采集", clipboard: "剪贴板", organizer: "文件整理", overlay: "悬浮窗", selection: "划词助手" };
export const wheelTools = (nav = NAV) => nav.flatMap(group => group.items).map(id => ({ id, name: page(id).title, label: SHORT[id] || page(id).title }));

// 每个工具的读数从哪几份数据来：指到它时只刷新这几份。
export const SOURCES = { notes: ["workspace"], learning: ["collection"], prompts: ["workspace"], diskslim: ["disk"], inspiration: ["workspace"], clipboard: ["clips"], organizer: ["organizer"], overlay: ["overlay"], selection: ["native"], settings: ["ai"] };

// 剪贴板历史在小格子里的名字：文件只写文件名，网址去掉协议头。
export function clipLabel(clip) {
  if (clip.kind === "link") return clip.title.replace(/^https?:\/\/(www\.)?/i, "");
  if (clip.kind !== "file") return rowTitle(clip);
  const files = String(clip.title || "").split(/ (?=\/)/), name = files[0].replace(/\/+$/, "").split("/").pop() || rowTitle(clip);
  return files.length > 1 ? `${name} 等 ${files.length} 个` : name;
}
const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
const latest = key => (a, b) => String(b[key] || "").localeCompare(String(a[key] || ""));

export const recentNotes = state => (state?.notes || []).filter(note => !note.archivedAt).map(note => ({ ...note, plain: plainText(note.text || "").trim() })).filter(note => note.plain).sort(latest("at"));

// 提示词：置顶的在前，再按最近用过、最近改过排。
export function topPrompts(state) {
  const list = (state?.assets || []).filter(asset => asset.type === "Prompt" && !asset.archived && !asset.deletedAt);
  const usage = usageByAsset(list, state?.assetActivity);
  return list.map(asset => ({ asset, version: current(asset), count: usage.get(asset.id).count, lastAt: usage.get(asset.id).lastAt }))
    .filter(one => one.version.content?.trim())
    .sort((a, b) => !!b.asset.pinned - !!a.asset.pinned || b.lastAt.localeCompare(a.lastAt) || b.version.at.localeCompare(a.version.at));
}

export const recentCollection = data => (data?.notes || []).filter(note => !note.deletedAt && data.archived?.[note.id] === undefined && /^https?:/i.test(note.sourceUrl || "")).sort(latest("savedAt"));

// 贴回去的说明：有没有辅助功能权限说清楚，不等点了才发现。
export const pasteHint = ctx => (!ctx.shell || !ctx.canPaste ? "点一下复制" : ctx.app ? `点一下贴进${/^[\x20-\x7e]+$/.test(ctx.app) ? ` ${ctx.app}` : ctx.app}` : "点一下贴回原应用");

const SHELL_ONLY = { id: "shell-only", label: "要用桌面应用", icon: "lock", hint: "这一项在数码世界桌面应用里用" };
// 还没读到、没读成都如实占一格，不留空。
const pending = (ctx, source) => ctx.errors?.[source]
  ? [{ id: `retry-${source}`, label: "没读到", detail: "点一下重试", icon: "retry", hint: ctx.errors[source], run: { type: "reload", source } }]
  : [{ id: `wait-${source}`, label: "正在读取…", icon: "wait" }];
const listed = (ctx, source, make) => (ctx.data[source] ? make(ctx.data[source]) : pending(ctx, source));

// 设置页能直接打开的几块，名字和那边的抽屉标题对得上；页面用 handoff.js 接。
const SETTINGS = [["ai", "AI 接入", "ai", "看每个 AI 功能由谁来做"], ["storage", "数据与备份", "disk", "导入备份、看数据存在哪"], ["knowledge", "知识开放", "book", "管理知识来源和共享范围"],
  ["calendar", "日历权限", "calendar", "看日历和提醒事项授权没有"], ["network", "网络访问", "globe", "AI HOT 要不要联网"]];

const ITEMS = {
  notes: ctx => [
    { id: "note-new", label: "记一条", icon: "write", hint: "写完按 ⌘ 回车存下", run: { type: "compose" } },
    { id: "note-keep", label: "存剪贴板", icon: "keep", hint: "把刚复制的文字存成便签", peek: true, run: { type: "keep", to: "note" } },
    ...listed(ctx, "workspace", state => recentNotes(state).slice(0, 10).map(note => ({ id: `note-${note.id}`, label: note.title?.trim() || firstLine(note.plain), icon: "note", at: note.at, hint: pasteHint(ctx),
      preview: { title: note.title?.trim() || "便签", at: note.at, text: note.plain }, run: { type: "paste", text: note.plain } }))),
  ],
  learning: ctx => [
    { id: "collect-keep", label: "收藏网址", icon: "keep", hint: "收藏刚复制的网址", peek: true, run: { type: "keep", to: "collection" } },
    ...listed(ctx, "collection", data => recentCollection(data).slice(0, 11).map(note => ({ id: `collect-${note.id}`, label: note.title || hostOf(note.sourceUrl), icon: "bookmark", at: note.savedAt, hint: "点一下打开原网页",
      preview: { title: note.title || "收藏", meta: hostOf(note.sourceUrl), at: note.savedAt, text: note.content || "" }, run: { type: "link", url: note.sourceUrl } }))),
  ],
  prompts: ctx => listed(ctx, "workspace", state => {
    const list = topPrompts(state).slice(0, 18);
    return list.length ? list.map(({ asset, version, count }) => ({ id: `prompt-${asset.id}`, label: version.title, icon: asset.pinned ? "pin" : "prompt", hint: pasteHint(ctx),
      preview: { title: version.title, meta: count ? `用过 ${count} 次` : "还没用过", text: version.content },
      run: { type: "paste", text: version.content, use: { assetId: asset.id, versionId: version.id, action: "copy-prompt" } } }))
      : [{ id: "prompt-none", label: "还没有提示词", icon: "prompt", hint: "点一下去新建", run: { type: "page", page: "prompts" } }];
  }),
  diskslim: ctx => listed(ctx, "disk", disk => [disk.installed
    ? { id: "disk-open", label: "打开磁盘瘦身", icon: "disk", hint: "面板开在旁边，去那里清理", run: { type: "disk" } }
    : { id: "disk-none", label: "没装磁盘瘦身", icon: "lock", hint: "这台电脑上没找到它" }]),
  inspiration: ctx => [
    { id: "design-collect", label: "采集网址", icon: "collect", hint: "拆刚复制的网址，打开页面看结果", peek: true, run: { type: "collect" } },
    ...listed(ctx, "workspace", state => inspirationsOf(state).map(asset => ({ asset, version: current(asset) })).sort((a, b) => b.version.at.localeCompare(a.version.at)).slice(0, 11).map(({ asset, version }) => ({
      id: `design-${asset.id}`, label: version.title, icon: "design", hint: `${pasteHint(ctx)}，内容是 DESIGN.md`,
      preview: { title: version.title, meta: hostOf(version.source.slice(SOURCE.length)), at: version.at, text: version.content, design: version.design?.image }, run: { type: "paste", text: version.content } }))),
  ],
  clipboard: ctx => !ctx.shell ? [SHELL_ONLY] : listed(ctx, "clips", ({ items = [], status }) => {
    const problem = accessProblem(status);
    const lead = problem ? { id: "clip-access", label: "打开读取权限", icon: "key", hint: "现在记不了复制历史", preview: { title: "记不了复制历史", text: problem }, run: { type: "clipboard", action: "allowAccess", leave: true } }
      : status?.paused ? { id: "clip-resume", label: "继续记录", icon: "play", hint: "现在复制的内容不会留下", run: { type: "clipboard", action: "resume", done: "已继续记录" } }
        : { id: "clip-pause", label: "暂停记录", icon: "pause", hint: "之后复制的内容不留", run: { type: "clipboard", action: "pause", done: "已暂停记录" } };
    const rows = items.map(clip => ({ id: `clip-${clip.id}`, label: clipLabel(clip), icon: clip.kind, thumb: clip.thumb, at: new Date(clip.at).toISOString(), hint: pasteHint(ctx),
      preview: { title: KIND[clip.kind], meta: clip.appName, at: new Date(clip.at).toISOString(), text: clip.kind === "image" ? "" : clip.title, image: clip.thumb, clip: ["text", "link"].includes(clip.kind) ? clip.id : null }, run: { type: "clip", id: clip.id } }));
    return [...rows.slice(0, PER_PAGE - 1), lead, ...rows.slice(PER_PAGE - 1)];
  }),
  organizer: ctx => listed(ctx, "organizer", data => {
    const last = data.runs?.[0]?.canUndo ? data.runs[0] : null; // 只认最近一次：它撤完了，不能让同一个按钮悄悄指向更早那批文件
    return [
      data.available ? { id: "org-choose", label: "选文件夹", icon: "folder", hint: "选好后打开页面看方案", run: { type: "page", page: "organizer", detail: { action: "choose" } } }
        : { id: "org-none", label: "这里用不了", icon: "lock", hint: "请用正式的数码世界" },
      ...(last ? [{ id: "org-undo", label: "撤销上次整理", icon: "undo", hint: `把 ${last.moved + last.unsure} 个文件放回原位`, confirm: "再点一次撤销",
        preview: { title: last.folder.split("/").pop(), meta: last.folder, at: last.at, text: last.steps.filter(step => ["moved", "waiting"].includes(step.state)).map(step => `${step.from} → ${step.folder ? `${step.folder} / ` : ""}${step.name}`).join("\n") }, run: { type: "undo", run: last.id } }] : []),
    ];
  }),
  overlay: ctx => !ctx.shell ? [SHELL_ONLY] : listed(ctx, "overlay", data => {
    const open = data.items?.length || 0, full = open >= data.max;
    const pick = (action, label, icon, hint) => ({ id: `overlay-${action}`, label, icon, hint: full ? `最多同时开 ${data.max} 个，先关掉一个` : hint, ...(full ? {} : { run: { type: "overlay", action, leave: true } }) });
    return [
      pick("pickWindow", "悬浮窗口", "window", "选一个窗口，一直放在最上层"),
      pick("pickRegion", "框选区域", "region", data.screenRecording ? "拖一个框，框住的画面置顶" : "要先给屏幕录制权限"),
      pick("pickImage", "悬浮图片", "image", "选一张图片置顶"),
      ...(open ? [{ id: "overlay-closeAll", label: "全部关掉", icon: "close", hint: `现在开着 ${open} 个`, run: { type: "overlay", action: "closeAll", done: "都关掉了" } }] : []),
    ];
  }),
  selection: ctx => !ctx.shell ? [SHELL_ONLY] : listed(ctx, "native", data => [
    data.enabled ? { id: "select-off", label: "关掉划词", icon: "off", hint: "选中文字不再浮出图标", run: { type: "native", action: "disable", done: "划词翻译已关" } }
      : { id: "select-on", label: "打开划词", icon: "on", hint: "选中文字旁边浮出图标", run: { type: "native", action: "enable", done: "划词翻译已开" } },
    ...(data.accessibility ? [] : [{ id: "select-access", label: "授权辅助功能", icon: "key", hint: "划词和贴回原应用都要用", run: { type: "native", action: "requestAccessibility", leave: true } }]),
  ]),
  settings: ctx => [...listed(ctx, "ai", data => {
    const now = data.defaultExecutor, other = now?.options?.find(id => id !== now.value), name = (data.executors || []).find(one => one.id === other)?.name || other;
    return other ? [{ id: "ai-switch", label: `AI 换成 ${name}`, icon: "swap", hint: `现在是 ${now.label}，文件整理用它`, run: { type: "executor", value: other, done: `已换成 ${name}` } }] : [];
  }), ...SETTINGS.map(([panel, label, icon, hint]) => ({ id: `set-${panel}`, label, icon, hint, run: { type: "page", page: "settings", detail: { panel } } }))],
};

// 某个工具第二圈的全部条目（没分页）。以后新加、还没写第二圈的工具，只有第一圈的「打开」。
export const itemsOf = (id, ctx) => ITEMS[id]?.(ctx) || [];

// 指到工具时刻在表圈上的读数；没读到就不写，不猜。
export function toolState(id, { data = {}, shell } = {}) {
  const { workspace, collection, disk, clips, organizer, overlay, native, ai } = data;
  switch (id) {
    case "notes": return workspace ? `${(workspace.notes || []).length} 条便签` : "";
    case "learning": return collection ? `${recentCollection(collection).length} 条收藏` : "";
    case "prompts": return workspace ? `${topPrompts(workspace).length} 条提示词` : "";
    case "diskslim": return !disk?.installed ? "" : { fresh: `可用 ${gb(disk.availableBytes)} GB`, stale: "读数过期了" }[disk.state] || "还没有读数";
    case "inspiration": return workspace ? `采集过 ${inspirationsOf(workspace).length} 个` : "";
    case "clipboard": return !shell || !clips?.status ? "" : clips.status.paused ? "已暂停记录" : accessProblem(clips.status) ? "没在记录" : `记着 ${clips.status.total} 条`;
    case "organizer": return organizer?.runs?.[0]?.canUndo ? "上次整理可撤销" : "";
    case "overlay": return !overlay ? "" : overlay.items?.length ? `开着 ${overlay.items.length} 个` : "没有开着的";
    case "selection": return !native ? "" : !native.accessibility ? "还没授权" : native.enabled ? "开着" : "关着";
    case "settings": return ai?.defaultExecutor ? `AI 用 ${ai.defaultExecutor.label}` : "";
    default: return "";
  }
}

// 图标右上角的小标记：开着几个悬浮窗、剪贴板停了、磁盘快满。只标需要留意的。
export function badgeOf(id, { data = {} } = {}) {
  if (id === "overlay" && data.overlay?.items?.length) return String(data.overlay.items.length);
  if (id === "clipboard" && data.clips?.status?.paused) return "停";
  if (id === "diskslim" && data.disk?.state === "fresh" && data.disk.level !== "ok") return "!";
  return "";
}
