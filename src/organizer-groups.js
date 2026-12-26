// 「下载」方案的分组（#253）：几百个文件按去处一组一组看，整组点头。只排列，不改方案。整理页和工具轮盘共用。
export const EXECUTOR = { claude: "Claude", codex: "Codex" };
export const TAG_LOOK = { 绿色: ["green", "最新版"], 灰色: ["gray", "可以清"], 蓝色: ["blue", "截屏"], 紫色: ["purple", "AI 聊天"], 黄色: ["yellow", "没把握"] };

const kindOf = item => item.clear ? "clear" : item.filed ? "filed" : item.isNew ? "new" : item.folder ? "folder" : item.changed ? "stay" : "none";
const ORDER = ["folder", "new", "clear", "filed", "stay", "none"];
const TITLE = { clear: "可以清的，标灰留在「下载」", filed: "以前归好的，换一下颜色", stay: "留在原处，只改名字或颜色", none: "没找到合适的地方，先不动" };
const HINT = { new: "分类表里没有，勾上才会新建", clear: "旧版或一模一样的。之后在磁盘清理里点一下，全部进废纸篓", none: "想放哪就在里面填文件夹" };

/** 建议新建的先不勾：新开一类要人点头。 */
export const startItems = items => items.map(item => ({ ...item, home: item.folder, kind: kindOf(item), ...(item.isNew && { off: true }) }));
/** 没改过的名字原样交回去；改过的去掉首尾空白。 */
export const nameOf = item => item.name === item.from.split("/").pop() ? item.name : item.name.trim();
/** 真正会执行的：要改颜色的、有去处的、改了名的。清空去处又没别的可做，就不算。 */
export const isActive = item => !item.off && (Boolean(item.marks) || Boolean(item.folder.trim()) || nameOf(item) !== item.from.split("/").pop());

export function groupItems(items) {
  const groups = new Map();
  for (const item of items) {
    const key = ["folder", "new"].includes(item.kind) ? `${item.kind}:${item.home}` : item.kind;
    if (!groups.has(key)) groups.set(key, { key, kind: item.kind, title: item.kind === "new" ? `建议新建「${item.home}」` : item.kind === "folder" ? item.home : TITLE[item.kind], hint: HINT[item.kind] || "", items: [] });
    groups.get(key).items.push(item);
  }
  return [...groups.values()].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.items.length - a.items.length);
}
/** 换了文件夹没有：以前归好的，可能只换颜色没挪，也可能从分类文件夹挪回来标灰。只看 folder 有没有值会写错去向。 */
export const shifted = step => (step.from.includes("/") ? step.from.slice(0, step.from.lastIndexOf("/")) : "").normalize("NFC") !== (step.folder || "").normalize("NFC");
/** 整理记录按结果分组（#258）：归进哪个文件夹、标灰、留在原处、没动成。轮盘上点一下就整理完，结果全靠这里看。 */
export function groupSteps({ steps, created = [], left = [], lost = [], undoneAt }) {
  const groups = new Map(), put = (key, rank, title, step) => { if (!groups.has(key)) groups.set(key, { key, rank, title, steps: [] }); groups.get(key).steps.push(step); };
  for (const step of steps) {
    if (step.state === "moved" && step.folder && shifted(step)) put(`in:${step.folder}`, 0, `${step.folder}${created.includes(step.folder) ? "（新建）" : ""}`, step);
    else if (step.state === "moved" && shifted(step)) put("out", 1, "旧版，从分类里挪回来标灰，等清理", { ...step, to: step.name });
    else if (step.state === "moved") step.tags?.includes("灰色") ? put("clear", 1, "标灰留在原处，等清理", step) : put("here", 2, "留在原处，只改名字或颜色", step);
    else if (step.state === "waiting") put("unsure", 3, "结果不明，点撤销会再找一次", step);
    else if (step.state === "undone") put("back", 4, "已放回原处", step);
    else if (step.state === "gone") put("gone", 5, "标灰以后已经清理掉", step);
    else put("still", 6, "没动成", step);
  }
  if (!undoneAt) for (const [names, key, rank, title] of [[left, "left", 7, "没找到合适的地方，留在原处"], [lost, "lost", 8, "AI 没答上来，下次整理再问"]]) for (const name of names) put(key, rank, title, { from: name, folder: "", name });
  return [...groups.values()].sort((a, b) => a.rank - b.rank || b.steps.length - a.steps.length);
}
const SKIPPED = [["hidden", "隐藏文件"], ["secret", "密钥或密码类文件"], ["unfinished", "没下载完的文件"], ["special", "快捷方式等特殊文件"], ["over", "超出一次 200 个上限的文件"]];
export const skippedText = skipped => SKIPPED.filter(([key]) => skipped[key]).map(([key, label]) => `${label} ${skipped[key]} 个`).join("，");
