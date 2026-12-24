// 轮盘上点下去做的事（#232）：写入都走现有接口，贴回、读剪贴板、开窗口交给外壳。
// 返回 { gone } 表示轮盘已经收起；否则返回要在详情卡上说的话（ok 成功、bad 没成），以及过多久自动收起（close，毫秒）、要重读哪几份数据（refresh）。

export const isLink = text => /^https?:\/\/\S+$/i.test(String(text || "").trim());
const DONE = 900, READ = 1800; // 成功提示停留；要人看完再动手的提示停留久一点

export function createRunner({ shell, wheel, clipboard, overlay, native, request, transfer, browser = globalThis }) {
  // 剪贴板里的文字。外壳不给读的（密码类、不记的应用）带着原因回来。
  const copied = async () => {
    const got = shell ? await wheel("clipboard") : { text: await browser.navigator.clipboard.readText() };
    if (!got?.text?.trim()) throw Error(got?.reason || "剪贴板里没有文字，先复制点内容。");
    return got.text;
  };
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
  // 要离开轮盘才能做的（选窗口、系统授权）：先收起，再去做。
  const leave = async (on, work) => { if (on) await wheel("close"); return work(); };

  const RUN = {
    async paste({ text, use }) {
      const reply = shell ? await wheel("paste", { text }) : (await browser.navigator.clipboard.writeText(text), { ok: true });
      const result = pasted(reply);
      if (use) void record(use).catch(() => {}); // 不等它：等的时候再呼出，点条目会没反应
      return result;
    },
    async clip({ id }) { return pasted(await wheel("pasteClip", { id })); },
    async keep({ to }) {
      const { message } = await transfer(to, await copied());
      return { ok: message, close: DONE, refresh: [to === "note" ? "workspace" : "collection"] };
    },
    async note({ text }) {
      const { message } = await transfer("note", text);
      return { ok: message, close: DONE, refresh: ["workspace"] };
    },
    async collect() {
      const text = await copied();
      if (!isLink(text)) throw Error("刚复制的不是网址，先复制一个网址。");
      return open("inspiration", { url: text.trim() });
    },
    async page({ page, detail }) { return open(page, detail); },
    async link({ url }) {
      if (shell) await wheel("link", { url }); else browser.open(url, "_blank", "noopener");
      return { gone: true };
    },
    async disk() { await wheel("diskslim"); return { gone: true }; },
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
    async undo({ run }) {
      const done = await request("/organizer/undo", { run });
      return done.canUndo ? { bad: `放回了 ${done.undone} 个，还有 ${done.moved + done.unsure} 个放不回去，原因看文件整理页。`, refresh: ["organizer"] }
        : { ok: `已撤销，${done.undone} 个文件回到原位`, refresh: ["organizer"] };
    },
  };
  return async run => {
    try { return await RUN[run.type](run); }
    catch (error) { return { bad: error?.message || "没成功，请重试。" }; }
  };
}
