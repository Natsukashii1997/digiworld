// 文件整理在轮盘上的一趟（#256）：读清单 → 点头发给 AI → 按去处看方案 → 执行 → 撤销，都在第二圈和旁边的详情卡上办完。
// 一趟要几分钟，轮盘中途会收起：走到哪记在这里，和轮盘开没开着无关，再呼出接着看。接口和整理页是同一套，不另走捷径。
import { EXECUTOR, groupItems, isActive, nameOf, skippedText, startItems } from "./organizer-groups.js";
import { waitJob } from "./tool-job.js";

// stage：idle 没在整理；scan 读清单；ready 等点头；plan 等 AI；review 看方案；apply 在执行；undo 在撤销。step 每走一步加一。
export const IDLE = { stage: "idle", step: 0, progress: "", scan: null, off: new Set(), examples: true, plan: null, handed: "" };
export const isRunning = sort => ["scan", "plan", "apply", "undo"].includes(sort.stage);
export const isWaiting = sort => ["ready", "review"].includes(sort.stage);

const baseOf = folder => folder.split("/").pop();
const called = folder => `「${baseOf(folder) === "Downloads" ? "下载" : baseOf(folder)}」`;
/** 发给 AI 的是哪些：截屏和旧版在本机就能认，不发。 */
export const sentOf = scan => scan.files.filter(file => !file.shot && !file.clear);
const pickedOf = ({ scan, off }) => scan.files.filter(file => !off.has(file.id));
const heldOf = (scan, hold) => scan.files.filter(file => file.hold === hold);
/** 以前改过的归类：这次没勾的文件不当例子发。 */
export const examplesOf = ({ scan, off }) => { const left = new Set(scan.files.filter(file => off.has(file.id)).map(file => file.name)); return (scan.examples || []).filter(one => !left.has(one.name)); };
export const activeOf = plan => plan.items.filter(isActive);

// 做完说的话。第二圈上就有「撤销上次整理」。
function doneText(done) {
  const failed = done.steps.length - done.moved - done.unsure;
  return `整理好了 ${done.moved} 个文件${done.cleared ? `，其中 ${done.cleared} 个标了灰，等「磁盘清理」来清` : ""}${failed ? `，${failed} 个没动，原因看文件整理页` : ""}${done.unsure ? `，${done.unsure} 个结果不明` : ""}。${done.warning || "不满意可以撤销。"}`;
}
const undoneText = done => done.canUndo ? { bad: `放回了 ${done.undone} 个，还有 ${done.moved + done.unsure} 个放不回去，原因看文件整理页。` } : { say: `已撤销，${done.undone} 个文件回到原位。${done.warning || ""}` };

// ---------- 一步一步走 ----------

const GUARD = 500; // 格子刚换了一批，手里那一下多半是冲着上一批点的，不算
const BIG = ["scan", "finder", "send", "apply", "undo", "stop", "drop"];

/** request 走本机接口；finder 问外壳访达开着哪个文件夹；changed 每次变化都叫；settled 是一步走完要说的话（open 是要不要在盘上也说）。 */
export function createSorting({ request, finder, changed = () => {}, settled = () => {}, every = 1000, guard = GUARD }) {
  let state = IDLE, turn = 0, job = "", wake = () => {}, since = 0;
  const put = patch => { state = { ...state, ...patch }; changed(state); };
  const move = patch => { since = Date.now(); put({ ...patch, step: state.step + 1 }); };
  const nap = ms => new Promise(done => { const timer = setTimeout(done, ms); wake = () => { clearTimeout(timer); done(); }; });
  const cancel = id => void request(`/organizer/jobs/${id}/cancel`, {}).catch(() => {});

  // work 给出下一步的样子（say 是要说的话）；没成就退回 back。清单、方案在服务那边已经没有了的，从头来。
  async function run(stage, back, work) {
    if (isRunning(state)) return;
    const mine = ++turn;
    move({ stage, progress: "" });
    // 慢的先拿编号再问结果；普通文件夹读得快，直接就是结果
    const wait = async started => {
      if (!started?.state) return started;
      if (mine !== turn) return cancel(started.id);
      job = started.id;
      return waitJob("organizer", started, { ask: request, every, sleep: nap, alive: () => mine === turn, onProgress: progress => { if (mine === turn) put({ progress }); } });
    };
    let next;
    try { next = await work(wait); }
    catch (error) { next = { ...([404, 410].includes(error?.status) ? IDLE : back), bad: error?.message || "没成功，请重试。" }; }
    if (mine !== turn) return; // 停下了
    job = "";
    const { say = "", bad = "", open = false, ...patch } = next;
    move(patch);
    settled({ text: bad || say, bad: Boolean(bad), open: open || Boolean(bad) });
  }

  const read = where => run("scan", IDLE, async wait => {
    const scan = await wait(await request("/organizer/scan", { folder: await where() }));
    if (!scan) return {};
    if (!scan.files.length && !scan.filed) return { ...IDLE, say: `${called(scan.folder)}里没有可以整理的文件。`, open: true };
    // 刚下载的、上次留在原处的先不动，要的话点一下就加进来
    return { ...IDLE, stage: "ready", scan, off: new Set(scan.files.filter(file => file.hold).map(file => file.id)), say: `${called(scan.folder)}看完了，呼出轮盘点头，再发给 AI` };
  });
  const send = executor => run("plan", { stage: "ready" }, async wait => {
    const { scan, examples } = state;
    const plan = await wait(await request("/organizer/plan", { scan: scan.id, executor, files: pickedOf(state).map(file => file.id), ...(scan.managed && { examples }) }));
    if (!plan) return {};
    const items = startItems(plan.items).map(item => ({ ...item, advised: item.name }));
    const count = items.filter(isActive).length;
    return { stage: "review", plan: { ...plan, items }, say: `方案好了${count ? `，要动 ${count} 个文件` : ""}，呼出轮盘看` };
  });
  const apply = () => run("apply", { stage: "review" }, async () => {
    const done = await request("/organizer/apply", { plan: state.plan.id, items: activeOf(state.plan).map(item => ({ id: item.id, folder: item.folder.trim(), name: nameOf(item) })) });
    return { ...IDLE, say: doneText(done), open: true };
  });
  const undo = id => run("undo", IDLE, async () => ({ ...IDLE, open: true, ...undoneText(await request("/organizer/undo", { run: id })) }));

  const flip = files => { const off = new Set(state.off), on = files.every(file => !off.has(file.id)); for (const file of files) if (on) off.add(file.id); else off.delete(file.id); put({ off }); };
  const edit = (match, patch) => put({ plan: { ...state.plan, items: state.plan.items.map(item => match(item) ? { ...item, ...patch(item) } : item) } });
  const reset = () => { turn++; job = ""; move(IDLE); };
  const ACT = {
    scan: ({ folder }) => read(async () => folder),
    finder: () => read(async () => (await finder()).folder),
    send: ({ executor }) => send(executor),
    apply, undo: ({ run: id }) => undo(id),
    stop() { if (job) cancel(job); const { stage } = state; turn++; job = ""; move(stage === "plan" ? { stage: "ready" } : IDLE); },
    drop() { if (state.stage === "review") move({ stage: "ready", plan: null }); else reset(); }, // 方案不要了还能回清单重问
    hold: ({ hold }) => flip(heldOf(state.scan, hold)),
    examples: () => put({ examples: !state.examples }),
    file: ({ id }) => flip(state.scan.files.filter(file => file.id === id)),
    group({ key }) { const ids = new Set(groupItems(state.plan.items).find(group => group.key === key).items.map(item => item.id)), on = state.plan.items.every(item => !ids.has(item.id) || !item.off); edit(item => ids.has(item.id), () => ({ off: on })); },
    pick: ({ id }) => edit(item => item.id === id, item => ({ off: !item.off })),
    folder: ({ id, folder }) => edit(item => item.id === id, () => ({ folder, off: false, changed: true })),
    name: ({ id }) => edit(item => item.id === id, item => ({ name: item.name === item.advised ? baseOf(item.from) : item.advised, changed: true })),
  };
  return {
    get state() { return state; },
    act(run) { if (BIG.includes(run.step) && Date.now() - since < guard) return undefined; return ACT[run.step](run); },
    wake: () => wake(), // 轮盘收着时网页会被系统放慢，一打开就马上问一次
    reset,
    /** 去整理页接着办：清单和方案一起带过去。盘上这份先留着，那边正忙没接住也不会丢；没有可带的返回 undefined。 */
    handOver() { if (!isWaiting(state)) return undefined; const { scan, off, examples, plan } = state; put({ handed: new Date().toISOString() }); return { scan, off: [...off], examples, plan }; },
    /** 带过去以后那边执行了，盘上这份就作废。runs 是整理记录，新的在前。 */
    catchUp(runs) { if (state.handed && isWaiting(state) && runs?.[0]?.at > state.handed) reset(); },
  };
}

// ---------- 第二圈摆什么 ----------

const LATER = "可以先收起轮盘，好了在鼠标旁边说一声";
const run = (step, more) => ({ type: "sort", step, ...more });
const KIND = { clear: "标灰", filed: "换颜色", stay: "只改名或颜色", none: "没处放" };
const HINT = { clear: "旧版或一模一样的，标灰留在「下载」，之后在「磁盘清理」清", filed: "以前归好的，出了新版本，换一下颜色", new: "分类表里没有，点一下才会新建" };

function readyItems(sort, who, executor) {
  const { scan, off } = sort, picked = pickedOf(sort), asked = picked.filter(file => !file.shot && !file.clear).length, past = examplesOf(sort).length;
  const hold = (id, name, why) => { const files = heldOf(scan, id), on = files.every(file => !off.has(file.id)); return files.length ? [{ id: `sort-${id}`, label: `${name} ${files.length} 个`, icon: on ? "ticked" : "blank", hint: on ? "算进来了，点一下先不动它们" : why, run: run("hold", { hold: id }) }] : []; };
  return [
    { id: "sort-send", label: asked ? `发给 ${who} · ${asked} 个` : picked.length || scan.filed ? "不用问 AI，出方案" : "没有要整理的", icon: "send", list: "send",
      hint: asked ? "点一下就发。之后先看方案，不会直接动文件" : picked.length || scan.filed ? "点一下看方案，不会直接动文件" : "都是先不动的。要整理就点旁边那格加进来", ...((picked.length > 0 || scan.filed > 0) && { run: run("send", { executor }) }) },
    ...hold("recent", "最近 7 天的", "刚下载的先不动，点一下也一起整理"),
    ...hold("left", "上次没动的", "上次留在原处的，点一下再看一遍"),
    ...(past ? [{ id: "sort-examples", label: `带上改过的 ${past} 条`, icon: sort.examples ? "ticked" : "blank", hint: sort.examples ? "点一下就不带" : "点一下带上", preview: { title: "你以前改过的归类", meta: "当例子一起发，文件名和去处都会发出去", text: examplesOf(sort).map(one => `${one.name} → ${one.folder}`).join("\n") }, run: run("examples") }] : []),
    { id: "sort-drop", label: "先不整理", icon: "close", hint: "文件没动过，什么都没发", run: run("drop") },
  ];
}

function reviewItems({ plan }) {
  const count = activeOf(plan).length;
  return [
    ...groupItems(plan.items).map(group => {
      const all = group.items.length, on = group.items.filter(item => !item.off).length, fixed = group.kind === "none";
      return { id: `sort-${group.key}`, label: `${KIND[group.kind] || group.items[0].home} · ${on === all || !on ? all : `${on}/${all}`}`, list: group.key, dim: !on,
        icon: fixed ? "nowhere" : on === all ? "folder-on" : on ? "folder-some" : group.kind === "new" ? "folder-new" : "folder-off",
        hint: fixed ? "要放哪，点文件名选" : on === all ? "点一下，这一组都不要" : group.kind === "new" && !on ? "点一下就新建这一类" : "点一下，这一组都要", ...(!fixed && { run: run("group", { key: group.key }) }) };
    }),
    { id: "sort-apply", pin: true, label: count ? `执行 ${count} 个` : "没有要动的", icon: "go", list: "apply", confirm: "再点一次执行", hint: count ? "要点两次才动文件，做完能撤销" : "一组都没选", ...(count && { run: run("apply") }) },
    { id: "sort-drop", pin: true, label: "不要这份", icon: "close", confirm: "再点一次丢掉", hint: "丢掉这份方案，回到清单。文件没动过", run: run("drop") },
  ];
}

/** 正在整理时第二圈摆的东西；没在整理返回 null，照平常那样摆。 */
export function sortItems(sort, data) {
  const who = EXECUTOR[data?.executor] || "AI", wait = (label, hint) => ({ id: "sort-wait", label, icon: "wait", hint, detail: LATER });
  switch (sort.stage) {
    case "scan": return [wait("正在看文件", sort.progress || "正在列出文件"), { id: "sort-stop", label: "停下", icon: "close", hint: "文件没动过，什么都没发", run: run("stop") }];
    case "ready": return readyItems(sort, who, data?.executor);
    case "plan": return [wait(`${who} 在归类`, sort.progress || "正在等回答"), { id: "sort-stop", label: "停下", icon: "close", hint: "回到清单。已经发出去的收不回，文件没动过", run: run("stop") }];
    case "review": return reviewItems(sort);
    case "apply": return [wait("正在整理", `${activeOf(sort.plan).length} 个文件，多的话要等几十秒`)];
    case "undo": return [wait("正在放回", "一个个放回原位，多的话要等几十秒")];
    default: return null;
  }
}
/** 刻在表圈上的读数。 */
export const sortText = sort => ({ scan: "正在看文件", ready: "等你点头", plan: "AI 正在归类", review: "方案好了", apply: "正在整理", undo: "正在放回" })[sort.stage] || "";

// ---------- 详情卡上的说明 ----------

/** 发之前写清楚：发什么、不发什么。 */
export function sendFacts(sort, who) {
  const { scan, off } = sort, past = scan.managed && sort.examples ? examplesOf(sort).length : 0, picked = scan.files.filter(file => !off.has(file.id)), count = key => picked.filter(file => file[key]).length, asked = picked.filter(file => !file.shot && !file.clear).length, skipped = skippedText(scan.skipped || {});
  return [
    ...(asked ? [scan.managed ? `${asked} 个发给 ${who}：名字、大小、日期和开头最多 300 字，加上分类表。图片先在这台电脑上认字，图片不发。` : `${asked} 个发给 ${who}：名字、大小、日期和开头的字，加上这个文件夹和里面子文件夹的名字。`] : []),
    ...(asked && past ? [`带上你以前改过的归类 ${past} 条当例子：文件名和去处。`] : []),
    ...(count("shot") ? [`${count("shot")} 个截屏直接进「截屏」，不发。`] : []),
    ...(count("clear") ? [`${count("clear")} 个旧版或一模一样的，标灰留在原处，不发。`] : []),
    ...(scan.waiting ? [`另有 ${scan.waiting} 个以前标了灰还没清的，这次不看。`] : []),
    ...(skipped ? [`跳过：${skipped}。`] : []),
  ];
}
/** 执行之前写清楚：归到哪、新建什么、标灰几个。 */
export function applyFacts({ plan, scan }, who) {
  const active = activeOf(plan), moved = active.filter(item => item.folder && !item.filed), places = new Set(moved.map(item => item.folder)), fresh = [...places].filter(name => !scan.folders.includes(name));
  const gray = active.filter(item => item.clear && !item.folder).length, tint = active.filter(item => item.filed && !(item.clear && !item.folder)).length, stay = active.length - moved.length - gray - tint, still = plan.items.length - active.length;
  return [
    ...(moved.length ? [`${moved.length} 个归进 ${places.size} 个文件夹。`] : []),
    ...(fresh.length ? [`新建文件夹：${fresh.map(name => `「${name}」`).join("")}。`] : []),
    ...(gray ? [`${gray} 个标灰，留在「下载」等清理。`] : []),
    ...(tint ? [`${tint} 个以前归好的，换一下颜色。`] : []),
    ...(stay ? [`${stay} 个留在原处，只改名字或颜色。`] : []),
    ...(still ? [`${still} 个不动。`] : []),
    ...(plan.lost ? [`${plan.lost} 个 ${who} 没答上来，这次先不动，下次再问。`] : []),
  ];
}
/** 换去处能选的：分类表（或现有的子文件夹），加上这份方案里建议新建的。 */
export const placesOf = ({ plan, scan }) => [...new Set([...(plan.folders || scan.folders), ...plan.items.filter(item => !item.filed).map(item => item.home)])].filter(Boolean);
export const groupOf = ({ plan }, key) => groupItems(plan.items).find(group => group.key === key);
export { HINT as GROUP_HINT };
