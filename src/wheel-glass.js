// 轮盘的玻璃（#236）：网页的 backdrop-filter 糊不到别的应用的窗口，所以由桌面外壳在网页下面垫系统玻璃。
// 形状在这里算好发过去，外壳只照着铺：以后改样子只发网页，不用重装桌面应用。
import { SIZE, dialPath, fanPath } from "./tool-wheel.js";

// 把路径变成一圈一圈的点（每 2.5px 一个，圆角上的误差不到 0.1px），坐标相对 half 见方的左上角。
const seen = new Map();
export function outline(d, half) {
  const id = `${half}|${d}`;
  if (!seen.has(id)) {
    if (seen.size > 80) seen.clear();
    seen.set(id, d.split(/(?=M)/).map(part => {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", part);
      const total = path.getTotalLength(), count = Math.ceil(total / 2.5);
      return Array.from({ length: count }, (_, i) => path.getPointAtLength((i * total) / count)).flatMap(p => [Math.round((p.x + half) * 100) / 100, Math.round((p.y + half) * 100) / 100]);
    }));
  }
  return seen.get(id);
}

const ring = (id, frame, half, d) => ({ id, box: [frame.x - half, frame.y - half, half * 2, half * 2], corner: half, outline: outline(d, half) });
// 要垫玻璃的几块。key 变了外壳才放一次出场动画：第一次展开从 0.975 倍张开，换工具时从 turn 度滑过来，和 tool-wheel.css 里网页那一层同一套。
export function glassParts({ frame, fan, tool, swing, card }) {
  return [
    ring("dial", frame, SIZE.lug, dialPath()),
    ...(fan ? [{ ...ring("fan", frame, SIZE.fanOuter, fanPath(fan)), key: String(tool), enter: frame.still ? {} : swing === null ? { scale: 0.975 } : { turn: swing } }] : []),
    ...(card ? [{ id: "card", key: "card", box: [card.left, card.top, card.width, card.height], corner: 12 }] : []),
  ];
}
