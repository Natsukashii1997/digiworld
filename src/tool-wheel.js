// 工具轮盘（#232）：形状、落点判定、键盘走法，以及每个工具在第二圈能做什么。全是纯函数，界面在 ToolWheel.jsx。
// 第二圈只放「对眼前这个东西点一下就办完」的动作（#240，常浩 2026-12-24）：历史记录、快捷入口都在各自的页面里，不上盘。
// 形制参考 LumaRing（github.com/potatoQi/LumaRing，MIT）的双圈轮盘，只参考做法，没有搬代码。
// 角度一律从正上方算起、顺时针为正，单位是度；坐标以圆心为原点，y 向下。
import { NAV, page } from "./pages.js";
import { usageByAsset, usageTime } from "./asset-usage.js";
import { KIND, accessProblem, rowTitle } from "./clipboard-native.js";
import { current } from "./store.js";
import { gb } from "./DiskSlim.jsx";
import { inspirationsOf } from "./inspiration-save.js";
import { hostOf } from "./wheel-actions.js";
import { IDLE, isWaiting, sortItems, sortText } from "./wheel-organizer.js";

// ---------- 形状 ----------

// hole 中间掏空的半径；rim 表圈外沿，lug 四角凸耳的外沿；disc 落点算作第一圈的范围；icon 图标中心；
// keyIn、keyOut 十格按键的内外沿；fanIn、fanOuter 第二圈的内外沿，fan 条目中心。样子是 2026-12-24 定稿的 A（#236）。
export const SIZE = { hole: 84, keyIn: 89, icon: 124, keyOut: 159.5, rim: 180, lug: 186, disc: 190, fanIn: 193, fan: 237.5, fanOuter: 282, margin: 12, card: 300, cardGap: 16 };

export const norm = a => ((a % 360) + 360) % 360;
export const delta = (a, b) => norm(a - b + 180) - 180; // a 比 b 顺时针多几度，-180..180
export const polar = (x, y) => ({ r: Math.hypot(x, y), a: norm((Math.atan2(x, -y) * 180) / Math.PI) });
export const point = (r, a) => ({ x: r * Math.sin((a * Math.PI) / 180), y: -r * Math.cos((a * Math.PI) / 180) });

// 第二圈：以所指工具的方向为中轴向两边排开；条目少就排松一点，8 条（提示词）正好铺满半圈。
// 顺序照着读的方向走：在上下两边从左到右，在左右两边从上到下，所以下半圈和左半圈要反着转（turn 为 -1）。
export function fanOf(count, axis) {
  if (!count) return null;
  const step = count <= 4 ? 28 : count <= 6 ? 25 : 22.5, turn = norm(axis + 45) < 180 ? 1 : -1;
  return { count, axis, step, turn, half: (count / 2) * step, angles: Array.from({ length: count }, (_, i) => axis + turn * (i - (count - 1) / 2) * step) };
}
// 第二圈条目的中心：越靠两侧越往里收一点，长名字离内外沿差不多远。
export const itemAt = a => point(SIZE.fan - 3 * Math.abs(Math.sin((a * Math.PI) / 180)), a);
export const ringAt = a => point(SIZE.fan - 4 - 3 * Math.abs(Math.sin((a * Math.PI) / 180)), a); // 外沿刻着滚动条的再往里收一点，字不碰到它

// 剪贴板历史一次摆 5 条，在第二圈上往前翻（#243）；整理方案的分组多了也这样翻，「执行」那几格（pin）钉在末尾不动（#256）；别的工具一次摆完。
// from 是从第几条摆起，total 是历史一共有几条（all 只是读进来的）。
export const SPAN = 5;
const PAGED = { clipboard: "条", organizer: "组" };
export function ringOf(id, all, from, total = all.length) {
  const pins = all.filter(item => item.pin), free = pins.length ? all.filter(item => !item.pin) : all;
  if (!PAGED[id] || free.length <= SPAN) return { items: all, from: 0, last: 0, total: all.length };
  const last = free.length - SPAN, start = Math.min(last, Math.max(0, from));
  return { items: [...free.slice(start, start + SPAN), ...pins], from: start, last, total: id === "clipboard" ? Math.max(total, free.length) : free.length, unit: PAGED[id] };
}
// 翻开以后表圈上写翻到哪了；没翻的照旧写读数。
export const ringText = ({ from, total, unit }) => (from ? `第 ${from + 1}–${from + SPAN} ${unit}，共 ${total} ${unit}` : "");
// 滚得快一次翻几条，最多翻一整屏；拖的时候条目跟着指针走。
export const stepsOf = sum => Math.sign(sum) * Math.min(SPAN, Math.max(1, Math.round(Math.abs(sum) / 40)));
export const dragTo = (start, angle, fan) => start.from - Math.round((fan.turn * delta(angle, start.angle)) / fan.step);
// 第二圈外沿的滚动条：滑块的起止角度。历史很长时滑块也留 9 度，看得见。
export function barOf({ from, total }, fan) { // 末尾钉着的几格不翻，滚动条只刻在翻的那一段上
  const axis = fan.axis - (fan.turn * (fan.count - SPAN) * fan.step) / 2, half = (SPAN * fan.step) / 2 - 7, size = Math.max(9, (2 * half * SPAN) / total), lead = -half + size / 2 + ((2 * half - size) * from) / Math.max(1, total - SPAN);
  return { axis, half, size, angle: axis + fan.turn * lead };
}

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
// 方向最多偏中轴多少度还算朝第二圈去：6 条以内按 97 度，沿着圈走到旁边那个工具至少偏 99 度，分得开。
// 8 条铺满半圈，划向最靠边那条要偏 109 度，和去旁边的工具重叠：这时宁可先不切换，停一下（ToolWheel.jsx 里 120 毫秒）再算指到了旁边。
const limitOf = fan => { const end = itemAt(fan.half - fan.step / 2), from = point(SIZE.icon, 0); return Math.max(97, polar(end.x - from.x, end.y - from.y).a + 3); };
export function aimsAtFan(from, to, fan) {
  if (!fan || !from) return false;
  const vx = to.x - from.x, vy = to.y - from.y, out = to.x * vx + to.y * vy, r = Math.hypot(to.x, to.y);
  if (Math.hypot(vx, vy) < 0.5 || out <= 0 || r >= SIZE.disc) return false;
  if (Math.abs(delta(polar(vx, vy).a, fan.axis)) > limitOf(fan)) return false;
  const a = vx * vx + vy * vy, b = 2 * out, c = r * r - SIZE.disc * SIZE.disc;
  const t = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
  return Math.abs(delta(polar(to.x + vx * t, to.y + vy * t).a, fan.axis)) <= fan.half;
}

// 详情卡上有东西要点的（整理的清单）：指针正朝卡片去，就先不换到路过的那一格。box 是卡片相对圆心的四条边。
export const turnAt = trail => trail.slice(0, -1).find(one => trail.at(-1).time - one.time <= 24) || trail.at(-2); // 方向从 24 毫秒前算：再往前，可能还没拐弯
export function aimsAtCard(from, to, box) {
  if (!from) return false;
  const vx = to.x - from.x, vy = to.y - from.y, edge = to.x > box.right && vx < 0 ? box.right : to.x < box.left && vx > 0 ? box.left : null;
  if (edge === null || Math.hypot(vx, vy) < 0.5) return false;
  const y = to.y + (vy * (edge - to.x)) / vx;
  return y >= box.top - 24 && y <= box.bottom + 24;
}

// 圆心放在鼠标处；靠边时往里收，第二圈往哪边展开都不出屏。area 是能用的范围（去掉菜单栏和程序坞）。
export function placeWheel(at, area) {
  const need = SIZE.fanOuter + SIZE.margin;
  const fit = (v, low, high) => (high < low ? (low + high) / 2 : Math.min(high, Math.max(low, v)));
  return { x: Math.round(fit(at.x, area.left + need, area.right - need)), y: Math.round(fit(at.y, area.top + need, area.bottom - need)) };
}

// 详情卡放右边，右边放不下放左边，两边都放不下就挑宽的一边、贴着屏幕边。返回相对圆心的左边位置。
// want 是想要的宽度：换不换边只按平常的宽度定，宽的那几条不会让卡片跳到对面；旁边不够就窄一点。
// first 是先放哪边：文件整理的卡片上有东西要点，和第二圈放同一边，过去时不用横穿圆盘（#256）；别的都先放右边。
export const cardSide = (id, axis) => (id === "organizer" && norm(axis) > 180 ? "left" : "right");
export function placeCard(center, area, want = SIZE.card, first = "right") {
  const reach = SIZE.fanOuter + SIZE.cardGap, right = area.right - center.x - reach - SIZE.margin, left = center.x - area.left - reach - SIZE.margin;
  const [here, there] = first === "right" ? [right, left] : [left, right], side = here >= SIZE.card || (there < SIZE.card && here >= there) ? first : first === "right" ? "left" : "right";
  const width = Math.max(SIZE.card, Math.min(want, side === "right" ? right : left));
  return { side, width, x: side === "right" ? Math.min(reach, area.right - center.x - SIZE.margin - width) : Math.max(-reach - width, area.left - center.x + SIZE.margin) };
}

// 详情卡里的图（#247）。外壳给的小图长边压到 240：不到 240 的就是原图，照原大小摆；到了的先占好位置，清楚的那张来了原地换上。
// 尺寸直接从 PNG 头里读，不等图片解码，卡片一出来就是最后的大小。w、h 是摆多大，card 是卡片多宽。
const SHOT = { thumb: 240, width: 384, height: 320, pad: 36 }; // pad：卡片左右内边距
export function pngSize(src) {
  const head = /^data:image\/png;base64,([A-Za-z0-9+/]{32})/.exec(src || "");
  if (!head) return null;
  const bytes = atob(head[1]), read = at => [0, 1, 2, 3].reduce((sum, i) => sum * 256 + bytes.charCodeAt(at + i), 0), w = read(16), h = read(20);
  return w && h ? { w, h } : null;
}
export function shotOf(src) {
  const size = pngSize(src);
  if (!size) return null;
  if (Math.max(size.w, size.h) < SHOT.thumb) return { ...size, small: true, card: SIZE.card };
  const k = Math.min(SHOT.width / size.w, SHOT.height / size.h), w = Math.max(1, Math.round(size.w * k)), h = Math.max(1, Math.round(size.h * k));
  return { w, h, small: false, card: Math.max(SIZE.card, w + SHOT.pad) };
}
// 清楚的那张按屏幕像素一格对一格摆，字才不发毛。小图取整过，算出来的大小可能差一像素，以清楚的那张为准；原图本来就没这么大的不拉大，留在占好的位置中间。
export function sharpSize(size, sharp, ratio) {
  const real = pngSize(sharp), w = real && real.w / ratio, h = real && real.h / ratio;
  return real && Math.abs(w - size.w) <= 2 && Math.abs(h - size.h) <= 2 ? { w, h } : { w: size.w, h: size.h };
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

// 表圈上刻的字占多宽（从正中到一边，单位度）：这一段的刻度要让开。汉字按字号算，西文按六成。
export const textSpan = text => Math.max(18, Math.ceil(([...text].reduce((sum, c) => sum + (c > "\u2e80" ? 11.5 : 6.8), 0) / 2 / 172 * 180) / Math.PI) + 3);

// ---------- 走法 ----------

// by：这个选择是怎么来的。"key" 键盘、"scroll" 滚轮，空的是鼠标指到的；前两种不跟着鼠标的小抖动跑。
// from：第二圈翻到第几条，换工具、重新打开都从头摆起。
export const CLOSED = { open: false, tool: -1, item: -1, from: 0, by: "", notice: null, armed: "" };

// 状态只在这里变：换条目就收回「再点一次确认」。
export function reduce(state, action) {
  switch (action.type) {
    case "open": return { ...CLOSED, open: true };
    case "close": return CLOSED;
    case "tool": {
      const by = action.by || "";
      if (state.tool === action.index && state.item < 0 && state.by === by) return state;
      if (state.tool === action.index) return { ...state, item: -1, by, armed: "" };
      return { ...state, tool: action.index, item: -1, from: 0, by, notice: null, armed: "" };
    }
    case "item": {
      const by = action.by || "";
      if (state.item === action.index && state.by === by) return state;
      return state.item === action.index ? { ...state, by } : { ...state, item: action.index, by, notice: null, armed: "" };
    }
    case "center": return state.by || (state.tool < 0 && !state.notice) ? state : { ...state, tool: -1, item: -1, from: 0, notice: null, armed: "" };
    case "turn": return state.from === action.from ? state : { ...state, from: action.from, by: action.by || "", notice: null, armed: "" };
    case "notice": return { ...state, notice: action.notice, armed: "" };
    case "arm": return { ...state, armed: action.id, notice: null }; // 上次没办成的提示让开，别盖住「再点一次」
    default: return state;
  }
}

export const wrap = (i, n) => ((i % n) + n) % n;
// 键盘：左右、Tab 转；往下进第二圈，往上退回；回车执行；Esc 收起。输入法组字时的按键归输入法。
// ring：第二圈能翻的，走到头接着翻，翻到底就停住，不绕回去。
export function wheelKey(event, state, { tools, items, ring }) {
  if (event.isComposing || event.keyCode === 229) return null;
  if (event.key === "Escape") return { type: "leave" };
  if (event.metaKey || event.ctrlKey) return null;
  const next = ["ArrowRight", "Tab"].includes(event.key) && !event.shiftKey, back = event.key === "ArrowLeft" || (event.key === "Tab" && event.shiftKey);
  const inFan = state.item >= 0 && items > 0;
  if (next || back) {
    const step = next ? 1 : -1;
    if (inFan && ring?.last && (state.item + step < 0 || (state.item + step === SPAN && (ring.from < ring.last || items === SPAN)))) return { type: "turn", from: Math.min(ring.last, Math.max(0, ring.from + step)), by: "key" };
    if (inFan && ring?.last) return { type: "item", index: Math.min(items - 1, state.item + step), by: "key" };
    if (inFan) return { type: "item", index: wrap(state.item + step, items), by: "key" };
    return { type: "tool", index: state.tool < 0 ? (next ? 0 : tools - 1) : wrap(state.tool + step, tools), by: "key" };
  }
  if (event.key === "ArrowDown") return state.tool < 0 ? { type: "tool", index: 0, by: "key" } : items && !inFan ? { type: "item", index: 0, by: "key" } : null;
  if (event.key === "ArrowUp") return inFan ? { type: "tool", index: state.tool, by: "key" } : null;
  if (event.key === "Enter") return { type: event.repeat ? "held" : "run" }; // 按住不放的不算：不然一次按键就过了「等你点头」和「再点一次」。空格不算：轮盘刚弹出来时手上可能还在打字
  return null;
}

// ---------- 工具 ----------

// 圆盘上放得下的短名；没写的用页面全名。工具清单跟着侧栏走：以后侧栏加了新工具，这里自动多一格。
const SHORT = { inspiration: "灵感采集", clipboard: "剪贴板", organizer: "文件整理", overlay: "悬浮窗", selection: "划词助手" };
export const wheelTools = (nav = NAV) => nav.flatMap(group => group.items).map(id => ({ id, name: page(id).title, label: SHORT[id] || page(id).title }));

// 每个工具的读数和条目从哪几份数据来：指到它时只刷新这几份。
export const SOURCES = { notes: ["workspace"], learning: ["collection"], prompts: ["workspace"], diskslim: ["disk"], inspiration: ["workspace"], clipboard: ["clips"], organizer: ["organizer"], overlay: ["overlay"], selection: ["native"], settings: ["ai", "native", "clips"] };

// 剪贴板历史在小格子里的名字：文件只写文件名，网址去掉协议头。
export function clipLabel(clip) {
  if (clip.kind === "link") return clip.title.replace(/^https?:\/\/(www\.)?/i, "");
  if (clip.kind !== "file") return rowTitle(clip);
  const files = String(clip.title || "").split(/ (?=\/)/), name = files[0].replace(/\/+$/, "").split("/").pop() || rowTitle(clip);
  return files.length > 1 ? `${name} 等 ${files.length} 个` : name;
}

// 最近常用的提示词：置顶的在前，再按最近 30 天用过几次、最近一次用、最近改过排。
export function topPrompts(state, now = Date.now()) {
  const list = (state?.assets || []).filter(asset => asset.type === "Prompt" && !asset.archived && !asset.deletedAt), lately = new Map();
  for (const record of state?.assetActivity || []) if (record.kind === "use" && now - Date.parse(usageTime(record)) < 30 * 864e5) lately.set(record.assetId, (lately.get(record.assetId) || 0) + 1);
  const usage = usageByAsset(list, state?.assetActivity);
  return list.map(asset => ({ asset, version: current(asset), lately: lately.get(asset.id) || 0, count: usage.get(asset.id).count, lastAt: usage.get(asset.id).lastAt }))
    .filter(one => one.version.content?.trim())
    .sort((a, b) => !!b.asset.pinned - !!a.asset.pinned || b.lately - a.lately || b.lastAt.localeCompare(a.lastAt) || b.version.at.localeCompare(a.version.at));
}

const collected = data => (data?.notes || []).filter(note => !note.deletedAt && data.archived?.[note.id] === undefined).length;

// 贴回去的说明：有没有辅助功能权限说清楚，不等点了才发现。
const spaced = (name, tail) => (/^[\x20-\x7e]+$/.test(name) ? ` ${name}${tail}` : name); // 西文应用名和汉字之间空一格
export const pasteHint = ctx => (!ctx.shell || !ctx.canPaste ? "点一下复制" : ctx.app ? `点一下贴进${spaced(ctx.app, "")}` : "点一下贴回原应用");

const SHELL_ONLY = { id: "shell-only", label: "要用桌面应用", icon: "lock", hint: "这一项在数码世界桌面应用里用" };
const OLD_SHELL = { id: "shell-old", label: "要更新桌面应用", icon: "lock", hint: "装上新版数码世界桌面应用就能用" };
const ACCESS = { id: "need-access", label: "授权辅助功能", icon: "key", hint: "认出眼前的网页和选中的文字要用它", run: { type: "native", action: "requestAccessibility", leave: true } };
// 要看眼前窗口的动作：桌面应用、新版外壳、辅助功能授权，缺哪样就只摆哪样。
const lacks = ctx => (!ctx.shell ? SHELL_ONLY : !ctx.acts ? OLD_SHELL : !ctx.canPaste ? ACCESS : null);
// 还没读到、没读成都如实占一格，不留空。
const pending = (ctx, source) => ctx.errors?.[source]
  ? [{ id: `retry-${source}`, label: "没读到", detail: "点一下重试", icon: "retry", hint: ctx.errors[source], run: { type: "reload", source } }]
  : [{ id: `wait-${source}`, label: "正在读取…", icon: "wait" }];
const listed = (ctx, source, make) => (ctx.data[source] ? make(ctx.data[source]) : pending(ctx, source));

const ITEMS = {
  notes: ctx => {
    const lack = lacks(ctx);
    return lack && lack !== ACCESS ? [lack] : [
      { id: "note-slip", label: "便签条", icon: "note", hint: "旁边弹出一张便签，写完自动存进随手记", run: { type: "slip" } },
      lack || { id: "note-text", label: "存选中的文字", icon: "keep", hint: "先选中文字，点一下存成一条便签", run: { type: "text" } },
    ];
  },
  learning: ctx => {
    const lack = lacks(ctx);
    return lack ? [lack] : [
      { id: "keep-direct", label: "收藏进数码世界", icon: "bookmark", hint: "收藏眼前这一页", peek: true, run: { type: "keep", mode: "direct" } },
      { id: "keep-get", label: "通过 Get 笔记收藏", icon: "get", hint: "先存原内容，再交给 Get 笔记整理", peek: true, run: { type: "keep", mode: "get" } },
    ];
  },
  prompts: ctx => listed(ctx, "workspace", state => {
    const list = topPrompts(state).slice(0, 8);
    return list.length ? list.map(({ asset, version, count }) => ({ id: `prompt-${asset.id}`, label: version.title, icon: asset.pinned ? "pin" : "prompt", hint: `${pasteHint(ctx)}，不会替你发送`,
      preview: { title: version.title, meta: count ? `用过 ${count} 次` : "还没用过", text: version.content },
      run: { type: "paste", text: version.content, use: { assetId: asset.id, versionId: version.id, action: "copy-prompt" } } }))
      : [{ id: "prompt-none", label: "还没有提示词", icon: "prompt", hint: "点一下去新建", run: { type: "page", page: "prompts" } }];
  }),
  // 认得「直接清」的磁盘瘦身（disk-slim#56）才给立即清理；旧版的照旧打开它的面板
  diskslim: ctx => listed(ctx, "disk", disk => [!disk.installed ? { id: "disk-none", label: "没装磁盘瘦身", icon: "lock", hint: "这台电脑上没找到它" }
    : disk.cleanLink && ctx.acts ? { id: "disk-clean", label: "立即清理", icon: "sweep", hint: "点一下就开始清，清完报腾出多少",
      preview: { title: "立即清理", meta: disk.pickedBytes ? `现在能清 ${gb(disk.pickedBytes)} GB` : "先扫一遍再清", text: "只清说定不要的那几类。对话记录和废纸篓不碰。" }, run: { type: "disk", clean: true } }
      : { id: "disk-open", label: "打开磁盘瘦身", icon: "disk", hint: "面板开在旁边，去那里清理", run: { type: "disk" } }]),
  inspiration: ctx => [lacks(ctx) || { id: "design-collect", label: "采集当前网页", icon: "collect", hint: "拆出配色、字体、间距，存进 Design 资产", peek: true, run: { type: "collect" } }],
  clipboard: ctx => !ctx.shell ? [SHELL_ONLY] : listed(ctx, "clips", ({ items = [], status }) => {
    const problem = accessProblem(status);
    if (problem) return [{ id: "clip-access", label: "打开读取权限", icon: "key", hint: "现在记不了复制历史", preview: { title: "记不了复制历史", text: problem }, run: { type: "clipboard", action: "allowAccess", leave: true } }];
    return items.length ? items.map(clip => ({ id: `clip-${clip.id}`, label: clipLabel(clip), icon: clip.kind, thumb: clip.thumb, at: new Date(clip.at).toISOString(), hint: pasteHint(ctx),
      preview: { title: KIND[clip.kind], meta: clip.appName, at: new Date(clip.at).toISOString(), text: clip.kind === "image" ? "" : clip.title, image: clip.thumb, clip: ["text", "link"].includes(clip.kind) ? clip.id : null, shot: clip.kind === "image" && status?.previews ? clip.id : null }, run: { type: "clip", id: clip.id } }))
      : [{ id: "clip-none", label: "还没有记录", icon: "text", hint: status?.paused ? "现在暂停着，去「设置」那一格打开" : "复制过的内容会出现在这里" }];
  }),
  organizer: ctx => sortItems(ctx.sort || IDLE, ctx.data.organizer) || listed(ctx, "organizer", data => {
    const last = data.runs?.[0]?.canUndo ? data.runs[0] : null, lack = lacks(ctx); // 只认最近一次：它撤完了，不能让同一个按钮悄悄指向更早那批文件
    return [
      ...(data.available ? [
        { id: "org-downloads", label: "整理「下载」", icon: "download", hint: data.pending ? `攒了 ${data.pending} 个，点头了才发给 AI` : "先列出文件给你看，点头了才发给 AI", run: { type: "sort", step: "scan", folder: data.downloads } },
        lack || { id: "org-finder", label: "整理访达当前文件夹", icon: "folder", hint: "先列出文件给你看，点头了才发给 AI", run: { type: "sort", step: "finder" } },
      ] : [{ id: "org-none", label: "这里用不了", icon: "lock", hint: "请用正式的数码世界" }]),
      ...(last ? [{ id: "org-undo", label: "撤销上次整理", icon: "undo", hint: `把 ${last.moved + last.unsure} 个文件放回原位`, confirm: "再点一次撤销",
        preview: { title: last.folder.split("/").pop(), meta: last.folder, at: last.at, text: last.steps.filter(step => ["moved", "waiting"].includes(step.state)).map(step => `${step.from} → ${step.folder ? `${step.folder} / ` : ""}${step.name}`).join("\n") }, run: { type: "sort", step: "undo", run: last.id } }] : []),
    ];
  }),
  overlay: ctx => !ctx.shell ? [SHELL_ONLY] : listed(ctx, "overlay", data => {
    const open = data.items?.length || 0, full = open >= data.max;
    const pin = (id, label, icon, hint, run) => ({ id, label, icon, hint: full ? `最多同时开 ${data.max} 个，先关掉一个` : hint, ...(full ? {} : { run }) });
    return [
      ctx.acts ? pin("overlay-pin", "钉住当前窗口", "window", data.screenRecording ? `把${ctx.app ? spaced(ctx.app, " ") : "眼前"}的窗口一直放在最上层` : "没给屏幕录制权限，先从系统的列表里选", { type: "pin" })
        : pin("overlay-pickWindow", "选一个窗口钉住", "window", "选中的窗口一直放在最上层", { type: "overlay", action: "pickWindow", leave: true }),
      pin("overlay-pickRegion", "框一块钉住", "region", data.screenRecording ? "拖一个框，框住的画面置顶" : "要先给屏幕录制权限", { type: "overlay", action: "pickRegion", leave: true }),
      ...(open ? [{ id: "overlay-closeAll", label: "全部关掉", icon: "close", hint: `现在开着 ${open} 个`, run: { type: "overlay", action: "closeAll", done: "都关掉了" } }] : []),
    ];
  }),
  selection: ctx => {
    const lack = lacks(ctx);
    return lack ? [lack] : [
      { id: "text-translate", label: "翻译选中的字", icon: "translate", hint: "先选中文字，译文出在旁边", run: { type: "translate", replace: false } },
      { id: "text-replace", label: "翻译并替换", icon: "swap", hint: "先在输入框里选中，译文直接换上去，不会替你发送", run: { type: "translate", replace: true } },
    ];
  },
  // 三个开关：名字带着现在的状态，点一下切到另一边
  settings: ctx => {
    const flip = (id, name, on, yes, no, run) => ({ id, label: `${name} · ${on ? yes : no}`, icon: on ? "on" : "off", hint: on ? "点一下关掉" : "点一下打开", run });
    return [
      ...listed(ctx, "ai", data => {
        const now = data.defaultExecutor, other = now?.options?.find(id => id !== now.value), name = (data.executors || []).find(one => one.id === other)?.name || other;
        return other ? [{ id: "set-ai", label: `AI · ${now.label}`, icon: "ai", hint: `点一下换成 ${name}，文件整理用它`, run: { type: "executor", value: other, done: `已换成 ${name}` } }] : [];
      }),
      ...(!ctx.shell ? [] : [
        ...listed(ctx, "native", data => [flip("set-selection", "划词", data.enabled, "开着", "关着", { type: "native", action: data.enabled ? "disable" : "enable", done: data.enabled ? "划词已关，选中文字不再浮出图标" : "划词已开，选中文字旁边会浮出图标" })]),
        ...listed(ctx, "clips", ({ status }) => [flip("set-clips", "剪贴板", !status?.paused, "在记", "停了", { type: "clipboard", action: status?.paused ? "resume" : "pause", done: status?.paused ? "已继续记录" : "已暂停，之后复制的内容不留" })]),
      ]),
    ];
  },
};

// 某个工具第二圈的全部条目。以后新加、还没写第二圈的工具，只有第一圈的「打开」。
export const itemsOf = (id, ctx) => ITEMS[id]?.(ctx) || [];

// 指到工具时刻在表圈上的读数；没读到就不写，不猜。
export function toolState(id, { data = {}, shell, sort = IDLE } = {}) {
  const { workspace, collection, disk, clips, organizer, overlay, native, ai } = data;
  switch (id) {
    case "notes": return workspace ? `${(workspace.notes || []).length} 条便签` : "";
    case "learning": return collection ? `${collected(collection)} 条收藏` : "";
    case "prompts": return workspace ? `${topPrompts(workspace).length} 条提示词` : "";
    case "diskslim": return !disk?.installed ? "" : { fresh: `可用 ${gb(disk.availableBytes)} GB`, stale: "读数过期了" }[disk.state] || "还没有读数";
    case "inspiration": return workspace ? `采集过 ${inspirationsOf(workspace).length} 个` : "";
    case "clipboard": return !shell || !clips?.status ? "" : clips.status.paused ? "已暂停记录" : accessProblem(clips.status) ? "没在记录" : `记着 ${clips.status.total} 条`;
    case "organizer": return sortText(sort) || (organizer?.pending ? `攒了 ${organizer.pending} 个` : organizer?.runs?.[0]?.canUndo ? "上次整理可撤销" : "");
    case "overlay": return !overlay ? "" : overlay.items?.length ? `开着 ${overlay.items.length} 个` : "没有开着的";
    case "selection": return !native ? "" : !native.accessibility ? "还没授权" : native.enabled ? "开着" : "关着";
    case "settings": return ai?.defaultExecutor ? `AI 用 ${ai.defaultExecutor.label}` : "";
    default: return "";
  }
}

// 「下载」攒到这么多（大约一周的量）才在图标上提醒，零星几个不催。
const PILE = 30;
// 图标右上角的小标记：开着几个悬浮窗、剪贴板停了、磁盘快满、「下载」攒多了。只标需要留意的。
export function badgeOf(id, { data = {}, sort = IDLE } = {}) {
  if (id === "overlay" && data.overlay?.items?.length) return String(data.overlay.items.length);
  if (id === "clipboard" && data.clips?.status?.paused) return "停";
  if (id === "diskslim" && data.disk?.state === "fresh" && data.disk.level !== "ok") return "!";
  if (id === "organizer" && isWaiting(sort)) return "待"; // 清单看完了、方案好了，等人点头
  if (id === "organizer" && data.organizer?.pending >= PILE) return data.organizer.pending > 99 ? "99+" : String(data.organizer.pending);
  return "";
}
