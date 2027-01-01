// 轮盘上点下去做的事（#232、#240）：写入都走现有接口；认网页、取选中的字、贴回、开窗口交给外壳。
// 返回 { gone } 表示轮盘已经收起；{ aside, work } 表示先收起、在鼠标旁说一声 aside，work 办完了再说结果；
// 否则返回要在详情卡上说的话（ok 成功、bad 没成），以及过多久自动收起（close，毫秒）、要重读哪几份数据（refresh）。
import { firstLine } from "./clipboard-transfer.js";
import { calledOf } from "./wheel-organizer.js";

export const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };

const READ = 1800, DONE = 900; // 要人看完再动手的提示停留久一点
// 收藏插件认得的两个网站（browser-extension/collection）：在作品页上替你按插件的按钮，正文和图一起收
export const hasPlugin = url => /^https:\/\/((www|m)\.xiaohongshu\.com|www\.douyin\.com)\//i.test(url || "");
export const GET_ONLY = "Get 笔记目前只支持小红书和抖音。";

export function createRunner({ shell, wheel, clipboard, overlay, native, request, transfer, collectDesign, sorting, browser = globalThis }) {
  const open = async (page, detail) => {
    if (shell) { await wheel("open", { page, detail }); return { gone: true }; }
    browser.location.hash = page;
    browser.location.reload();
    return { gone: true };
  };
  const pasted = reply => {
    if (!reply?.ok) throw Error("没放进剪贴板，这条可能已经被清掉了。");
    return reply.pasted ? { gone: true } : { ok: "已复制，到输入框按 ⌘V", close: READ };
  };
  // 提示词的使用记录：贴回之后再记，记不上不影响已经贴回去的内容。别处刚改过工作区时重读一次修订号再记。
  const record = async use => {
    const entry = { id: browser.crypto.randomUUID(), kind: "use", usedAt: new Date().toISOString(), ...use };
    for (let left = 2; left > 0; left--) {
      const { revision } = await request("/workspace");
      try { return await request("/asset-activity", { ...entry, expectedRevision: revision }); }
      catch (error) { if (!error.revisionConflict || left === 1) throw error; }
    }
  };
  // 要离开轮盘才能做的（选区域、系统授权）：先收起，再去做。
  const leave = async (on, work) => { if (on) await wheel("close"); return work(); };
  // 插件把进度写在按钮上：「已」开头是收好了，「正在」是还没收完，其余是没收成的原因
  const press = async mode => {
    const { text } = await wheel("press", { mode });
    if (/^正在/.test(text || "")) return "还在收藏，结果看网页右下角";
    if (!/^已/.test(text || "")) throw Error(text || "没收藏成，看一下网页右下角的提示。");
    return text;
  };

  const RUN = {
    async paste({ text, use }) {
      const reply = shell ? await wheel("paste", { text }) : (await browser.navigator.clipboard.writeText(text), { ok: true });
      const result = pasted(reply);
      if (use) void record(use).catch(() => {}); // 不等它：等的时候再呼出，点条目会没反应
      return result;
    },
    async clip({ id }) { return pasted(await wheel("pasteClip", { id })); },
    async collect() {
      const { url } = await wheel("page");
      return { aside: `正在采集 ${hostOf(url)}，大约 20 秒`, work: async () => `已存进 Design 资产：${await collectDesign(url)}` };
    },
    async keep({ mode }) {
      const { url, title } = await wheel("page");
      if (hasPlugin(url)) return { aside: mode === "get" ? "正在收藏，存好交给 Get 笔记…" : "正在收藏…", work: () => press(mode) };
      if (mode === "get") throw Error(GET_ONLY);
      const { message } = await transfer("collection", url, title);
      return { ok: message, close: DONE, refresh: ["collection"] };
    },
    async feishu() { await wheel("feishu"); return { gone: true }; },
    async slip() { await wheel("slip"); return { gone: true }; },
    // 选中的字要等轮盘收起、键盘回到原应用才读得到：外壳收起轮盘再读
    async text() { return { aside: "", work: async () => { const { text } = await wheel("text"); await transfer("note", text); return `已存进随手记：${firstLine(text, 16)}`; } }; },
    async translate({ replace }) { await wheel("translate", { replace }); return { gone: true }; },
    async page({ page, detail }) { return open(page, detail); },
    // 文件整理（#258）：点一下就办到底，中间不再问。没给 folder 就是访达眼前那个文件夹
    async tidy({ folder, executor }) {
      const at = folder || (await wheel("finder")).folder;
      return { aside: `开始整理${calledOf(at)}，好了叫你`, work: () => sorting.tidy({ folder: at, executor }), refresh: ["organizer"], stay: true };
    },
    async undo({ run, folder }) { return { aside: `正在把${calledOf(folder)}放回原样，好了叫你`, work: () => sorting.undo({ run, folder }), refresh: ["organizer"], stay: true }; },
    async stop() { return sorting.stop() ? { ok: "停下了，文件没动过" } : { bad: "已经在动文件，停不下来。做完可以撤销" }; },
    async disk({ clean }) { await wheel("diskslim", clean ? { clean } : {}); return { gone: true }; },
    async pin() { await wheel("pin"); return { gone: true }; },
    async clipboard({ action, leave: away, done }) {
      await leave(away, () => clipboard(action));
      return away ? { gone: true } : { ok: done, refresh: ["clips"] };
    },
    async overlay({ action, leave: away, done }) {
      await leave(away, () => overlay(action));
      return away ? { gone: true } : { ok: done, refresh: ["overlay"] };
    },
    async native({ action, leave: away, done }) {
      await leave(away, () => native(action));
      return away ? { gone: true } : { ok: done, refresh: ["native"] };
    },
    async executor({ value, done }) {
      await request("/ai-settings", { executor: value });
      return { ok: done, refresh: ["ai", "organizer"] };
    },
  };
  return async run => {
    try { return await RUN[run.type](run); }
    catch (error) { return { bad: error?.message || "没成功，请重试。" }; }
  };
}
