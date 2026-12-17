// 把 README.md 和 shots/ 里的截图打成一个自带图片的 HTML（index.html），双击即可离线查看。
// 用法：node docs/ui-handoff/2026-12-17-antigravity/tools/build-html.mjs（macOS，用系统自带 sips 压成 1200 宽 JPEG 嵌入；原图仍在 shots/）
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = join(import.meta.dirname, "..");
const md = readFileSync(join(dir, "README.md"), "utf8");
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inline = s => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1");
const out = []; let list = null, table = null;
const flush = () => { if (list) { out.push(`<${list.t}>${list.items.map(i => `<li>${i}</li>`).join("")}</${list.t}>`); list = null; } if (table) { const [h, , ...rows] = table; const cells = r => r.split("|").slice(1, -1).map(c => inline(c.trim())); out.push(`<table><thead><tr>${cells(h).map(c => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${cells(r).map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`); table = null; } };
for (const line of md.split("\n")) {
  let m;
  if (line.startsWith("|")) { if (list) flush(); (table ||= []).push(line); continue; }
  if (table) flush();
  if ((m = line.match(/^(#{1,3}) (.*)/))) { flush(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); continue; }
  if ((m = line.match(/^(\s*)(?:[-*]|(\d+)\.) (.*)/))) { const t = m[2] ? "ol" : "ul"; const nested = m[1].length > 0; if (!list || (!nested && list.t !== t)) { flush(); list = { t, items: [] }; } if (nested && list.items.length) list.items[list.items.length - 1] += `<ul><li>${inline(m[3])}</li></ul>`; else list.items.push(inline(m[3])); continue; }
  flush();
  if (line.trim()) out.push(`<p>${inline(line)}</p>`);
}
flush();
const shots = [["home", "1 · 世界总览（首页）"], ["notes", "2 · 随手记"], ["learning", "3 · 个人收藏（封面为空白占位）"], ["prompts", "4 · 提示词"], ["prompt-detail", "5 · 提示词详情抽屉"], ["diskslim", "6 · 磁盘清理"], ["settings", "7 · 设置"], ["search", "8 · 搜索面板（⌘K）"], ["float-notes", "9 · 浮动便签小窗（368×600）"]];
const tmp = mkdtempSync(join(tmpdir(), "ui-handoff-"));
const img = f => { const o = join(tmp, f.replace(/\.png$/, ".jpg")); execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "70", "--resampleWidth", "1200", join(dir, "shots", f), "--out", o], { stdio: "ignore" }); return `data:image/jpeg;base64,${readFileSync(o).toString("base64")}`; };
// 整页图只在比首屏明显更长时才放（其余与首屏一样）。
const LONG = new Set(["notes", "learning"]);
const gallery = shots.map(([id, title]) => `<section class="shot" id="shot-${id}"><h3>${title}</h3><div class="${LONG.has(id) ? "pair" : "one"}"><figure${id === "float-notes" ? ' class="narrow"' : ""}><img src="${img(id + ".png")}" alt="${title} 首屏"><figcaption>首屏 · shots/${id}.png</figcaption></figure>${LONG.has(id) ? `<figure><img src="${img(id + "-full.png")}" alt="${title} 整页"><figcaption>整页 · shots/${id}-full.png</figcaption></figure>` : ""}</div></section>`).join("");
const nav = shots.map(([id, title]) => `<a href="#shot-${id}">${title.replace(/（.*）/, "")}</a>`).join("");
const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>数码世界 · 逐页 UI 优化交接包</title><style>
:root{color-scheme:dark;--bg:#070b16;--panel:#0f1729;--line:rgba(140,178,255,.19);--text:#e9eeff;--muted:#8b98b8;--orange:#ff8a24;--cyan:#4de3ff}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.7 -apple-system,"PingFang SC",sans-serif}
main{max-width:1180px;margin:0 auto;padding:32px 20px 80px}h1{font-size:28px;margin:0 0 8px}h2{font-size:20px;margin:40px 0 12px;padding-top:12px;border-top:1px solid var(--line);color:var(--orange)}h3{font-size:16px;margin:24px 0 10px;color:var(--cyan)}
code{font:13px ui-monospace,Menlo,monospace;background:#131d33;padding:1px 5px;border-radius:4px;word-break:break-all}
table{width:100%;border-collapse:collapse;font-size:13px;display:block;overflow-x:auto}th,td{border:1px solid var(--line);padding:8px;vertical-align:top;text-align:left;min-width:110px}th{background:var(--panel)}
nav.jump{position:sticky;top:0;z-index:2;background:rgba(7,11,22,.94);backdrop-filter:blur(6px);padding:10px 0;display:flex;flex-wrap:wrap;gap:8px;border-bottom:1px solid var(--line)}nav.jump a{color:var(--text);text-decoration:none;font-size:13px;border:1px solid var(--line);border-radius:999px;padding:3px 10px}
.pair{display:grid;grid-template-columns:2fr 1fr;gap:16px;align-items:start}figure{margin:0;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:8px}img{width:100%;height:auto;display:block;border-radius:6px}figcaption{font-size:12px;color:var(--muted);margin-top:6px}
.pair figure:last-child{max-height:720px;overflow:auto}.one figure{max-width:100%}.one figure.narrow{max-width:400px}
@media (max-width:760px){.pair{grid-template-columns:1fr}main{padding:20px 14px 60px}}
</style></head><body><main>${out.join("\n")}<h2>截图（演示数据）</h2><nav class="jump">${nav}</nav>${gallery}</main></body></html>`;
writeFileSync(join(dir, "index.html"), html);
rmSync(tmp, { recursive: true, force: true });
console.log("index.html", (html.length / 1048576).toFixed(1), "MB");
