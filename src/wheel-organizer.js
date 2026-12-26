// 文件整理在轮盘上（#258）：点一下就读文件、归类、挪好，中间不再问；做完说一声，去整理页看结果，不满意整个撤销。
// 一趟要几分钟，轮盘早就收起了：走到哪记在这里，再呼出看得到进度。接口和整理页是同一套，不另走捷径。
import { isActive, nameOf, shifted } from "./organizer-groups.js";
import { waitJob } from "./tool-job.js";

// stage：空的是没在整理；read 读文件；ask 等 AI；move 在挪；back 在放回。
export const IDLE = { stage: "", name: "", progress: "" };
const DOING = { read: "正在读文件", ask: "正在归类", move: "正在整理", back: "正在放回" };

export const calledOf = folder => { const base = folder.split("/").pop(); return `「${base === "Downloads" ? "下载" : base}」`; };
const moved = done => done.steps.filter(step => step.state === "moved");
/** 归进了哪些文件夹，多的在前。 */
export function placesOf(run) {
  const count = new Map();
  for (const step of run.steps) if (step.folder && shifted(step) && ["moved", "waiting"].includes(step.state)) count.set(step.folder, (count.get(step.folder) || 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]);
}

const overText = count => (count ? `一次最多 200 个，还有 ${count} 个没看` : "");
function doneText(done, name) {
  const filed = moved(done).filter(step => step.folder && shifted(step)).length, places = placesOf(done).length, failed = done.steps.length - done.moved - done.unsure;
  const parts = [filed && `${filed} 个归进 ${places} 个文件夹`, done.cleared && `${done.cleared} 个标灰等清理`, failed && `${failed} 个没动成`, done.unsure && `${done.unsure} 个结果不明`, done.lost?.length && `${done.lost.length} 个 AI 没答上来，下次再问`, overText(done.over)].filter(Boolean);
  return `${name}${done.moved ? "整理好了" : "没整理成"}：${parts.join("，") || `${done.moved} 个改了名字或颜色`}。${done.warning || ""}`;
}
const undoneText = done => done.canUndo ? { bad: true, text: `放回了 ${done.undone} 个，还有 ${done.moved + done.unsure} 个放不回去，原因看整理记录。`, run: done.id } : { text: `已撤销，${done.undone} 个文件回到原位。${done.warning || ""}` };

/** request 走本机接口；changed 每次变化都叫。tidy、undo 做完给出要说的话（run 是整理记录的编号），中途停下的给 null。 */
export function createSorting({ request, changed = () => {}, every = 1000 }) {
  let state = IDLE, turn = 0, job = "", wake = () => {};
  const put = patch => { state = { ...state, ...patch }; changed(state); };
  const sleep = ms => new Promise(done => { const timer = setTimeout(done, ms); wake = () => { clearTimeout(timer); done(); }; });
  const cancel = id => void request(`/organizer/jobs/${id}/cancel`, {}).catch(() => {});

  async function busy(stage, name, work) {
    if (state.stage) throw Error(`${state.name}${DOING[state.stage]}，好了会叫你。`);
    const mine = ++turn, alive = () => mine === turn;
    put({ stage, name, progress: "" });
    // 慢的先拿编号再问结果；普通文件夹读得快，直接就是结果
    const wait = async started => {
      if (!started?.state) return started;
      if (!alive()) return cancel(started.id);
      job = started.id;
      return waitJob("organizer", started, { ask: request, every, sleep, alive, onProgress: progress => { if (alive()) put({ progress }); } });
    };
    try { return await work(wait, alive); }
    catch (error) { if (!alive()) return null; throw error; } // 停下以后才报的错，是停下引起的
    finally { if (alive()) { job = ""; put(IDLE); } }
  }

  return {
    get state() { return state; },
    tidy: ({ folder, executor }) => busy("read", calledOf(folder), async (wait, alive) => {
      const scan = await wait(await request("/organizer/scan", { folder }));
      if (!alive()) return null;
      // 刚下载的、上次留在原处的不动；要动它们，去整理页勾上
      const name = calledOf(scan.folder), files = scan.files.filter(file => !file.hold), recent = scan.files.filter(file => file.hold === "recent").length;
      if (!files.length && !scan.filed) return { text: `${name}里没有要整理的文件${recent ? `，最近 7 天下载的 ${recent} 个先不动` : ""}。` };
      put({ stage: "ask", name, progress: "" });
      const plan = await wait(await request("/organizer/plan", { scan: scan.id, executor, files: files.map(file => file.id) }));
      if (!alive()) return null;
      const items = plan.items.filter(isActive);
      if (!items.length) return { text: `${name}看完了，没有要动的文件${plan.lost ? `，${plan.lost} 个 AI 没答上来，下次再问` : ""}${scan.skipped?.over ? `，${overText(scan.skipped.over)}` : ""}。` };
      put({ stage: "move", progress: "" });
      const done = await wait(await request("/organizer/apply", { plan: plan.id, later: true, items: items.map(item => ({ id: item.id, folder: item.folder.trim(), name: nameOf(item) })) }));
      return { bad: !done.moved, text: doneText(done, name), run: done.id };
    }),
    undo: ({ run, folder }) => busy("back", calledOf(folder), async wait => undoneText(await wait(await request("/organizer/undo", { run, later: true })))),
    /** 只有还没动文件时能停。 */
    stop() { if (!["read", "ask"].includes(state.stage)) return false; if (job) cancel(job); turn++; job = ""; put(IDLE); return true; },
    wake: () => wake(), // 轮盘一打开就马上问一次进度
  };
}

/** 正在整理时第二圈摆的东西；没在整理返回 null，照平常那样摆。 */
export function sortItems({ stage, name, progress }) {
  if (!stage) return null;
  return [{ id: "sort-wait", label: DOING[stage], icon: "wait", hint: `${name}${progress || DOING[stage]}`, detail: "好了在鼠标旁边叫你" },
    ...(["read", "ask"].includes(stage) ? [{ id: "sort-stop", label: "停下", icon: "close", hint: "文件还没动过", run: { type: "stop" } }] : [])];
}
/** 刻在表圈上的读数。 */
export const sortText = ({ stage }) => DOING[stage] || "";
