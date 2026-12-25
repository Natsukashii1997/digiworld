// 剪贴板内容转存（#195）：只用现有接口。随手记 PUT /api/notes/:id，提示词走工作区保存（带修订号冲突校验），收藏 POST /api/collection/notes/manual。
import { NOTE_MAX } from "./rich-note.js";
import { makeAsset, uid, now } from "./store.js";
import { saveWorkspaceEdit } from "./workspace-refresh.js";

// 便签接口不收控制字符（含 \r）：换行统一成 \n，其余去掉。
export const cleanText = text => String(text ?? "").replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");

export const firstLine = (text, max = 60) => {
  const line = cleanText(text).split("\n").map(s => s.trim()).find(Boolean) || "";
  return [...line].length > max ? [...line].slice(0, max).join("") + "…" : line;
};

export function targetsOf(item) {
  if (item.kind === "link") return ["note", "prompt", "collection"];
  return item.kind === "text" ? ["note", "prompt"] : [];
}

export const TARGET = { note: "随手记", prompt: "提示词", collection: "个人收藏" };

// 连接中断时结果不明：同一条内容重试沿用原来的编号，已经存进去的不会再存一份。
export function createTransfer({ request, writeState }) {
  const pending = new Map();
  const once = (key, make) => { if (!pending.has(key)) pending.set(key, make()); return pending.get(key); };
  const run = {
    async note(text) {
      const body = cleanText(text);
      if (!body.trim()) throw Error("这条没有可以转存的文字。");
      if (body.length > NOTE_MAX) throw Error(`这条有 ${body.length} 字，随手记单条最多 ${NOTE_MAX} 字，没有转存。`);
      const key = `note\n${body}`, note = once(key, () => ({ id: uid(), text: body, at: now(), base: null }));
      await request("/notes/" + encodeURIComponent(note.id), note, "PUT");
      pending.delete(key);
      return { message: "已存到随手记" };
    },
    async prompt(text) {
      const body = cleanText(text);
      if (!body.trim()) throw Error("这条没有可以转存的文字。");
      const key = `prompt\n${body}`;
      const asset = once(key, () => makeAsset({ type: "Prompt", title: firstLine(body), content: body, source: "超级剪贴板" }));
      const before = await request("/workspace");
      const saved = before.assets.some(a => a.id === asset.id) ? before
        : await saveWorkspaceEdit(before, { ...before, assets: [asset, ...before.assets] }, () => request("/workspace"), writeState);
      pending.delete(key);
      return { message: "已存到提示词", workspace: saved };
    },
    async collection(text, title) {
      const url = cleanText(text).trim();
      if (!/^https?:\/\/\S+$/i.test(url)) throw Error("只有链接能存到个人收藏。");
      // 接口按网址去重，重试不会多存
      const result = await request("/collection/notes/manual", { url, title: (cleanText(title).trim() || url).slice(0, 300), summary: "" });
      return { message: result.created === false ? "这个链接之前已经收藏过" : "已存到个人收藏" };
    },
  };
  return (target, text, title) => run[target](text, title);
}
