#!/usr/bin/env node
// 修剪前端里「没进产物」的代码（#146 / #147）。
//
// 判据不按文件名猜，用两次真实打包的结果：
//   1. 页面产物：`vite build` 对 src/main.jsx 摇树后，每个模块实际留下的代码；
//   2. 服务端引用：server/、scripts/、desktop/、browser-extension/ 里从 src/ 导入的名字，
//      按同样的摇树规则算出它们需要 src/ 里的哪些代码。
//   3. 测试引用：tests/ 里从 src/ 的纯逻辑模块（.js / .mjs / .ts）导入的名字也算在用，
//      因为在用功能的测试拿它们造数据；界面组件（.jsx / .tsx）不算，页面不渲染的组件没有保留价值，
//      渲染它们的测试要跟着删，由人逐个判断。
// src/ 里一条顶层声明，哪边都没留下，就是走不到的代码：删掉；整份文件什么都不剩就删文件；
// 之后没人导入的样式文件一并删。
//
// 用法（在仓库根目录）：
//   node scripts/prune-unbundled.mjs           只打印会删什么
//   node scripts/prune-unbundled.mjs --write [--not-class=字样,字样]   真的改文件；改完重新打包并核对（见文件末尾 verify）：
//     脚本：顶层语句只许少、不许多，少掉的逐条列出来给人看（应当只是没人用的常量残留）；
//     样式：现存规则的内容和先后顺序都不变；被删的每条选择器，所需类名在现存源码里凑不齐。
//   删掉一批之后可能又空出新的（比如只剩一个没人用的辅助函数的文件），重复跑到「共约 0 行」为止。
import { build } from "vite";
import { parse } from "@babel/parser";
import postcss from "postcss";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = process.cwd();
const write = process.argv.includes("--write");
// --not-class=a,b：人工确认过这些字样在现存源码里不是类名（比如只是存储键的一段），样式核对时不算。
const NOT_CLASS = new Set((process.argv.find((a) => a.startsWith("--not-class=")) || "").split("=")[1]?.split(",").filter(Boolean) || []);
const SRC = path.join(root, "src");
const ENTRY = path.join(SRC, "main.jsx");
const ORDER = path.join(SRC, "style-order.js"); // 样式顺序清单：只有样式导入，不算使用方，删了样式要同步去掉对应行
const USER_DIRS = ["server", "scripts", "desktop", "browser-extension"];
const CODE = /\.(jsx?|mjs|tsx?)$/;
const rel = (p) => path.relative(root, p);

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (entry.isFile()) out.push(p); // 跳过符号链接（tests/ 里有指向临时目录的断链）
  }
  return out;
}

function ast(file, text) {
  return parse(text, {
    sourceType: "module",
    errorRecovery: false,
    plugins: /\.tsx?$/.test(file) ? ["typescript", "jsx"] : ["jsx"],
  }).program;
}

function resolveImport(from, spec) {
  if (!spec.startsWith(".")) return null;
  const base = path.resolve(path.dirname(from), spec);
  for (const ext of ["", ".js", ".jsx", ".mjs", ".ts", ".tsx"]) {
    const p = base + ext;
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  return null;
}

// 打包并取回每个模块摇树后留下的代码。
async function rendered(options) {
  const modules = new Map();
  const capture = {
    name: "capture-rendered",
    enforce: "post",
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle))
        if (chunk.type === "chunk")
          for (const [id, info] of Object.entries(chunk.modules)) {
            const file = id.split("?")[0];
            modules.set(file, (modules.get(file) || "") + "\n" + (info.code || ""));
          }
    },
  };
  const result = await build({ root, logLevel: "silent", ...options, plugins: [...(options.plugins || []), capture] });
  return { modules, result };
}

// 服务端等目录从 src/ 导入了什么：拼成一个入口，让同一套摇树去算。
function serverEntry() {
  const lines = [], uses = [];
  let n = 0;
  for (const dir of [...USER_DIRS, "tests"])
    for (const file of walk(path.join(root, dir))) {
      if (!CODE.test(file)) continue;
      const fromTests = dir === "tests";
      let program;
      const text = fs.readFileSync(file, "utf8");
      if (!text.includes("src/")) continue;
      try { program = ast(file, text); } catch (error) { if (fromTests) continue; throw new Error(`解析不了 ${rel(file)}，无法确认它用了 src/ 里的什么`); }
      if (!fromTests && /import\s*\(/.test(text) && /import\s*\(\s*[^'"`)]*src\//.test(text))
        throw new Error(`${rel(file)} 里有拼出来的动态导入指向 src/，脚本认不出，先人工看`);
      // 测试里的动态导入：整个模块都算在用。
      if (fromTests)
        for (const m of text.matchAll(/import\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g)) {
          const target = resolveImport(file, m[1]);
          if (target && target.startsWith(SRC + path.sep) && !/\.(jsx|tsx)$/.test(target)) lines.push(`export * as ns${n++} from ${JSON.stringify(target)};`);
        }
      for (const node of program.body) {
        if (!["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration"].includes(node.type) || !node.source) continue;
        const target = resolveImport(file, node.source.value);
        if (!target || !target.startsWith(SRC + path.sep)) continue;
        if (fromTests && /\.(jsx|tsx)$/.test(target)) continue;
        const from = JSON.stringify(target);
        if (node.type === "ExportAllDeclaration" || node.specifiers.some((s) => s.type === "ImportNamespaceSpecifier")) {
          lines.push(`export * as ns${n++} from ${from};`);
          continue;
        }
        if (!node.specifiers.length) { lines.push(`import ${from};`); continue; }
        for (const s of node.specifiers) {
          const name = s.type === "ImportDefaultSpecifier" ? "default" : (s.imported || s.local).name;
          const local = `u${n++}`;
          lines.push(`import { ${name} as ${local} } from ${from};`);
          uses.push(local);
        }
      }
    }
  return `${lines.join("\n")}\nexport const used = [${uses.join(", ")}];\n`;
}

const word = (name) => new RegExp(`(?<![\\w$])${name.replace(/[$]/g, "\\$")}(?:\\$\\d+)?(?![\\w])`);

function declaredNames(node) {
  const d = node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration" ? node.declaration : node;
  if (!d) return null;
  const out = [];
  const pattern = (p) => {
    if (!p) return;
    if (p.type === "Identifier") out.push(p.name);
    else if (p.type === "ObjectPattern") p.properties.forEach((x) => pattern(x.value || x.argument));
    else if (p.type === "ArrayPattern") p.elements.forEach(pattern);
    else if (p.type === "AssignmentPattern") pattern(p.left);
    else if (p.type === "RestElement") pattern(p.argument);
  };
  if (d.type === "VariableDeclaration") d.declarations.forEach((x) => pattern(x.id));
  else if (["FunctionDeclaration", "ClassDeclaration"].includes(d.type) && d.id) out.push(d.id.name);
  else if (/^TS(TypeAlias|Interface|Enum|Module)Declaration$/.test(d.type) && d.id?.name) return { names: [d.id.name], typeOnly: true };
  else return null;
  return { names: out, typeOnly: false };
}

// 一个文件修剪后的文本；alive 是两次打包里这个模块留下的代码（没进任何打包就是空串）。
function prune(file, text, alive, exportsOf, touched = false) {
  const program = ast(file, text);
  const cuts = [];
  const dead = new Set();
  const cut = (node) => {
    let start = node.start;
    const comments = node.leadingComments || [];
    for (let i = comments.length - 1; i >= 0; i--) {
      if (/\S/.test(text.slice(comments[i].end, start)) || text.slice(comments[i].end, start).split("\n").length > 2) break;
      start = comments[i].start;
    }
    let end = node.end;
    while (text[end] === " " || text[end] === "\t") end++;
    if (text[end] === "\n") end++;
    cuts.push([start, end]);
  };
  const isAlive = (name) => word(name).test(alive);
  const body = program.body;
  // 第一遍：声明。
  for (const node of body) {
    if (node.type === "ImportDeclaration") continue;
    const declared = declaredNames(node);
    if (!declared) continue;
    if (declared.typeOnly) continue; // 类型声明留到第三遍按是否还被引用决定
    if (declared.names.length && !declared.names.some(isAlive)) {
      declared.names.forEach((n) => dead.add(n));
      cut(node);
    }
  }
  // 第二遍：别的顶层语句只要提到已删的名字，就不可能在产物里，一起删。
  const cutStarts = new Set(cuts.map((c) => c[0]));
  const mentions = (node, names) => { const t = text.slice(node.start, node.end); return [...names].some((n) => word(n).test(t)); };
  for (const node of body) {
    if (node.type === "ImportDeclaration" || declaredNames(node)) continue;
    if (node.type === "ExportNamedDeclaration" && !node.declaration) continue;
    if (node.type === "ExportAllDeclaration") continue;
    if (dead.size && mentions(node, dead)) cut(node);
  }
  let next = text;
  const apply = () => {
    cuts.sort((a, b) => b[0] - a[0]);
    for (const [s, e] of cuts) next = next.slice(0, s) + next.slice(e);
    cuts.length = 0;
  };
  apply();
  if (next === text && !exportsOf) return text;
  // 导入名的清理：没动过的文件不碰（历史遗留的无用导入不在本脚本范围）；动过的文件里没人用的导入名一并去掉。
  // React 默认导入一律不动：JSX 经典转换要它在作用域里，有测试这样编译组件。
  const usedBefore = program.body.filter((n) => n.type !== "ImportDeclaration").map((n) => text.slice(n.start, n.end)).join("\n");
  const cleanAll = touched || next !== text;
  const droppable = (name) => name !== "React" && (cleanAll || word(name).test(usedBefore));
  // 第三遍：导出清单、转导出、不再被引用的类型声明和导入。反复做到不再变化。
  for (let round = 0; round < 6; round++) {
    const before = next;
    const p = ast(file, next);
    const withoutImports = () => p.body.filter((n) => n.type !== "ImportDeclaration").map((n) => next.slice(n.start, n.end)).join("\n");
    const rest = withoutImports();
    const local = new Set();
    for (const n of p.body) {
      if (n.type === "ImportDeclaration") n.specifiers.forEach((s) => local.add(s.local.name));
      else declaredNames(n)?.names.forEach((x) => local.add(x));
    }
    const edits = [];
    for (const n of p.body) {
      if (n.type === "ExportNamedDeclaration" && !n.declaration) {
        const target = n.source ? resolveImport(file, n.source.value) : null;
        const keep = n.specifiers.filter((s) => {
          if (!n.source) return local.has(s.local.name);
          if (!target) return true;
          const names = exportsOf?.(target);
          return !names || names.has(s.local.name);
        });
        if (keep.length === n.specifiers.length) continue;
        if (!keep.length) edits.push([n.start, n.end + (next[n.end] === "\n" ? 1 : 0), ""]);
        else edits.push([n.start, n.end, `export { ${keep.map((s) => next.slice(s.start, s.end)).join(", ")} }${n.source ? ` from ${next.slice(n.source.start, n.source.end)}` : ""};`]);
      } else if (n.type === "ImportDeclaration" && n.specifiers.length) {
        const keep = n.specifiers.filter((s) => word(s.local.name).test(rest) || !droppable(s.local.name));
        if (keep.length === n.specifiers.length) continue;
        if (!keep.length) { edits.push([n.start, n.end + (next[n.end] === "\n" ? 1 : 0), ""]); continue; }
        const def = keep.find((s) => s.type === "ImportDefaultSpecifier"), ns = keep.find((s) => s.type === "ImportNamespaceSpecifier");
        const named = keep.filter((s) => s.type === "ImportSpecifier").map((s) => next.slice(s.start, s.end));
        const parts = [def && def.local.name, ns && `* as ${ns.local.name}`, named.length && `{ ${named.join(", ")} }`].filter(Boolean);
        const kind = n.importKind === "type" ? "type " : "";
        edits.push([n.start, n.end, `import ${kind}${parts.join(", ")} from ${next.slice(n.source.start, n.source.end)};`]);
      } else {
        const declared = declaredNames(n);
        if (declared?.typeOnly) {
          const others = p.body.filter((x) => x !== n && x.type !== "ImportDeclaration").map((x) => next.slice(x.start, x.end)).join("\n");
          if (!declared.names.some((name) => word(name).test(others)) && !n.type.startsWith("Export")) edits.push([n.start, n.end + (next[n.end] === "\n" ? 1 : 0), ""]);
        }
      }
    }
    edits.sort((a, b) => b[0] - a[0]);
    for (const [s, e, t] of edits) next = next.slice(0, s) + t + next.slice(e);
    if (next === before) break;
  }
  return next.replace(/\n{3,}/g, "\n\n");
}

function exportedNames(file, text) {
  const names = new Set();
  let program;
  try { program = ast(file, text); } catch { return null; }
  for (const n of program.body) {
    if (n.type === "ExportDefaultDeclaration") names.add("default");
    else if (n.type === "ExportAllDeclaration") return null;
    else if (n.type === "ExportNamedDeclaration") {
      if (n.declaration) declaredNames(n)?.names.forEach((x) => names.add(x));
      n.specifiers.forEach((s) => names.add((s.exported || s.local).name));
    }
  }
  return names;
}

const onlyImports = (file, text) => ast(file, text).body.every((n) => n.type === "ImportDeclaration");

async function main() {
  const front = await rendered({ build: { write: false, minify: false } });
  const entry = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "prune-unbundled-")), "server-uses.mjs");
  fs.writeFileSync(entry, serverEntry());
  const back = await rendered({ configFile: false, build: { ssr: entry, write: false, minify: false } });
  fs.rmSync(path.dirname(entry), { recursive: true, force: true });

  const files = walk(SRC);
  const code = files.filter((f) => CODE.test(f));
  const texts = new Map(code.map((f) => [f, fs.readFileSync(f, "utf8")]));
  const original = new Map(texts);
  const deleted = new Set();
  const aliveOf = (f) => (front.modules.get(f) || "") + "\n" + (back.modules.get(f) || "");
  const exportsOf = (f) => (deleted.has(f) ? new Set() : texts.has(f) ? exportedNames(f, texts.get(f)) : null);

  for (let round = 0; round < 8; round++) {
    let changed = false;
    for (const f of code) {
      if (deleted.has(f) || f === ORDER) continue;
      const before = texts.get(f);
      const after = prune(f, before, aliveOf(f), exportsOf, before !== original.get(f));
      if (after !== before) { texts.set(f, after); changed = true; }
      if (f !== ENTRY && f !== ORDER && onlyImports(f, texts.get(f))) { deleted.add(f); changed = true; }
    }
    // 导入了已删文件的语句：名字已经在上面清掉，这里只剩纯副作用导入要去掉。
    for (const f of code) {
      if (deleted.has(f)) continue;
      const text = texts.get(f);
      const program = ast(f, text);
      let next = text;
      for (const n of [...program.body].reverse()) {
        if (n.type !== "ImportDeclaration") continue;
        const target = resolveImport(f, n.source.value);
        if (target && deleted.has(target)) {
          // 本来就没人用的导入名（历史遗留）可以跟着走；真有人用就是判错了，停下。
          const rest = program.body.filter((x) => x.type !== "ImportDeclaration").map((x) => text.slice(x.start, x.end)).join("\n");
          if (n.specifiers.some((sp) => word(sp.local.name).test(rest))) throw new Error(`${rel(f)} 还在用已判定删除的 ${rel(target)}：${text.slice(n.start, n.end)}`);
          next = next.slice(0, n.start) + next.slice(n.end + (next[n.end] === "\n" ? 1 : 0));
        }
      }
      if (next !== text) { texts.set(f, next); changed = true; }
    }
    if (!changed) break;
  }

  // 没人导入的样式和别的资源文件。
  const imported = new Set();
  for (const f of code) {
    if (deleted.has(f) || f === ORDER) continue;
    for (const n of ast(f, texts.get(f)).body)
      if (n.source) { const t = resolveImport(f, n.source.value); if (t) imported.add(t); }
  }
  const cssText = files.filter((f) => f.endsWith(".css") && imported.has(f)).map((f) => fs.readFileSync(f, "utf8")).join("\n");
  const orphanCss = files.filter((f) => f.endsWith(".css") && !imported.has(f) && !cssText.includes(path.basename(f)));
  if (orphanCss.length && texts.has(ORDER)) {
    const gone = new Set(orphanCss);
    const program = ast(ORDER, texts.get(ORDER));
    let next = texts.get(ORDER);
    for (const n of [...program.body].reverse())
      if (n.type === "ImportDeclaration" && gone.has(resolveImport(ORDER, n.source.value)))
        next = next.slice(0, n.start) + next.slice(n.end + (next[n.end] === "\n" ? 1 : 0));
    texts.set(ORDER, next);
  }

  const lines = (t) => t.split("\n").length;
  let removed = 0;
  const report = [];
  for (const f of code) {
    if (deleted.has(f)) { removed += lines(original.get(f)); report.push(`删文件  ${String(lines(original.get(f))).padStart(5)} 行  ${rel(f)}`); }
    else if (texts.get(f) !== original.get(f)) { const d = lines(original.get(f)) - lines(texts.get(f)); removed += d; report.push(`修剪    ${String(d).padStart(5)} 行  ${rel(f)}`); }
  }
  for (const f of orphanCss) { const n = lines(fs.readFileSync(f, "utf8")); removed += n; report.push(`删样式  ${String(n).padStart(5)} 行  ${rel(f)}`); }
  console.log(report.sort().join("\n"));
  console.log(`\n合计：删 ${deleted.size} 个代码文件、${orphanCss.length} 个样式文件，共约 ${removed} 行。`);
  if (!write) { console.log("（只打印，没改文件；加 --write 才改）"); return; }

  for (const f of code) {
    if (deleted.has(f)) fs.rmSync(f);
    else if (texts.get(f) !== original.get(f)) fs.writeFileSync(f, texts.get(f));
  }
  for (const f of orphanCss) fs.rmSync(f);

  const again = await rendered({ build: { write: false, minify: false } });
  if (!verify(front.result, again.result)) process.exitCode = 1;
}

const outputs = (result) => [].concat(result).flatMap((x) => x.output);
const scriptOf = (result) => outputs(result).filter((o) => o.type === "chunk").map((o) => o.code).join("\n");
const styleOf = (result) => outputs(result).filter((o) => o.type === "asset" && o.fileName.endsWith(".css")).map((o) => String(o.source)).join("\n");

// 改完后的核对。返回 true 才算通过。
function verify(before, after) {
  let ok = true;
  // 脚本：按顶层语句比。打包器给重名变量加的数字后缀（foo$1、foo2）会因为少了代码而变化，比之前先抹掉。
  const statements = (text) => parse(text, { sourceType: "module" }).program.body.map((n) => text.slice(n.start, n.end));
  const plain = (s) => s.replace(/([A-Za-z_][A-Za-z_]*?)(?:\$\d+|\d+)(?![\w$])/g, "$1");
  const tally = (list) => { const m = new Map(); for (const s of list) m.set(plain(s), (m.get(plain(s)) || 0) + 1); return m; };
  const a = statements(scriptOf(before)), b = statements(scriptOf(after));
  const ta = tally(a), tb = tally(b);
  const added = b.filter((s) => (tb.get(plain(s)) || 0) > (ta.get(plain(s)) || 0));
  const gone = a.filter((s) => (ta.get(plain(s)) || 0) > (tb.get(plain(s)) || 0));
  console.log(`\n脚本：顶层语句 ${a.length} → ${b.length}，少了 ${gone.length} 条，多了 ${added.length} 条。`);
  for (const s of gone) console.log(`  少：${s.split("\n").length} 行  ${s.replace(/\s+/g, " ").slice(0, 140)}`);
  if (added.length) { ok = false; for (const s of added) console.error(`  多：${s.replace(/\s+/g, " ").slice(0, 200)}`); }
  // 有副作用嫌疑的顶层语句（表达式语句）先后顺序不能变。
  const effects = (list) => list.filter((s) => !/^(const|let|var|function|async function|class|import|export)\b/.test(s)).map(plain);
  const ea = effects(a), eb = effects(b);
  if (JSON.stringify(ea.filter((s) => eb.includes(s))) !== JSON.stringify(eb)) { ok = false; console.error("  有副作用的顶层语句先后顺序变了。"); }
  else console.log(`  有副作用嫌疑的顶层语句 ${eb.length} 条，先后顺序没变。`);

  // 样式：现存规则必须是原来规则的子序列（内容、先后都不变）。
  const rules = (text) => postcss.parse(text).nodes.map((n) => n.toString());
  const ra = rules(styleOf(before)), rb = rules(styleOf(after));
  const removed = [];
  let i = 0, subsequence = true;
  for (const r of rb) {
    while (i < ra.length && ra[i] !== r) removed.push(ra[i++]);
    if (i >= ra.length) { subsequence = false; console.error(`  样式：这条规则是新出现的或换了位置：${r.slice(0, 160)}`); break; }
    i++;
  }
  removed.push(...ra.slice(i));
  if (!subsequence) ok = false;
  console.log(`样式：顶层规则 ${ra.length} → ${rb.length}，删掉 ${removed.length} 条；现存规则内容和先后顺序${subsequence ? "都没变" : "变了"}。`);
  // 被删的每条选择器：至少有一个它必需的类名或 id 在现存源码里搜不到，才不可能命中在用页面。
  const live = [...walk(SRC), path.join(root, "index.html"), ...walk(path.join(root, "desktop"))]
    .filter((f) => /\.(jsx?|tsx?|mjs|html)$/.test(f) && fs.existsSync(f)).map((f) => fs.readFileSync(f, "utf8")).join("\n");
  const seen = new Map();
  const inLive = (name) => { if (NOT_CLASS.has(name)) return false; if (!seen.has(name)) seen.set(name, new RegExp(`(?<![\\w-])${name.replace(/-/g, "\\-")}(?![\\w-])`).test(live)); return seen.get(name); };
  const splitTop = (sel) => { const out = []; let depth = 0, cur = ""; for (const ch of sel) { if (ch === "(" || ch === "[") depth++; if (ch === ")" || ch === "]") depth--; if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out.map((x) => x.trim()).filter(Boolean); };
  const stripNot = (sel) => { let out = "", k = 0; while (k < sel.length) { if (sel.startsWith(":not(", k)) { let depth = 1; k += 5; while (k < sel.length && depth) { if (sel[k] === "(") depth++; if (sel[k] === ")") depth--; k++; } } else out += sel[k++]; } return out; };
  let total = 0;
  const risky = [];
  postcss.parse(removed.join("\n")).walkRules((rule) => {
    if (rule.parent?.type === "atrule" && /keyframes/.test(rule.parent.name)) return;
    for (const sel of splitTop(rule.selector)) {
      total++;
      const need = [...stripNot(sel).matchAll(/[.#](-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]);
      if (!need.length || need.every(inLive)) risky.push(sel);
    }
  });
  console.log(`  被删的选择器 ${total} 条，其中所需类名在现存源码里凑得齐的 ${risky.length} 条${risky.length ? "：" : "。"}`);
  for (const sel of risky) console.error(`    ${sel.slice(0, 160)}`);
  if (risky.length) ok = false;
  const rest = rb.join("\n");
  const keyframes = [...new Set([...removed.join("\n").matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]))]
    .filter((k) => !new RegExp(`@keyframes\\s+${k}\\b`).test(rest) && new RegExp(`(?<![\\w-])${k}(?![\\w-])`).test(rest));
  const variables = [...new Set([...removed.join("\n").matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]))]
    .filter((v) => !new RegExp(`${v}\\s*:`).test(rest) && rest.includes(`var(${v}`));
  if (keyframes.length || variables.length) { ok = false; console.error(`  现存样式还在用、但定义被删了：关键帧 ${keyframes.join(" ") || "无"}；自定义属性 ${variables.join(" ") || "无"}`); }
  else console.log("  现存样式没有引用被删掉的关键帧或自定义属性。");
  console.log(ok ? "\n核对通过。" : "\n核对没过，逐处确认后再提交。");
  return ok;
}

await main();
