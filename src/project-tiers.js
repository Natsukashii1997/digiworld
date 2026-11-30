// 项目空间分两层（#134，2026-11-29 常浩定）：产品项目用卡带，支撑体系（能力 / 底座）用横条；
// 冻结的仍在各自一层里，排在在做的后面；名册写了 parent 的附属件不单列，挂在所属项目下。
export const FROZEN = "冻结";
export const SUPPORT_TYPES = ["capability", "infrastructure"];
export const TYPE_LABEL = { capability: "能力", infrastructure: "底座" };

export const isFrozen = (item) => item?.category === FROZEN;

// 返回 { products, support, order }：products / support 是 [{ item, children }]，order 是键盘左右切换用的可见顺序。
export function tierItems(items = []) {
  const ids = new Set(items.map((i) => i.id));
  const attached = (i) => i.parent && i.parent !== i.id && ids.has(i.parent);
  const kids = new Map();
  for (const i of items) if (attached(i)) kids.set(i.parent, [...(kids.get(i.parent) || []), i]);
  // 各层「在做的在前、冻结的在后」，层内保持名册原顺序。
  const live = (slots) => [...slots.filter((s) => !isFrozen(s.item)), ...slots.filter((s) => isFrozen(s.item))];
  const top = items.filter((i) => !attached(i)).map((item) => ({ item, children: kids.get(item.id) || [] }));
  const support = live(top.filter((s) => SUPPORT_TYPES.includes(s.item.type)));
  const products = top.filter((s) => !SUPPORT_TYPES.includes(s.item.type));
  // 只挂一层。挂靠成环或挂在附属件下面的，顶层找不到：退回单列成产品卡，不让项目消失，也照样按冻结排序。
  const placed = new Set([...products, ...support].flatMap((s) => [s.item.id, ...s.children.map((c) => c.id)]));
  for (const item of items) if (!placed.has(item.id)) products.push({ item, children: [] });
  const sorted = live(products);
  const order = [...sorted, ...support].flatMap((s) => [s.item, ...s.children]);
  return { products: sorted, support, order };
}

// 项目名按「英文在前、中文在后」统一（2026-11-29 定）：卡带上英文占第一行、中文占第二行，不在 6 列里截断。
// 不是这种格式的名字原样返回 null，由卡带按旧样子一行显示。
export function splitName(name = "") {
  const m = /^([\x20-\x7E]*[A-Za-z][\x20-\x7E]*?)\s+([^\x00-\x7F].*)$/.exec(String(name).trim());
  return m ? { en: m[1].trim(), zh: m[2].trim() } : null;
}
