import React, { useRef } from "react";
import { SIZE, blockPath, delta, dialPath, fanPath, norm, point, textSpan } from "./tool-wheel.js";

// 工具轮盘的表盘（#236，2026-12-24 定稿的 A）：浅色玻璃的圆表圈加四角凸耳、中间掏空，十格按键，第二圈一块分格的扇面。
// 只画形状和光，文字按钮在 ToolWheel.jsx。玻璃后面的模糊由桌面外壳垫（wheel-glass.js），这里画的是玻璃上的浅色、高光和描边；没有外壳垫时底下补一层近实色（.tw-veil）。
// 渐变的色阶是画面的一部分，写在这里；会被别处用到的颜色在 tokens.css 的 --tw-*。

const BOX = "-300 -300 600 600";
const LUGS = [45, 135, 225, 315], GROOVE = 164.8, BAR = SIZE.fanOuter - 2.7;
const at = (r, a) => { const p = point(r, a); return `${p.x.toFixed(2)} ${p.y.toFixed(2)}`; };
const arcLine = (r, from, to) => `M${at(r, from)}A${r} ${r} 0 0 ${to > from ? 1 : 0} ${at(r, to)}`;
const DIAL = dialPath();
const TICKS = Array.from({ length: 120 }, (_, i) => i * 3).filter(a => LUGS.every(lug => Math.abs(delta(a, lug)) > 6)); // 凸耳上不刻
const key = (i, step) => blockPath(SIZE.keyIn, SIZE.keyOut, i * step - step / 2 + 1.4, i * step + step / 2 - 1.4, 9);

// ---------- 图标 ----------

// 圆角线条，主形里垫一层淡彩。shape 是垫色的主形，bare 表示主形只垫色不描边。
const MARKS = {
  notes: { shape: "M7.4 3.8h6.2L19 9.2v8.3a2.7 2.7 0 0 1-2.7 2.7H7.4a2.7 2.7 0 0 1-2.7-2.7v-11a2.7 2.7 0 0 1 2.7-2.7z", line: "M20.6 4.9a1.7 1.7 0 0 0-2.4 0l-7.3 7.3-.9 3.3 3.3-.9 7.3-7.3a1.7 1.7 0 0 0 0-2.4zM8 17.2h3.4" },
  learning: { shape: "M7.3 3.6h9.4a2 2 0 0 1 2 2v14.1a.8.8 0 0 1-1.3.7L12 16.3l-5.4 4.1a.8.8 0 0 1-1.3-.7V5.6a2 2 0 0 1 2-2z", line: "M12 6.7l1 2.1 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3-1.7-1.6 2.3-.3z" },
  prompts: { shape: "M6.6 4h10.8A2.9 2.9 0 0 1 20.3 6.9v7a2.9 2.9 0 0 1-2.9 2.9h-4.7l-4.2 3.6a.7.7 0 0 1-1.2-.5v-3.1h-.7a2.9 2.9 0 0 1-2.9-2.9v-7A2.9 2.9 0 0 1 6.6 4z", line: "M8 8.7h8M8 12.2h4.8" },
  diskslim: { shape: "M8 5h8a2.4 2.4 0 0 1 2.3 1.7l2.1 6.8V17a2.5 2.5 0 0 1-2.5 2.5H6.1A2.5 2.5 0 0 1 3.6 17v-3.5l2.1-6.8A2.4 2.4 0 0 1 8 5z", line: "M3.9 13.3h16.2M7.2 16.4h.01M10.2 16.4h.01M14.8 16.4h2.2" },
  inspiration: { shape: "M12 3.7c4.8 0 8.6 3.2 8.6 7.3a4.3 4.3 0 0 1-4.3 4.3h-1.7c-1 0-1.7.8-1.7 1.7 0 1.1.8 1.3.8 2.2 0 .7-.6 1.2-1.7 1.2a8.35 8.35 0 0 1 0-16.7z", dots: "M7.6 12h.01M9.3 8h.01M13.5 7h.01M16.9 9.7h.01" },
  clipboard: { shape: "M7.3 5h9.4a2.5 2.5 0 0 1 2.5 2.5v10.2a2.5 2.5 0 0 1-2.5 2.5H7.3a2.5 2.5 0 0 1-2.5-2.5V7.5A2.5 2.5 0 0 1 7.3 5z", line: "M10 3.1h4a1.3 1.3 0 0 1 1.3 1.3v1.2a1.3 1.3 0 0 1-1.3 1.3h-4a1.3 1.3 0 0 1-1.3-1.3V4.4A1.3 1.3 0 0 1 10 3.1zM8.5 11.2h7M8.5 14.8h4.2" },
  organizer: { shape: "M6 5h3.7a2 2 0 0 1 1.5.7l1.3 1.5h5.7a2.4 2.4 0 0 1 2.4 2.4v7.5a2.4 2.4 0 0 1-2.4 2.4H6a2.4 2.4 0 0 1-2.4-2.4V7.4A2.4 2.4 0 0 1 6 5z", line: "M8.7 13.4l2.3 2.3 4.4-4.4" },
  overlay: { shape: "M5.9 4.2h9.8A2.4 2.4 0 0 1 18.1 6.6v6.6a2.4 2.4 0 0 1-2.4 2.4H5.9a2.4 2.4 0 0 1-2.4-2.4V6.6a2.4 2.4 0 0 1 2.4-2.4z", line: "M3.7 7.9h14.2M13.2 11.6h5.6a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-5.6a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z" },
  selection: { bare: true, shape: "M12.6 8.2h6a2.6 2.6 0 0 1 2.6 2.6v7.6a2.6 2.6 0 0 1-2.6 2.6h-6a2.6 2.6 0 0 1-2.6-2.6v-7.6a2.6 2.6 0 0 1 2.6-2.6z", line: "M3.5 5.6h9M8 3.6v2M11 5.6c-.9 4-3.5 7-7 8.6M5.4 8.7c1.2 2.5 3.2 4.3 5.6 5.3M12 20.3l4.3-10.1 4.3 10.1M13.5 16.9h5.6" },
  feishu: { shape: "M4.4 13.4h3.9l1.3 2.3h4.8l1.3-2.3h3.9v4.2a2.6 2.6 0 0 1-2.6 2.6H7a2.6 2.6 0 0 1-2.6-2.6z", line: "M4.4 13.4l2-4.9M19.6 13.4l-2-4.9M12 3.6v7.6M8.9 8.3l3.1 3.1 3.1-3.1" },
};
// 以后新加、还没画的工具用侧栏那个图标。
export function ToolMark({ id, fallback: Fallback }) {
  const mark = MARKS[id];
  if (!mark) return <Fallback className="tw-mark" size={26} strokeWidth={1.5} aria-hidden="true" />;
  return <svg className="tw-mark" width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
    <path className="tw-mark-fill" d={mark.shape} />
    <path d={mark.bare ? mark.line : `${mark.shape}${mark.line || ""}`} />
    {mark.dots && <path d={mark.dots} strokeWidth="2.6" />}
  </svg>;
}

// ---------- 渐变和影子 ----------

// 以圆心为中心的渐变：每一档写半径、颜色、透明度。颜色写 null 的用这一格的工具色。
const Rings = ({ id, r, stops }) => <radialGradient id={id} cx="0" cy="0" r={r} gradientUnits="userSpaceOnUse">{stops.map(([from, color, alpha]) => <stop key={from} offset={from / r} style={{ stopColor: color || "var(--tw-from)", stopOpacity: alpha }} />)}</radialGradient>;
// 从左上照到右下的高光。
const Light = ({ id, r, stops }) => <linearGradient id={id} x1={-r * 0.62} y1={-r * 0.78} x2={r * 0.62} y2={r * 0.78} gradientUnits="userSpaceOnUse">{stops.map(([offset, alpha]) => <stop key={offset} offset={offset} stopColor="#fff" stopOpacity={alpha} />)}</linearGradient>;
// 影子只落在玻璃外面，不弄脏玻璃（按 sRGB 模糊：默认的线性色会把深蓝砍成一道灰边）；圆心里留一点，看得出是镂空的。
// 那块不上色的方框是给 WebKit 的：它给遮罩算范围时不管模糊，没有方框影子会被齐边切掉。
// thin：影子落在这一块上时淡掉大半，下面表圈上刻的字才看得清。
const Shade = ({ id, d, dy, blur, hole, thin }) => <>
  <defs>
    <mask id={`${id}-out`} maskUnits="userSpaceOnUse" x="-400" y="-400" width="800" height="800"><rect x="-400" y="-400" width="800" height="800" fill="#fff" /><path d={d} fill="#000" fillRule="evenodd" />{hole && <circle r={hole} fill="#555" />}{thin && <path d={thin} fill="#000" fillOpacity="0.7" fillRule="evenodd" />}</mask>
    <filter id={`${id}-far`} x="-30%" y="-30%" width="160%" height="160%" colorInterpolationFilters="sRGB"><feGaussianBlur stdDeviation={blur} /></filter>
    <filter id={`${id}-near`} x="-20%" y="-20%" width="140%" height="140%" colorInterpolationFilters="sRGB"><feGaussianBlur stdDeviation="1.6" /></filter>
  </defs>
  <g className="tw-shade" mask={`url(#${id}-out)`}><rect x="-400" y="-400" width="800" height="800" fill="none" /><path d={d} fillRule="evenodd" filter={`url(#${id}-far)`} transform={`translate(0 ${dy})`} /><path d={d} fillRule="evenodd" filter={`url(#${id}-near)`} transform="translate(0 1)" opacity="0.45" /></g>
</>;

// ---------- 第一圈 ----------

// 十格按键：平时白玻璃；选中的一格提亮、带一层工具色，凹槽里亮一段同色的光。都画好放着，只换透明度。
const Keys = React.memo(function Keys({ ids, picked }) {
  const step = 360 / ids.length;
  return ids.map((id, i) => {
    const d = key(i, step), from = point(GROOVE, i * step - 16), to = point(GROOVE, i * step + 16), line = arcLine(GROOVE, i * step - 16, i * step + 16);
    return <g key={id} className={`tw-c-${id}`}>
      <path className="tw-key" d={d} />
      <g className={`tw-lit${i === picked ? " is-on" : ""}`}>
        <defs>
          <Rings id={`tw-key-${id}`} r={160} stops={[[89, null, 0.05], [128, null, 0.11], [160, null, 0.27]]} />
          <linearGradient id={`tw-ray-${id}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} gradientUnits="userSpaceOnUse">{[[0, 0], [0.3, 1], [0.7, 1], [1, 0]].map(([offset, alpha]) => <stop key={offset} offset={offset} style={{ stopColor: "var(--tw-from)", stopOpacity: alpha }} />)}</linearGradient>
        </defs>
        <path d={d} fill="#fff" fillOpacity="0.8" /><path d={d} fill={`url(#tw-key-${id})`} /><path className="tw-edge" d={d} />
        <path d={line} fill="none" stroke={`url(#tw-ray-${id})`} strokeWidth="5" opacity="0.5" filter="url(#tw-glow)" /><path d={line} fill="none" stroke={`url(#tw-ray-${id})`} strokeWidth="1.6" />
      </g>
    </g>;
  });
});

// 不随指到谁而变的部分：影子、玻璃底色、高光、凹槽、凸耳上的小横条。
const Body = React.memo(() => <>
  <Shade id="tw-dial" d={DIAL} dy={14} blur={16} hole={SIZE.hole} />
  <defs>
    <Rings id="tw-base" r={187} stops={[[84, "#fff", 0.5], [89, "#dfe7f6", 0.5], [124, "#d3ddf0", 0.52], [160, "#cbd7ec", 0.56], [164, "#c3d0e8", 0.6], [166, "#eef3fc", 0.78], [176, "#f5f8fe", 0.76], [187, "#fff", 0.6]]} />
    <Light id="tw-rim" r={183} stops={[[0, 1], [0.34, 0.5], [0.62, 0.42], [1, 0.95]]} />
    <Light id="tw-sheen" r={183} stops={[[0, 0.45], [0.42, 0], [1, 0.1]]} />
    <linearGradient id="tw-face" x1="0" y1={-160} x2="0" y2={160} gradientUnits="userSpaceOnUse"><stop stopColor="#fff" stopOpacity="0.78" /><stop offset="0.5" stopColor="#f8faff" stopOpacity="0.64" /><stop offset="1" stopColor="#f1f5fd" stopOpacity="0.58" /></linearGradient>
    <filter id="tw-glow" x="-60%" y="-60%" width="220%" height="220%" colorInterpolationFilters="sRGB"><feGaussianBlur stdDeviation="2.6" /></filter>
  </defs>
  <path className="tw-veil" d={DIAL} fillRule="evenodd" />
  <path d={DIAL} fill="url(#tw-base)" fillRule="evenodd" /><path d={DIAL} fill="url(#tw-sheen)" fillRule="evenodd" />
  <path className="tw-outline" d={dialPath(-0.3)} /><path d={dialPath(0.8)} fill="none" stroke="url(#tw-rim)" strokeWidth="1.3" />
  <circle className="tw-groove" r={GROOVE} /><circle className="tw-groove-lip" r="166" />
  {LUGS.map(a => <rect key={a} className="tw-lug" x="-8" y="-0.9" width="16" height="1.8" rx="0.9" transform={`translate(${at(180.5, a)}) rotate(${a})`} />)}
</>);

// ids 工具顺序；picked 指到第几个；text 刻在表圈上的读数；still：正在翻页，字只换不重新淡入。
export function Dial({ ids, picked, text, still }) {
  const on = picked >= 0, axis = on ? (picked * 360) / ids.length : 0, low = on && norm(axis + 90) > 180.001, span = on ? textSpan(text) : 27; // 下半圈的字反过来刻，读着是正的
  return <>
    <svg className={`tw-full${on ? ` tw-c-${ids[picked]}` : ""}`} viewBox={BOX} aria-hidden="true">
      <Body />
      {TICKS.map(a => { const off = Math.abs(delta(a, axis)), big = a % (360 / ids.length) === 0; return <path key={a} className={`tw-tick${big ? " is-big" : ""}${off < span ? " is-gone" : on && off < span + 7 ? " is-lit" : ""}`} d={`M${at(big ? 169.5 : 172, a)}L${at(175.5, a)}`} />; })}
      <Keys ids={ids} picked={picked} />
      <path id="tw-arc-up" d={arcLine(168.7, -90, 90)} fill="none" /><path id="tw-arc-down" d={arcLine(176.4, 270, 90)} fill="none" />
      <g key={`${picked}-${still ? "" : text}`} transform={`rotate(${low ? axis - 180 : delta(axis, 0)})`}><text className={`tw-read${on ? "" : " is-idle"}`} textAnchor="middle"><textPath href={low ? "#tw-arc-down" : "#tw-arc-up"} startOffset="50%">{text}</textPath></text></g>
    </svg>
    <i className="tw-flow" aria-hidden="true" />
  </>;
}

// ---------- 第二圈 ----------

// 高亮块：第一次亮起直接到位，之后才顺着滑过去。
function Thumb({ fan, picked, armed }) {
  const was = useRef({ item: -1, angle: 0, slide: false }), now = was.current;
  if (now.item !== picked) { now.slide = now.item >= 0; now.item = picked; }
  if (picked >= 0) now.angle = fan.angles[picked]; // 每次都算：数据读回来条目变多，同一条的位置也会挪
  const half = fan.step / 2 - ((5 / 237) * 180) / Math.PI, d = blockPath(SIZE.fanIn + 5, SIZE.fanOuter - 5, -half, half, 7);
  return <g className={`tw-thumb${picked >= 0 ? " is-on" : ""}${now.slide ? " is-slide" : ""}${armed ? " is-armed" : ""}`} style={{ transform: `rotate(${now.angle}deg)` }}>
    <defs><Rings id="tw-thumb-tint" r={SIZE.fanOuter} stops={[[SIZE.fanIn, null, 0.05], [SIZE.fanOuter, null, 0.21]]} /></defs>
    <path d={d} fill="#fff" fillOpacity="0.8" /><path d={d} fill="url(#tw-thumb-tint)" /><path className="tw-edge" d={d} />
  </g>;
}

// swing 是从上一个工具顺着环滑过来的角度；第一次展开是 null，原地张开。bar 是能翻的时候刻在外沿的滚动条。
export function Fan({ id, fan, picked, armed, swing, bar }) {
  const d = fanPath(fan), { fanIn, fanOuter } = SIZE, mark = Math.min(9, fan.half - 5);
  return <svg className={`tw-full tw-slab tw-c-${id}${swing === null ? "" : " is-swing"}`} viewBox={BOX} aria-hidden="true" style={{ "--swing": `${swing || 0}deg` }}>
    <Shade id="tw-fan" d={d} dy={12} blur={15} thin={DIAL} />
    <defs>
      <Rings id="tw-fan-base" r={fanOuter} stops={[[fanIn, "#fff", 0.5], [fanIn + 10, "#f1f5fd", 0.74], [fanOuter - 10, "#f1f5fd", 0.74], [fanOuter - 5, "#f4f7fe", 0.44], [fanOuter, "#fff", 0.46]]} />
      <Light id="tw-fan-rim" r={fanOuter} stops={[[0, 1], [0.4, 0.5], [0.62, 0.5], [1, 0.95]]} />
    </defs>
    <path className="tw-veil" d={d} /><path className="tw-fan-face" d={d} fill="url(#tw-fan-base)" /><path className="tw-outline" d={d} />
    <path d={blockPath(fanIn + 0.7, fanOuter - 0.7, fan.axis - fan.half + 0.18, fan.axis + fan.half - 0.18, 10.3)} fill="none" stroke="url(#tw-fan-rim)" strokeWidth="1.3" />
    {Array.from({ length: fan.count - 1 }, (_, i) => { const a = fan.axis + fan.turn * (i + 1 - fan.count / 2) * fan.step; return <path key={i} className={`tw-rule${picked === i || picked === i + 1 ? " is-off" : ""}`} d={`M${at(fanIn + 20, a)}L${at(fanOuter - 20, a)}`} />; })}
    {bar && <><path className="tw-bar" d={arcLine(BAR, fan.axis - bar.half, fan.axis + bar.half)} /><path className="tw-bar-at" d={arcLine(BAR, -bar.size / 2, bar.size / 2)} style={{ transform: `rotate(${bar.angle}deg)` }} /></>}
    <path className="tw-root-mark" d={arcLine(fanIn + 0.6, fan.axis - mark, fan.axis + mark)} />
    <Thumb fan={fan} picked={picked} armed={armed} />
  </svg>;
}
