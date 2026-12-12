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
//   node scripts/prune-unbundled.mjs --write [--accept-removed=指纹,指纹] [--accept-moved=指纹,指纹] [--not-class=字样,字样]
//     真的改文件；改完重新打包并核对（见文件末尾 verify），原则是「可以少删，不许把拿不准的报成通过」：
//     脚本：顶层语句只许少、不许多。少掉的语句如果从写法上看不出没有副作用（函数调用、new、表达式语句等），核对直接失败，
//           并打印每条的指纹；人读过、确认只是没人用的纯计算残留后，用 --accept-removed 把指纹逐个传进来才放行。
//           表达式语句和初始化时碰窗口 / 文档 / 存储 / 定时器的声明，留下来的先后顺序不许变。
//           其余写法上不能确定纯的语句，只要换了相对先后，核对就失败：脚本证明不了换先后有没有关系，不自动放行任何一条；
//           人把这条语句和它越过的语句逐条看过后，用 --accept-moved 传指纹才放行。
//           指纹绑着语句所在的模块（换先后的还绑着它越过的语句），同一条出现几次就要传几次；认不出模块的要写成 指纹@模块路径；
//           换了先后的语句越过的语句里有认不出模块的，要写成 指纹@本条模块+越过的认不出的那条所在模块+……（核对会打印该怎么写）。
//           写进来的模块路径要核得上：那个模块的代码里要有结构相同的顶层语句（名字不算），不然不放行；路径里的 + 写成 %2B、% 写成 %25。
//           打包器标了 @__PURE__ 的调用不算纯；加载时读还没声明到的 let / const（暂时性死区）也不算纯。
//           两个模块里抹掉改名后长得一样的语句按「模块 + 写法」分身份；认不出模块的重复语句分不清谁是谁，按换了处理。
//           核对逻辑的测试在 tests/prune-unbundled.test.mjs。
//     样式：现存规则的内容和先后顺序都不变；被删的每条选择器，括号外必需的类名或 id 至少有一个在现存源码里搜不到。
//   删掉一批之后可能又空出新的（比如只剩一个没人用的辅助函数的文件），重复跑到「共约 0 行」为止。
import { build } from "vite";
import { parse } from "@babel/parser";
import babelTraverse from "@babel/traverse";
import postcss from "postcss";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = process.cwd();
const write = process.argv.includes("--write");
// --not-class=a,b：人工确认过这些字样在现存源码里不是类名（比如只是存储键的一段），样式核对时不算。
const flagList = (name) => new Set((process.argv.find((a) => a.startsWith(`--${name}=`)) || "").split("=")[1]?.split(",").filter(Boolean) || []);
const flagCounts = (name) => { const m = new Map(); for (const id of (process.argv.find((a) => a.startsWith(`--${name}=`)) || "").split("=")[1]?.split(",").filter(Boolean) || []) m.set(id, (m.get(id) || 0) + 1); return m; };
// --accept-removed=指纹,指纹：人工确认过这些少掉的语句只是纯计算残留。指纹由核对打印，绑着语句所在的模块；同一条出现几次就要传几次。
const ACCEPT_REMOVED = flagCounts("accept-removed");
// --accept-moved=指纹,指纹：人工确认过这些换了先后的初始化语句不依赖别的模块先执行、也不影响别的模块。
const ACCEPT_MOVED = flagCounts("accept-moved");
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
// 一个文件用了 src/ 里的什么。返回 [{ target, name }]：name 是导入的名字，"default" 是默认导入，"*" 是整个模块，null 是只为副作用导入。
// 认不出的动态加载直接抛错。每个文件都看，不拿「文件里有没有 src 字样」预先筛：路径可能是从别的文件导入的常量。
function usesOf(file, text, fromTests) {
  const out = [];
  let program;
  try { program = ast(file, text); } catch (error) { if (fromTests) return out; throw new Error(`解析不了 ${rel(file)}，无法确认它用了 src/ 里的什么`); }
  const inSrc = (spec) => { const target = resolveImport(file, spec); return target && target.startsWith(SRC + path.sep) && !(fromTests && /\.(jsx|tsx)$/.test(target)) ? target : null; };
  // 动态 import() 和 require()：路径写死的，整个模块都算在用。
  for (const call of dynamicLoads(program)) {
    const literal = staticPath(call.arg);
    if (literal === null) {
      // 服务端、脚本、桌面壳、扩展里：路径不是写死的动态加载一律停下（变量、别的文件里的常量都算），不猜它指向哪。
      // 测试里放宽：这种写法很常见（加载临时打包出来的文件），只在参数里直接提到 src 时停下。
      // 放宽的代价：测试里用变量间接指向 src/ 的动态导入认不出；被它依赖的导出如果被删，要等那条测试真跑到这一句才会失败。
      if (!fromTests || /(^|[^\w])src[\/"'`]/.test(text.slice(call.arg?.start ?? call.start, call.arg?.end ?? call.end)))
        throw new Error(`${rel(file)} 第 ${call.line} 行的动态加载路径不是写死的，脚本认不出它用了什么，先人工看`);
      continue;
    }
    const target = inSrc(literal);
    if (target) out.push({ target, name: "*" });
  }
  for (const node of program.body) {
    if (!["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration"].includes(node.type) || !node.source) continue;
    const target = inSrc(node.source.value);
    if (!target) continue;
    if (node.type === "ExportAllDeclaration" || node.specifiers.some((x) => x.type === "ImportNamespaceSpecifier")) out.push({ target, name: "*" });
    else if (!node.specifiers.length) out.push({ target, name: null });
    else for (const x of node.specifiers) out.push({ target, name: x.type === "ImportDefaultSpecifier" ? "default" : (x.imported || x.local).name });
  }
  return out;
}

// 服务端等目录和测试从 src/ 导入了什么：拼成一个入口，让同一套摇树去算。
function serverEntry() {
  const lines = [], uses = [];
  let n = 0;
  for (const dir of [...USER_DIRS, "tests"])
    for (const file of walk(path.join(root, dir))) {
      if (!CODE.test(file)) continue;
      for (const use of usesOf(file, fs.readFileSync(file, "utf8"), dir === "tests")) {
        const from = JSON.stringify(use.target);
        if (use.name === "*") lines.push(`export * as ns${n++} from ${from};`);
        else if (use.name === null) lines.push(`import ${from};`);
        else { const local = `u${n++}`; lines.push(`import { ${use.name} as ${local} } from ${from};`); uses.push(local); }
      }
    }
  return `${lines.join("\n")}\nexport const used = [${uses.join(", ")}];\n`;
}

// 动态加载的参数是不是写死的路径：字符串字面量、没有插值的模板，或者「写死的路径 + ?查询串」（测试用查询串绕开模块缓存）。
// 是就返回路径（去掉查询串），不是返回 null。
function staticPath(arg) {
  if (arg?.type === "StringLiteral") return arg.value.split("?")[0];
  if (arg?.type !== "TemplateLiteral") return null;
  const head = arg.quasis[0].value.cooked;
  if (!arg.expressions.length || head.includes("?")) return head.split("?")[0];
  return null;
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
// 修剪后只剩导入语句的文件能不能整个删。导入一个模块就会执行它，不管带不带名字，所以只在剩下的导入都属于下面两种时才删：
//   样式（import "./x.css"）：那正是要清掉的死组件样式，后果由样式核对把关；
//   第三方包（import React from "react"）：包由别的在用模块照样加载。
// 还导入着项目里别的脚本（相对路径，带不带名字都算）的不删，留给人看。原来就只有导入语句的文件（汇总入口）也不删。
function removableWhenEmpty(before, after, file = "x.jsx") {
  const imports = (text) => ast(file, text).body;
  if (imports(before).every((n) => n.type === "ImportDeclaration")) return false;
  return imports(after).every((n) => n.type === "ImportDeclaration" && (n.source.value.endsWith(".css") || !/^[./]/.test(n.source.value)));
}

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
        if (!removableWhenEmpty(original.get(f), texts.get(f), f)) { kept.add(f); continue; }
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
  for (const f of kept) if (!deleted.has(f)) report.push(`没删    （只剩导入语句，但原来就是汇总入口，或还导入着项目里别的脚本，留给人看）  ${rel(f)}`);
  console.log(report.sort().join("\n"));
  console.log(`\n合计：删 ${deleted.size} 个代码文件、${orphanCss.length} 个样式文件，共约 ${removed} 行。`);
  if (!write) { console.log("（只打印，没改文件；加 --write 才改）"); return; }

  for (const f of code) {
    if (deleted.has(f)) fs.rmSync(f);
    else if (texts.get(f) !== original.get(f)) fs.writeFileSync(f, texts.get(f));
  }
  for (const f of orphanCss) fs.rmSync(f);

  const again = await rendered({ build: { write: false, minify: false } });
  if (!verify(front.result, again.result, front.modules, again.modules).ok) process.exitCode = 1;
}

const outputs = (result) => [].concat(result).flatMap((x) => x.output);
const scriptOf = (result) => outputs(result).filter((o) => o.type === "chunk").map((o) => o.code).join("\n");
const styleOf = (result) => outputs(result).filter((o) => o.type === "asset" && o.fileName.endsWith(".css")).map((o) => String(o.source)).join("\n");

// 写法上就能确定求值没有副作用的表达式。宁可判严：只认字面量、函数、单个名字，以及由它们拼成的数组 / 对象。下面这些都算「看不出」：
//   函数调用、new（打包器标了 PURE 的也算：调用总要执行被调的函数，读被调的属性还可能触发 getter 或 Proxy，标记只是打包器的说法，#149 DW149-P1-01）、赋值、await、展开；读属性（可能触发 getter 或 Proxy）；计算属性名里不是字面量的；
//   会做类型转换的运算（+ - ~、算术和比较、模板里插值）作用在不是字面量的东西上。
const LITERAL = new Set(["NumericLiteral", "StringLiteral", "BooleanLiteral", "NullLiteral", "BigIntLiteral", "RegExpLiteral"]);
// 字面量之间的运算（含模板插值、计算属性名转字符串）：只认数字、字符串、布尔、null 参与的，且只认下面这些运算符。
// BigInt 参与的不认（1n / 0n 抛 RangeError，+1n、1n + 1 抛 TypeError）；正则参与的不认（转字符串要调 RegExp.prototype 上可能被改过的方法）；
// in、instanceof 右边不是对象会抛 TypeError，不认。
const PRIMITIVE = new Set(["NumericLiteral", "StringLiteral", "BooleanLiteral", "NullLiteral"]);
const SAFE_UNARY = new Set(["-", "+", "!", "~"]);
const SAFE_BINARY = new Set(["+", "-", "*", "/", "%", "**", "|", "&", "^", "<<", ">>", ">>>", "==", "!=", "===", "!==", "<", "<=", ">", ">="]);
const primitiveOnly = (n) => !!n && (PRIMITIVE.has(n.type) || (n.type === "TemplateLiteral" && n.expressions.every(primitiveOnly))
  || (n.type === "UnaryExpression" && SAFE_UNARY.has(n.operator) && primitiveOnly(n.argument))
  || (n.type === "BinaryExpression" && SAFE_BINARY.has(n.operator) && primitiveOnly(n.left) && primitiveOnly(n.right)));
const literalOnly = (n) => !!n && (LITERAL.has(n.type) || primitiveOnly(n));
const pureKey = (p) => !p.computed || primitiveOnly(p.key) || p.key.type === "BigIntLiteral";
function pureExpression(n) {
  if (!n) return true;
  if (literalOnly(n)) return true;
  switch (n.type) {
    // 单个名字：这里只按写法放行；它是不是产物里声明过的名字，由 canonicalStatements 结合作用域再判（没有声明的自由名字不算纯）。
    case "Identifier": case "ThisExpression": case "ArrowFunctionExpression": case "FunctionExpression":
      return true;
    case "ArrayExpression": return n.elements.every((e) => e === null || (e.type !== "SpreadElement" && pureExpression(e)));
    case "ObjectExpression":
      return n.properties.every((p) => (p.type === "ObjectMethod" && pureKey(p)) || (p.type === "ObjectProperty" && pureKey(p) && pureExpression(p.value)));
    case "UnaryExpression": return ["typeof", "void", "!"].includes(n.operator) && pureExpression(n.argument);
    case "BinaryExpression": return ["===", "!=="].includes(n.operator) && pureExpression(n.left) && pureExpression(n.right);
    case "LogicalExpression": return pureExpression(n.left) && pureExpression(n.right);
    case "ConditionalExpression": return pureExpression(n.test) && pureExpression(n.consequent) && pureExpression(n.alternate);
    case "ParenthesizedExpression": return pureExpression(n.expression);
    case "ClassExpression": return pureClass(n);
    default: return false;
  }
}
// 类：不能有父类（求值父类可能触发读取，父类不是构造函数还会抛错）、静态块、装饰器；静态字段的初始值和所有计算成员名都要过上面的判断。
const pureClass = (n) => !n.superClass && !(n.decorators || []).length
  && n.body.body.every((m) => m.type !== "StaticBlock" && !(m.decorators || []).length && pureKey(m) && !(m.static && m.value && !pureExpression(m.value)));
// 顶层语句：函数声明、类声明、「单个名字 = 纯表达式」的变量声明。解构声明（模式里可能有计算属性名和默认值）一律算看不出。
function pureStatement(n) {
  if (n.type === "FunctionDeclaration" || n.type === "EmptyStatement") return true;
  if (n.type === "ClassDeclaration") return pureClass(n);
  if (n.type === "VariableDeclaration") return n.declarations.every((d) => d.id.type === "Identifier" && pureExpression(d.init));
  return false;
}

// 一条顶层语句在加载时会执行到的调用（不进普通函数体；但直接当参数传给别的调用的函数算，像 LIST.map((x) => f(x)) 里的 f）。
// 返回每个调用的被调写法，如 "Object.freeze"、"new Map"、".map"（方法调用只记方法名）、"register"。
const BUILTIN_NAMESPACE = new Set(["Object", "Array", "JSON", "Math", "Number", "String", "Symbol", "Reflect", "Intl", "Date", "Promise"]);
function loadTimeCalls(node) {
  const out = [];
  const isFn = (n) => /^(ArrowFunctionExpression|FunctionExpression)$/.test(n?.type);
  const name = (c) => c.type === "Identifier" ? c.name
    : c.type === "MemberExpression" && !c.computed && c.property.type === "Identifier"
      ? (c.object.type === "Identifier" && BUILTIN_NAMESPACE.has(c.object.name) ? `${c.object.name}.${c.property.name}` : `.${c.property.name}`)
    : "（复杂写法）";
  const visit = (n, inCallArg = false) => {
    if (!n || typeof n.type !== "string") return;
    if (/^(FunctionDeclaration|ObjectMethod|ClassMethod|ClassPrivateMethod)$/.test(n.type)) return;
    if (isFn(n) && !inCallArg) return;
    if (n.type === "CallExpression" || n.type === "NewExpression") {
      out.push((n.type === "NewExpression" ? "new " : "") + name(n.callee));
      visit(n.callee);
      for (const arg of n.arguments) visit(isFn(arg) ? arg.body : arg, false), isFn(arg) && arg.params.forEach((x) => visit(x));
      return;
    }
    if (n.type === "TaggedTemplateExpression") out.push("（标签模板）");
    for (const key of Object.keys(n)) {
      if (key === "loc" || key.endsWith("Comments")) continue;
      const value = n[key];
      if (Array.isArray(value)) value.forEach((x) => visit(x)); else if (value && typeof value.type === "string") visit(value);
    }
  };
  visit(node);
  return out;
}
// 两个序列里共同的元素，哪些换了相对先后：去掉最少的元素让剩下的在两边顺序一致（最长公共子序列），被去掉的就是「挪了位置」的。
function movedOutOfOrder(before, after) {
  const pos = new Map(before.map((x, i) => [x, i]));
  const seq = after.filter((x) => pos.has(x)).map((x) => pos.get(x));
  // 最长上升子序列（序列里没有重复元素）
  const tails = [], prev = new Array(seq.length).fill(-1), at = [];
  seq.forEach((v, i) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (seq[tails[mid]] < v) lo = mid + 1; else hi = mid; }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i; at[i] = lo;
  });
  const keep = new Set();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) keep.add(seq[i]);
  return before.filter((x, i) => pos.get(x) === i && seq.includes(i) && !keep.has(i));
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
  const edits = body.map(() => []), locals = body.map(() => new Map()), freeAtLoad = body.map(() => false);
  traverse(file, {
    Identifier(p) {
      if (!p.isReferencedIdentifier() && !p.isBindingIdentifier()) return;
      const { name, start, end } = p.node;
      const at = indexOf(start);
      const binding = p.scope.getBinding(name);
      // 没有在产物里声明的自由名字（全局）在加载时被读到：全局可以是 getter，也可能没定义而抛错，这条语句就不能算纯。
      // 函数体里的不算，函数没被调用就不会读。undefined、NaN、Infinity 是语言规定改不了的。
      if (!binding && p.isReferencedIdentifier() && !["undefined", "NaN", "Infinity"].includes(name) && !p.getFunctionParent()) freeAtLoad[at] = true;
      // 加载时读还没初始化的 let / const / class（暂时性死区）会抛 ReferenceError，同样不算纯：const a = typeof b; const b = 1;
      if (binding && p.isReferencedIdentifier() && !p.getFunctionParent() && ["let", "const"].includes(binding.kind) && start < binding.path.node.end) freeAtLoad[at] = true;
      let next;
      if (binding && binding.scope.block.type !== "Program") {
        const seen = locals[at];
        if (!seen.has(binding)) seen.set(binding, seen.size);
        next = `_l${seen.get(binding)}`;
      } else if (binding) next = name.replace(/\$\d+$/, ""); // 只有确认是顶层声明的名字才去 $数字；没有声明的自由名字（全局）原样不动
      else next = name;
      // 简写属性里的名字既是属性名又是值或绑定：{ a }（对象）、const { a } = x、({ a = 1 }) => …（解构）。
      // 一律写成「属性名: 新名」，属性名原样保留，只换绑定的名字；不然读不同属性的两段解构会被归成一样。
      const prop = p.parent.type === "ObjectProperty" ? p.parent : p.parent.type === "AssignmentPattern" && p.parent.left === p.node && p.parentPath.parent.type === "ObjectProperty" ? p.parentPath.parent : null;
      const shorthand = !!prop && prop.shorthand && !prop.computed && prop.key.type === "Identifier" && prop.key.name === name;
      if (next !== name || shorthand) edits[at].push([start, end, shorthand ? `${prop.key.name}: ${next}` : next]);
    },
  });
  return body.map((node, i) => {
    let out = text.slice(node.start, node.end);
    for (const [s, e, t] of edits[i].sort((x, y) => y[0] - x[0])) out = out.slice(0, s - node.start) + t + out.slice(e - node.start);
    const pure = pureStatement(node) && !freeAtLoad[i];
    // 对先后顺序敏感的语句：表达式语句（纯为副作用而写），以及初始化时直接碰宿主全局的声明。
    // 这些语句留下来的相对先后必须不变。其余看不出没有副作用的语句换没换先后，在 verify 里另外逐条过。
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
// 给每条顶层语句标上它来自哪个模块：在各模块摇树后的代码里找这条语句的原文。找不到的（打包器收尾时又改写过）
// 如果前后相邻的语句来自同一个模块，就归到那个模块；第三方包统一写成 node_modules/ 开头，免得指纹跟着安装位置变。
const UNKNOWN_MODULE = "（认不出模块）";
const moduleLabel = (f) => (f.includes("/node_modules/") ? `node_modules/${f.split("/node_modules/").pop()}` : rel(f));
// 语句的结构：节点种类、运算符、字面量的值，名字一律抹成 I（打包器会给局部名字和顶层名字改名）。
// 人工确认时写的模块路径，要在那个模块的代码里找到同样结构的顶层语句才算对得上（#149，DW149-P2-01）。
function shapeOf(node) {
  const parts = [];
  const skip = new Set(["loc", "start", "end", "extra", "range", "leadingComments", "trailingComments", "innerComments", "type"]);
  const visit = (n) => {
    if (!n || typeof n.type !== "string") return;
    if (n.type === "Identifier") { parts.push("I"); return; }
    parts.push(n.type);
    for (const key of Object.keys(n)) {
      if (skip.has(key)) continue;
      const v = n[key];
      if (Array.isArray(v)) { parts.push("["); v.forEach(visit); parts.push("]"); }
      else if (v && typeof v.type === "string") visit(v);
      else if (v !== null && typeof v === "object") parts.push(`${key}=${JSON.stringify(v)}`);
      else if (v !== undefined && v !== null) parts.push(`${key}=${JSON.stringify(v)}`);
    }
  };
  visit(node);
  return parts.join(" ");
}
// 一个模块（摇树后的代码）里所有顶层语句的结构；export 包着的声明按声明本身算，import 不算。解析不了的模块当作没有语句。
function moduleShapes(code) {
  let body;
  try { body = parse(code, { sourceType: "module" }).program.body; } catch { return new Set(); }
  const out = new Set();
  for (const n of body) {
    if (n.type === "ImportDeclaration") continue;
    const inner = (n.type === "ExportNamedDeclaration" || n.type === "ExportDefaultDeclaration") && n.declaration && /Declaration$/.test(n.declaration.type) ? n.declaration : n;
    out.add(shapeOf(inner));
  }
  return out;
}
// 确认写法里的模块路径：+ 是分隔符，路径本身带 + 的写成 %2B，带 % 的写成 %25。
const encodePath = (p) => p.replace(/%/g, "%25").replace(/\+/g, "%2B");
const decodePath = (p) => { if (/%(?![0-9A-Fa-f]{2})/.test(p)) return null; try { return decodeURIComponent(p); } catch { return null; } };
function tagModules(list, modules) {
  const label = moduleLabel;
  // 模块里的代码和最终产物排版不同（引号、空白），比之前先抹平。
  const flat = (t) => t.replace(/\s+/g, "").replace(/'/g, '"');
  const entries = [...modules].map(([f, code], order) => ({ name: label(f), code, flat: flat(code), order }));
  const strings = (node) => { const out = []; const visit = (n) => { if (!n || typeof n.type !== "string" || out.length >= 5) return; if (n.type === "StringLiteral" && n.value.length >= 4) out.push(n.value); for (const k of Object.keys(n)) { if (k === "loc" || k.endsWith("Comments")) continue; const v = n[k]; if (Array.isArray(v)) v.forEach(visit); else if (v && typeof v.type === "string") visit(v); } }; visit(node); return out; };
  const pending = [];
  for (const s of list) {
    const raw = flat(s.raw);
    // 整条原文找；找不到再按「去掉句末分号的表达式」找（名字没人用的声明，打包器收尾时只留下了表达式）。
    let hits = entries.filter((e) => e.flat.includes(raw));
    if (!hits.length && s.node.type === "ExpressionStatement") hits = entries.filter((e) => e.flat.includes(raw.replace(/;$/, "")));
    s.module = hits.length === 1 ? hits[0].name : null;
    s.order = hits.length === 1 ? hits[0].order : null;
    if (!s.module) pending.push(s);
  }
  // 还认不出的（局部名字被打包器改过）：用语句里的字符串字面量找候选模块，再用前后相邻语句的模块位置夹一下。
  for (const s of pending) {
    const i = list.indexOf(s);
    let p = i - 1, n = i + 1;
    while (p >= 0 && list[p].order === null) p--;
    while (n < list.length && list[n].order === null) n++;
    const lo = p >= 0 ? list[p].order : 0, hi = n < list.length ? list[n].order : entries.length - 1;
    const words = strings(s.node);
    const hits = entries.filter((e) => e.order >= lo && e.order <= hi && e.code && (words.length ? words.every((w) => e.code.includes(w)) : lo === hi));
    s.module = hits.length === 1 ? hits[0].name : UNKNOWN_MODULE;
  }
  return list;
}

// 改完后的核对。返回 { ok, removed, moved }，ok 为 true 才算通过。
// options 给测试用：acceptRemoved / acceptMoved（指纹 → 次数）、notClass、quiet（不打印）；不传就用命令行参数。
function verify(before, after, modulesBefore = new Map(), modulesAfter = modulesBefore, options = {}) {
  const acceptRemoved = options.acceptRemoved || ACCEPT_REMOVED, acceptMoved = options.acceptMoved || ACCEPT_MOVED, notClass = options.notClass || NOT_CLASS;
  const out = options.quiet ? { log() {}, error() {} } : console;
  let ok = true;
  const a = tagModules(canonicalStatements(scriptOf(before)), modulesBefore), b = tagModules(canonicalStatements(scriptOf(after)), modulesAfter);
  const tally = (list) => { const m = new Map(); for (const s of list) m.set(s.canon, (m.get(s.canon) || 0) + 1); return m; };
  const ta = tally(a), tb = tally(b);
  const added = b.filter((s) => (tb.get(s.canon) || 0) > (ta.get(s.canon) || 0));
  const gone = a.filter((s) => (ta.get(s.canon) || 0) > (tb.get(s.canon) || 0));
  const show = (s) => s.raw.replace(/\s+/g, " ").slice(0, 150);
  const sha = (text) => createHash("sha1").update(text).digest("hex").slice(0, 10);
  // 确认用的指纹绑着语句所在的模块；一个指纹确认一次出现。指纹认不清的东西不能只凭指纹确认，要由人把归属补上：
  //   这条语句认不出模块：写成「指纹@模块路径」；
  //   换了先后的语句越过的语句里有认不出模块的：写成「指纹@本条模块+越过的第 1 条认不出的所在模块+……」，个数要对上（按打印的次序）。
  // 第一个 @ 之后才是路径（第三方包的作用域名里也有 @）；路径里的 + 写成 %2B、% 写成 %25。
  // 写进来的每个路径都要核：本条模块认得出时只认它自己；认不出的，那个模块（改前产物的少掉语句按改前，换先后的按改后）
  // 的代码里要有同样结构的顶层语句（#149，DW149-P2-01）。只核得了「那个模块里有这样一条」，同一模块里结构相同的语句分不清。
  const shapeCache = new Map();
  const codeByLabel = (modules) => new Map([...modules].map(([f, code]) => [moduleLabel(f), code]));
  const sides = { before: codeByLabel(modulesBefore), after: codeByLabel(modulesAfter) };
  const holds = (side, label, stmt) => {
    const code = sides[side].get(label);
    if (typeof code !== "string") return false;
    const key = `${side}\u0000${label}`;
    if (!shapeCache.has(key)) shapeCache.set(key, moduleShapes(code));
    return shapeCache.get(key).has(shapeOf(stmt.node));
  };
  const take = (budget, s, id, crossed = [], side = "before") => {
    const blind = crossed.filter((x) => x.module === UNKNOWN_MODULE);
    if (s.module !== UNKNOWN_MODULE && !blind.length) { const n = budget.get(id) || 0; if (n > 0) budget.set(id, n - 1); return n > 0; }
    for (const [token, n] of budget) {
      const at = token.indexOf("@");
      if (n <= 0 || at < 0 || token.slice(0, at) !== id) continue;
      const paths = token.slice(at + 1).split("+").map(decodePath);
      if (paths.some((x) => !x)) continue;
      const [own, ...others] = paths;
      if (s.module !== UNKNOWN_MODULE ? own !== s.module : !holds(side, own, s)) continue;
      if (others.length !== blind.length || !others.every((m, k) => holds(side, m, blind[k]))) continue;
      budget.set(token, n - 1);
      return true;
    }
    return false;
  };
  const howToAccept = (s, id, crossed = []) => {
    const blind = crossed.filter((x) => x.module === UNKNOWN_MODULE).length;
    if (s.module !== UNKNOWN_MODULE && !blind) return id;
    return `${id}@${s.module === UNKNOWN_MODULE ? "<本条所在模块>" : encodePath(s.module)}${"+<越过的认不出模块的那条所在模块>".repeat(blind)}`;
  };
  out.log(`\n脚本：顶层语句 ${a.length} → ${b.length}，少了 ${gone.length} 条，多了 ${added.length} 条。`);
  if (added.length) { ok = false; for (const s of added) out.error(`  多：${show(s)}`); }
  for (const s of gone.filter((x) => x.pure)) out.log(`  少（纯声明，写法上确定没有副作用）：${show(s)}`);
  const removedBudget = new Map(acceptRemoved), removed = [];
  let blocked = 0;
  for (const s of gone.filter((x) => !x.pure)) {
    const id = sha(`${s.module}\n${s.canon}`);
    const accepted = take(removedBudget, s, id);
    removed.push({ id, module: s.module, text: s.raw, accepted });
    if (accepted) out.log(`  少（人工确认过是纯计算残留，指纹 ${id}，${s.module}）：${show(s)}`);
    else { blocked++; out.error(`  少（看不出有没有副作用，没放行，确认时写 ${howToAccept(s, id)}，${s.module}）：${show(s)}`); }
  }
  if (blocked) { ok = false; out.error(`  有 ${blocked} 条少掉的语句看不出有没有副作用。逐条读过、确认没人依赖它的执行后，把指纹用 --accept-removed 传进来重跑（认不出模块的写成 指纹@模块路径，路径要在那个模块里核得到这条语句）；否则还原改动。`); }
  for (const [id, n] of removedBudget) if (n > 0) out.log(`  提醒：--accept-removed 里的 ${id} 有 ${n} 次没有对上任何语句。`);

  // 表达式语句、初始化时直接碰宿主全局的声明（见 canonicalStatements）：留下来的先后顺序不许变，没有人工放行这一说。
  const effects = (list) => list.filter((s) => s.ordered).map((s) => s.canon);
  const ea = effects(a), eb = effects(b);
  const left = new Map(); for (const s of eb) left.set(s, (left.get(s) || 0) + 1);
  const keptOrder = ea.filter((s) => { const n = left.get(s) || 0; if (n) left.set(s, n - 1); return n > 0; });
  if (JSON.stringify(keptOrder) !== JSON.stringify(eb)) { ok = false; out.error("  对先后顺序敏感的顶层语句（表达式语句、初始化时碰窗口 / 文档 / 存储 / 定时器等的声明）先后顺序变了。"); }
  else out.log(`  对先后顺序敏感的顶层语句：改前 ${ea.length} 条，改后 ${eb.length} 条，留下来的先后顺序没变。`);

  // 其余写法上不能确定纯的语句（带调用、读属性的常量初始化等）：删掉导入边以后，互不依赖的模块谁先谁后会变。
  // 脚本证明不了两条这样的语句换了先后有没有关系（被调的函数可能改共享状态，读属性可能是依赖那份状态的 getter），
  // 所以不自动放行任何一条：找出真正换了相对位置的语句，连同它越过的语句一起打印，人逐条确认后用 --accept-moved 传指纹。
  // 指纹绑着「这条语句 + 它越过的那些语句」：以后越过的东西变了，旧的确认不再有效。
  // 身份键：模块 + 同一模块里同一规范写法的第几次出现 + 规范写法。不带模块的话，两个模块里长得一样的语句
  // （const cache$2 = new Map() 和 const cache$3 = new Map()，抹掉后缀后相同）互换位置会被认成没换。
  // 身份认不清的一律按换了处理：同一规范写法出现不止一次、其中有认不出模块的（分不清谁是谁）；
  // 或者模块归属前后对不上（改后的身份键在改前找不到，又不是多出来的语句）。它们越过了哪些语句，退回按规范写法的出现次序估。
  const impure = (list) => list.filter((s) => !s.pure);
  const keyed = (list, withModule) => { const n = new Map(); return list.map((s) => { const base = withModule ? `${s.module}\u0000${s.canon}` : s.canon; const k = n.get(base) || 0; n.set(base, k + 1); return `${k}\u0000${base}`; }); };
  const ia = impure(a), ib = impure(b), ka = keyed(ia, true), kb = keyed(ib, true), oa = keyed(ia, false), ob = keyed(ib, false);
  const posA = new Map(ka.map((k, i) => [k, i])), posOA = new Map(oa.map((k, i) => [k, i]));
  const tia = tally(ia), tib = tally(ib), addedCanon = new Set(added.map((s) => s.canon));
  const blindCanon = new Set([...ia, ...ib].filter((s) => s.module === UNKNOWN_MODULE && ((tia.get(s.canon) || 0) > 1 || (tib.get(s.canon) || 0) > 1)).map((s) => s.canon));
  const unclear = (i) => blindCanon.has(ib[i].canon) || (!posA.has(kb[i]) && !addedCanon.has(ib[i].canon));
  const movedKeys = new Set(movedOutOfOrder(ka, kb));
  // 第 i 条越过了哪些：两边都找得到的语句里，和它的相对先后改前改后不一致的。
  const crossedBy = (i, keysA, keysB, posKA) => posKA.has(keysB[i]) ? ib.filter((s, j) => j !== i && posKA.has(keysB[j]) && (posKA.get(keysB[j]) < posKA.get(keysB[i])) !== (j < i)) : [];
  const moveBudget = new Map(acceptMoved), moved = [];
  let confirmed = 0, stuck = 0;
  ib.forEach((s, i) => {
    const blurred = unclear(i);
    if (!blurred && !movedKeys.has(kb[i])) return;
    const crossed = blurred ? crossedBy(i, oa, ob, posOA) : crossedBy(i, ka, kb, posA);
    const id = sha(`${s.module}\n${s.canon}\n--\n${crossed.map((x) => `${x.module}\n${x.canon}`).sort().join("\n")}`);
    const accepted = take(moveBudget, s, id, crossed, "after");
    moved.push({ id, module: s.module, text: s.raw, crossed: crossed.map((x) => ({ module: x.module, text: x.raw })), accepted });
    const summary = new Map(); for (const x of crossed) summary.set(x.module, (summary.get(x.module) || 0) + 1);
    out.log(`  换了先后${blurred ? "（身份认不清，按换了处理）" : ""}（${accepted ? "人工确认过" : "没放行"}，指纹 ${id}，${s.module}，加载时调用 ${[...new Set(loadTimeCalls(s.node))].join(" ") || "无"}）：${show(s)}`);
    out.log(`    它越过了 ${crossed.length} 条：${[...summary].map(([m, n]) => `${m}×${n}`).join("、") || "无"}`);
    if (accepted) confirmed++;
    else { stuck++; out.error(`    确认时写：${howToAccept(s, id, crossed)}`); for (const x of crossed) out.error(`      ${x.module}：${show(x)}`); }
  });
  out.log(`  写法上不能确定纯的顶层语句共 ${ib.length} 条，其中换了相对先后的 ${moved.length} 条：人工确认的 ${confirmed} 条，没放行的 ${stuck} 条。`);
  if (stuck) { ok = false; out.error("  没放行的逐条看：这条语句和它越过的每一条，执行时读不读、改不改对方用到的状态。确认无关后把指纹用 --accept-moved 传进来重跑。"); }
  for (const [id, n] of moveBudget) if (n > 0) out.log(`  提醒：--accept-moved 里的 ${id} 有 ${n} 次没有对上任何语句。`);

  // 样式：现存规则必须是原来规则的子序列（内容、先后都不变）。
  const rules = (text) => postcss.parse(text).nodes.map((n) => n.toString());
  const ra = rules(styleOf(before)), rb = rules(styleOf(after));
  const removedRules = [];
  let i = 0, subsequence = true;
  for (const r of rb) {
    while (i < ra.length && ra[i] !== r) removedRules.push(ra[i++]);
    if (i >= ra.length) { subsequence = false; out.error(`  样式：这条规则是新出现的或换了位置：${r.slice(0, 160)}`); break; }
    i++;
  }
  removedRules.push(...ra.slice(i));
  if (!subsequence) ok = false;
  out.log(`样式：顶层规则 ${ra.length} → ${rb.length}，删掉 ${removedRules.length} 条；现存规则内容和先后顺序${subsequence ? "都没变" : "变了"}。`);
  // 被删的每条选择器：括号外必需的类名或 id，至少有一个在现存源码里按整词搜不到，才不可能命中在用页面。
  // 一个必需名字都没有（只有标签名，或名字全在 :is() 之类的括号里）的，判不了，算有风险。
  const live = [...walk(SRC), path.join(root, "index.html"), ...walk(path.join(root, "desktop"))]
    .filter((f) => /\.(jsx?|tsx?|mjs|html)$/.test(f) && fs.existsSync(f)).map((f) => fs.readFileSync(f, "utf8")).join("\n");
  const seen = new Map();
  const inLive = (name) => { if (notClass.has(name)) return false; if (!seen.has(name)) seen.set(name, new RegExp(`(?<![\\w-])${name.replace(/-/g, "\\-")}(?![\\w-])`).test(live)); return seen.get(name); };
  const splitTop = (sel) => { const out = []; let depth = 0, cur = ""; for (const ch of sel) { if (ch === "(" || ch === "[") depth++; if (ch === ")" || ch === "]") depth--; if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out.map((x) => x.trim()).filter(Boolean); };
  let total = 0;
  const risky = [];
  postcss.parse(removedRules.join("\n")).walkRules((rule) => {
    if (rule.parent?.type === "atrule" && /keyframes/.test(rule.parent.name)) return;
    for (const sel of splitTop(rule.selector)) {
      total++;
      const need = requiredNames(sel);
      if (!need.length || need.every(inLive)) risky.push(sel);
    }
  });
  out.log(`  被删的选择器 ${total} 条，其中括号外必需的类名在现存源码里凑得齐（或没有必需类名）的 ${risky.length} 条${risky.length ? "：" : "。"}`);
  for (const sel of risky) out.error(`    ${sel.slice(0, 160)}`);
  if (risky.length) ok = false;
  const rest = rb.join("\n");
  const keyframes = [...new Set([...removedRules.join("\n").matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]))]
    .filter((k) => !new RegExp(`@keyframes\\s+${k}\\b`).test(rest) && new RegExp(`(?<![\\w-])${k}(?![\\w-])`).test(rest));
  const variables = [...new Set([...removedRules.join("\n").matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]))]
    .filter((v) => !new RegExp(`${v}\\s*:`).test(rest) && rest.includes(`var(${v}`));
  if (keyframes.length || variables.length) { ok = false; out.error(`  现存样式还在用、但定义被删了：关键帧 ${keyframes.join(" ") || "无"}；自定义属性 ${variables.join(" ") || "无"}`); }
  else out.log("  现存样式没有引用被删掉的关键帧或自定义属性。");
  out.log(ok ? "\n核对通过。" : "\n核对没过：要么按上面的提示逐条确认后重跑，要么用 git checkout 还原改动。");
  return { ok, removed, moved };
}

export { pureStatement, pureExpression, canonicalStatements, requiredNames, dynamicLoads, staticPath, usesOf, removableWhenEmpty, loadTimeCalls, movedOutOfOrder, verify };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
