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
//   node scripts/prune-unbundled.mjs --write [--accept-removed=指纹,指纹] [--not-class=字样,字样]
//     真的改文件；改完重新打包并核对（见文件末尾 verify），原则是「可以少删，不许把拿不准的报成通过」：
//     脚本：顶层语句只许少、不许多。少掉的语句如果从写法上看不出没有副作用（函数调用、new、表达式语句等），核对直接失败，
//           并打印每条的指纹；人读过、确认只是没人用的纯计算残留后，用 --accept-removed 把指纹逐个传进来才放行。
//           有副作用嫌疑的语句，留下来的先后顺序也不许变。
//     样式：现存规则的内容和先后顺序都不变；被删的每条选择器，括号外必需的类名或 id 至少有一个在现存源码里搜不到。
//   删掉一批之后可能又空出新的（比如只剩一个没人用的辅助函数的文件），重复跑到「共约 0 行」为止。
import { build } from "vite";
import { parse } from "@babel/parser";
import babelTraverse from "@babel/traverse";
import postcss from "postcss";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = process.cwd();
const write = process.argv.includes("--write");
// --not-class=a,b：人工确认过这些字样在现存源码里不是类名（比如只是存储键的一段），样式核对时不算。
const flagList = (name) => new Set((process.argv.find((a) => a.startsWith(`--${name}=`)) || "").split("=")[1]?.split(",").filter(Boolean) || []);
// --accept-removed=指纹,指纹：人工确认过这些少掉的语句只是纯计算残留（指纹由核对打印）。
const ACCEPT_REMOVED = flagList("accept-removed");
const traverse = babelTraverse.default || babelTraverse;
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
      // 动态 import() 和 require()：写死路径的，整个模块都算在用；路径是拼出来的又提到 src 的，认不出，停下让人看。
      for (const call of dynamicLoads(program)) {
        const arg = call.arg;
        // 路径写死的才认；模板字符串里只有「?查询串」是拼的（测试用它绕开模块缓存）也认，取问号前面的路径。
        const head = arg?.type === "TemplateLiteral" ? arg.quasis[0].value.cooked : null;
        const literal = arg?.type === "StringLiteral" ? arg.value.split("?")[0]
          : head !== null && !arg.expressions.length ? head.split("?")[0]
          : head !== null && head.includes("?") ? head.split("?")[0] : null;
        if (literal === null) {
          if (/(^|[^\w])src[\/"'`]/.test(text.slice(arg?.start ?? call.start, arg?.end ?? call.end)))
            throw new Error(`${rel(file)} 第 ${call.line} 行的动态加载路径是拼出来的、又提到 src，脚本认不出它用了什么，先人工看`);
          continue;
        }
        const target = resolveImport(file, literal);
        if (!target || !target.startsWith(SRC + path.sep)) continue;
        if (fromTests && /\.(jsx|tsx)$/.test(target)) continue;
        lines.push(`export * as ns${n++} from ${JSON.stringify(target)};`);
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

// 语法树里所有的动态 import(...) 和 require(...)。
function dynamicLoads(program) {
  const out = [];
  const visit = (node) => {
    if (!node || typeof node.type !== "string") return;
    if (node.type === "ImportExpression") out.push({ arg: node.source, start: node.start, end: node.end, line: node.loc?.start.line });
    else if (node.type === "CallExpression" && (node.callee.type === "Import" || (node.callee.type === "Identifier" && node.callee.name === "require")))
      out.push({ arg: node.arguments[0], start: node.start, end: node.end, line: node.loc?.start.line });
    for (const key of Object.keys(node)) {
      if (key === "loc" || key === "leadingComments" || key === "trailingComments" || key === "innerComments") continue;
      const value = node[key];
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value.type === "string") visit(value);
    }
  };
  visit(program);
  return out;
}

// 网页和清单文件里直接引用 src/ 的入口：只认 index.html 引 src/main.jsx 这一个，出现别的就停下。
function checkHtmlEntries() {
  const files = [path.join(root, "index.html"), ...["desktop", "browser-extension", "public"].flatMap((d) => walk(path.join(root, d)))]
    .filter((f) => /\.(html?|json|webmanifest)$/.test(f) && fs.existsSync(f));
  for (const f of files)
    for (const m of fs.readFileSync(f, "utf8").matchAll(/["'(=]\/?(?:\.\.\/)*(src\/[\w./-]+\.(?:jsx?|tsx?|mjs))/g))
      if (!(f === path.join(root, "index.html") && m[1] === "src/main.jsx"))
        throw new Error(`${rel(f)} 直接引用了 ${m[1]}，脚本只按 src/main.jsx 一个页面入口算在用，先人工看`);
}

// 判「在用」时按整词找名字。打包器给重名的顶层声明加 $数字 后缀（foo$1），所以容许这个后缀；
// 函数里的局部变量它是直接加数字（foo2），顶层声明不会这样改，这里不认。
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
// 只剩导入语句的文件能不能整个删：它还带着「纯为副作用导入别的脚本」（import "./x.js"）就不能，那可能是有意的注册入口。
const hasBareScriptImport = (file, text) => ast(file, text).body.some((n) => n.type === "ImportDeclaration" && !n.specifiers.length && !n.source.value.endsWith(".css"));

async function main() {
  checkHtmlEntries();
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
  const kept = new Set(); // 只剩导入语句、但没敢删的文件
  const aliveOf = (f) => (front.modules.get(f) || "") + "\n" + (back.modules.get(f) || "");
  const exportsOf = (f) => (deleted.has(f) ? new Set() : texts.has(f) ? exportedNames(f, texts.get(f)) : null);

  for (let round = 0; round < 8; round++) {
    let changed = false;
    for (const f of code) {
      if (deleted.has(f) || f === ORDER) continue;
      const before = texts.get(f);
      const after = prune(f, before, aliveOf(f), exportsOf, before !== original.get(f));
      if (after !== before) { texts.set(f, after); changed = true; }
      if (f !== ENTRY && f !== ORDER && onlyImports(f, texts.get(f))) {
        // 原来就只有导入语句的文件（汇总入口）不是修剪空的，不碰。
        if (onlyImports(f, original.get(f)) || hasBareScriptImport(f, texts.get(f))) { kept.add(f); continue; }
        deleted.add(f); changed = true;
      }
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
  for (const f of kept) if (!deleted.has(f)) report.push(`没删    （只剩导入语句，但原来就是汇总入口或带着纯副作用的脚本导入，留给人看）  ${rel(f)}`);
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

// 写法上看得出没有副作用的表达式：字面量、函数、名字、由它们拼成的数组 / 对象 / 模板 / 运算，以及打包器标了 PURE 的调用。
// 函数调用、new、赋值、await、展开等一律算「看不出」。读属性按没有副作用算（不考虑 getter）。
function pureExpression(n) {
  if (!n) return true;
  switch (n.type) {
    case "NumericLiteral": case "StringLiteral": case "BooleanLiteral": case "NullLiteral": case "BigIntLiteral": case "RegExpLiteral":
    case "Identifier": case "ThisExpression": case "ArrowFunctionExpression": case "FunctionExpression":
      return true;
    case "TemplateLiteral": return n.expressions.every(pureExpression);
    case "ArrayExpression": return n.elements.every((e) => e === null || (e.type !== "SpreadElement" && pureExpression(e)));
    case "ObjectExpression":
      return n.properties.every((p) => p.type === "ObjectMethod" || (p.type === "ObjectProperty" && (!p.computed || pureExpression(p.key)) && pureExpression(p.value)));
    case "UnaryExpression": return n.operator !== "delete" && pureExpression(n.argument);
    case "BinaryExpression": case "LogicalExpression": return pureExpression(n.left) && pureExpression(n.right);
    case "ConditionalExpression": return pureExpression(n.test) && pureExpression(n.consequent) && pureExpression(n.alternate);
    case "MemberExpression": return pureExpression(n.object) && (!n.computed || pureExpression(n.property));
    case "ParenthesizedExpression": return pureExpression(n.expression);
    case "ClassExpression": return pureClass(n);
    case "CallExpression": case "NewExpression":
      return (n.leadingComments || []).some((c) => /[@#]__PURE__/.test(c.value)) && n.arguments.every((x) => x.type !== "SpreadElement" && pureExpression(x));
    default: return false;
  }
}
const pureClass = (n) => pureExpression(n.superClass) && n.body.body.every((m) => m.type !== "StaticBlock" && !(m.static && m.value && !pureExpression(m.value)) && !(m.computed && !pureExpression(m.key)));
function pureStatement(n) {
  if (n.type === "FunctionDeclaration" || n.type === "EmptyStatement") return true;
  if (n.type === "ClassDeclaration") return pureClass(n);
  if (n.type === "VariableDeclaration") return n.declarations.every((d) => pureExpression(d.init));
  return false;
}

// 一条顶层语句在加载时（不进函数体）直接碰到的宿主全局：窗口、文档、存储、定时器、网络等。
const HOST = new Set(["window", "document", "globalThis", "self", "localStorage", "sessionStorage", "indexedDB", "navigator", "location", "history",
  "customElements", "matchMedia", "addEventListener", "removeEventListener", "dispatchEvent", "fetch", "XMLHttpRequest", "WebSocket", "BroadcastChannel",
  "setTimeout", "setInterval", "requestAnimationFrame", "requestIdleCallback", "queueMicrotask", "performance", "caches", "Notification"]);
function touchesHostAtLoad(node) {
  let hit = false;
  const visit = (n) => {
    if (hit || !n || typeof n.type !== "string") return;
    if (/^(ArrowFunctionExpression|FunctionExpression|FunctionDeclaration|ObjectMethod|ClassMethod|ClassPrivateMethod)$/.test(n.type)) return;
    if (n.type === "Identifier" && HOST.has(n.name)) { hit = true; return; }
    for (const key of Object.keys(n)) {
      if (key === "loc" || key.endsWith("Comments")) continue;
      if (n.type === "MemberExpression" && key === "property" && !n.computed) continue;
      if ((n.type === "ObjectProperty") && key === "key" && !n.computed) continue;
      const value = n[key];
      if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value.type === "string") visit(value);
    }
  };
  visit(node);
  return hit;
}

// 产物的顶层语句，连同「抹掉打包器改名」之后的规范写法。只动两类名字，字符串、属性名、模板文本原样不动：
//   语句内部声明的局部名字（参数、局部变量、内层函数名）：按出现次序换成 _l0、_l1……打包器会因为别处少了代码而给它们换后缀（crest2 → crest），
//     但这只是换名，语句的意思不变；
//   顶层声明的名字：去掉 $数字 后缀（foo$1 → foo）。
function canonicalStatements(text) {
  const file = parse(text, { sourceType: "module" });
  const body = file.program.body;
  const indexOf = (pos) => { let lo = 0, hi = body.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (body[mid].start <= pos) lo = mid; else hi = mid - 1; } return lo; };
  const edits = body.map(() => []), locals = body.map(() => new Map());
  traverse(file, {
    Identifier(p) {
      if (!p.isReferencedIdentifier() && !p.isBindingIdentifier()) return;
      const { name, start, end } = p.node;
      const at = indexOf(start);
      const binding = p.scope.getBinding(name);
      let next;
      if (binding && binding.scope.block.type !== "Program") {
        const seen = locals[at];
        if (!seen.has(binding)) seen.set(binding, seen.size);
        next = `_l${seen.get(binding)}`;
      } else next = name.replace(/\$\d+$/, "");
      // 简写属性 { a } 里的 a 既是属性名又是值：改名时写成 a: 新名，和打包器的写法一致。
      const shorthand = p.parent.type === "ObjectProperty" && p.parent.shorthand && p.parent.value === p.node && p.parentPath.parent.type === "ObjectExpression";
      if (next !== name || shorthand) edits[at].push([start, end, shorthand ? `${p.parent.key.name}: ${next}` : next]);
    },
  });
  return body.map((node, i) => {
    let out = text.slice(node.start, node.end);
    for (const [s, e, t] of edits[i].sort((x, y) => y[0] - x[0])) out = out.slice(0, s - node.start) + t + out.slice(e - node.start);
    const pure = pureStatement(node);
    // 对先后顺序敏感的语句：表达式语句（纯为副作用而写），以及初始化时直接碰宿主全局的声明。
    // 其余带调用的常量初始化（const ids = LIST.map(...) 这类）只用到自己导入的东西，会随所在模块的先后一起挪动：
    // 删掉导入边以后，互不依赖的模块谁先谁后本来就会变，这不算行为变化；它们要是整条少了，照样归「看不出有没有副作用」。
    const ordered = node.type === "ExpressionStatement" || (!pure && touchesHostAtLoad(node));
    return { node, raw: text.slice(node.start, node.end), canon: out, pure, ordered };
  });
}

// 被删的选择器必需哪些类名和 id：只看括号外面的。:is() / :where() 里是「任一」，:not() 是「不是」，:has() 说的是后代，
// 方括号里是属性值，都不能当成这条选择器必须带的名字，一律不算。
function requiredNames(selector) {
  let out = "", depth = 0;
  for (const ch of selector) {
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (depth === 0) out += ch;
  }
  return [...out.matchAll(/[.#](-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]);
}

// 改完后的核对。返回 true 才算通过。
function verify(before, after) {
  let ok = true;
  const a = canonicalStatements(scriptOf(before)), b = canonicalStatements(scriptOf(after));
  const tally = (list) => { const m = new Map(); for (const s of list) m.set(s.canon, (m.get(s.canon) || 0) + 1); return m; };
  const ta = tally(a), tb = tally(b);
  const added = b.filter((s) => (tb.get(s.canon) || 0) > (ta.get(s.canon) || 0));
  const gone = a.filter((s) => (ta.get(s.canon) || 0) > (tb.get(s.canon) || 0));
  const show = (s) => s.raw.replace(/\s+/g, " ").slice(0, 150);
  const print = (s) => createHash("sha1").update(s.canon).digest("hex").slice(0, 10);
  console.log(`\n脚本：顶层语句 ${a.length} → ${b.length}，少了 ${gone.length} 条，多了 ${added.length} 条。`);
  if (added.length) { ok = false; for (const s of added) console.error(`  多：${show(s)}`); }
  const unsure = gone.filter((s) => !s.pure);
  for (const s of gone.filter((x) => x.pure)) console.log(`  少（纯声明，写法上看得出没有副作用）：${show(s)}`);
  const used = new Set();
  let blocked = 0;
  for (const s of unsure) {
    const id = print(s);
    if (ACCEPT_REMOVED.has(id)) { used.add(id); console.log(`  少（人工确认过是纯计算残留，指纹 ${id}）：${show(s)}`); }
    else { blocked++; console.error(`  少（看不出有没有副作用，没放行，指纹 ${id}）：${show(s)}`); }
  }
  if (blocked) { ok = false; console.error(`  有 ${blocked} 条少掉的语句看不出有没有副作用。逐条读过、确认没人依赖它的执行后，把指纹用 --accept-removed 传进来重跑；否则还原改动。`); }
  for (const id of ACCEPT_REMOVED) if (!used.has(id)) console.log(`  提醒：--accept-removed 里的指纹 ${id} 这次没有对上任何语句。`);
  // 对先后顺序敏感的语句（见 canonicalStatements），留下来的先后顺序不能变；少掉的已经在上面逐条过了。
  const effects = (list) => list.filter((s) => s.ordered).map((s) => s.canon);
  const ea = effects(a), eb = effects(b);
  const left = new Map(); for (const s of eb) left.set(s, (left.get(s) || 0) + 1);
  const kept = ea.filter((s) => { const n = left.get(s) || 0; if (n) left.set(s, n - 1); return n > 0; });
  if (JSON.stringify(kept) !== JSON.stringify(eb)) { ok = false; console.error("  对先后顺序敏感的顶层语句（表达式语句、初始化时碰窗口 / 文档 / 存储 / 定时器等的声明）先后顺序变了。"); }
  else console.log(`  对先后顺序敏感的顶层语句：改前 ${ea.length} 条，改后 ${eb.length} 条，留下来的先后顺序没变。`);
  const moved = b.filter((s) => !s.pure && !s.ordered).length;
  console.log(`  另有 ${moved} 条带调用的常量初始化不在上面这项里：它们只用自己导入的东西，随所在模块的先后一起挪动。`);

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
  // 被删的每条选择器：括号外必需的类名或 id，至少有一个在现存源码里按整词搜不到，才不可能命中在用页面。
  // 一个必需名字都没有（只有标签名，或名字全在 :is() 之类的括号里）的，判不了，算有风险。
  const live = [...walk(SRC), path.join(root, "index.html"), ...walk(path.join(root, "desktop"))]
    .filter((f) => /\.(jsx?|tsx?|mjs|html)$/.test(f) && fs.existsSync(f)).map((f) => fs.readFileSync(f, "utf8")).join("\n");
  const seen = new Map();
  const inLive = (name) => { if (NOT_CLASS.has(name)) return false; if (!seen.has(name)) seen.set(name, new RegExp(`(?<![\\w-])${name.replace(/-/g, "\\-")}(?![\\w-])`).test(live)); return seen.get(name); };
  const splitTop = (sel) => { const out = []; let depth = 0, cur = ""; for (const ch of sel) { if (ch === "(" || ch === "[") depth++; if (ch === ")" || ch === "]") depth--; if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out.map((x) => x.trim()).filter(Boolean); };
  let total = 0;
  const risky = [];
  postcss.parse(removed.join("\n")).walkRules((rule) => {
    if (rule.parent?.type === "atrule" && /keyframes/.test(rule.parent.name)) return;
    for (const sel of splitTop(rule.selector)) {
      total++;
      const need = requiredNames(sel);
      if (!need.length || need.every(inLive)) risky.push(sel);
    }
  });
  console.log(`  被删的选择器 ${total} 条，其中括号外必需的类名在现存源码里凑得齐（或没有必需类名）的 ${risky.length} 条${risky.length ? "：" : "。"}`);
  for (const sel of risky) console.error(`    ${sel.slice(0, 160)}`);
  if (risky.length) ok = false;
  const rest = rb.join("\n");
  const keyframes = [...new Set([...removed.join("\n").matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]))]
    .filter((k) => !new RegExp(`@keyframes\\s+${k}\\b`).test(rest) && new RegExp(`(?<![\\w-])${k}(?![\\w-])`).test(rest));
  const variables = [...new Set([...removed.join("\n").matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]))]
    .filter((v) => !new RegExp(`${v}\\s*:`).test(rest) && rest.includes(`var(${v}`));
  if (keyframes.length || variables.length) { ok = false; console.error(`  现存样式还在用、但定义被删了：关键帧 ${keyframes.join(" ") || "无"}；自定义属性 ${variables.join(" ") || "无"}`); }
  else console.log("  现存样式没有引用被删掉的关键帧或自定义属性。");
  console.log(ok ? "\n核对通过。" : "\n核对没过：要么按上面的提示逐条确认后重跑，要么用 git checkout 还原改动。");
  return ok;
}

await main();
