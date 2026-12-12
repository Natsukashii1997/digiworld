// 修剪脚本（scripts/prune-unbundled.mjs）的核对逻辑：这些判断一旦放松，「核对通过」就不再可信。
// 用例来自 #147 的三轮工程审查（DW147-P1-01、P2-01、P2-02、P2-03、P2-05、P2-06）：每条都是一种「删了或挪了有用的东西却没被拦下」的路径。
// 后半部分直接喂给核对器两份模拟产物，看它放不放行。
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { parse } from "@babel/parser";
import {
  canonicalStatements, requiredNames, dynamicLoads, staticPath, usesOf, removableWhenEmpty, loadTimeCalls, movedOutOfOrder, verify,
} from "../scripts/prune-unbundled.mjs";

const statement = (code) => parse(code, { sourceType: "module" }).program.body[0];
// 最后一条语句算不算「写法上确定没有副作用」（前面的语句只是给它提供声明过的名字）
const pure = (code) => canonicalStatements(code).at(-1).pure;
const canon = (code) => canonicalStatements(code).map((s) => s.canon).join("\n");

test("少掉的语句：只有写法上确定没有副作用的才算纯", () => {
  for (const code of [
    "function f() { sideEffect(); }",
    "function f() { return missingGlobal; }", // 函数体不执行，里面读什么都不算
    "const a = 1;",
    'const a = [1, "x", { k: () => sideEffect(), m() {} }];',
    "class A { m() {} static x = 1; }",
    "const b = 1;\nconst a = b;", // b 是产物里声明过的名字
    "const b = 1;\nconst a = typeof b === 'undefined' ? 1 : 2;",
    "const a = undefined;",
  ]) assert.equal(pure(code), true, code);
});

test("少掉的语句：调用、读属性、计算属性名、解构、类型转换、自由全局名字、带父类的类都算看不出", () => {
  for (const code of [
    'const registration = window.addEventListener("focus", handleFocus);', // 返回值没人用，注册本身是副作用
    "registerA();",
    "const registry = {};\nconst snapshot = registry.snapshot;", // 读属性可能触发 getter
    "const registry = {};\nclass Boot { static snapshot = registry.snapshot; }", // 类的静态字段在声明时求值
    "class Boot { static { register(); } }",
    "function Base() {}\nclass Boot extends Base {}", // 求值父类；父类不是构造函数会抛错
    "class Boot extends mixin(B) {}",
    "const hooks = { [registerHook()]() {} };", // 方法的计算属性名在建对象时求值
    "const hooks = { [registerHook()]: 1 };",
    "const { [registerHook()]: ignored } = {};", // 解构模式里的计算属性名
    "const source = {};\nconst { a } = source;", // 解构会读属性
    "const value = 1;\nconst n = +value;", // 类型转换会调 valueOf
    "const value = 1;\nconst t = `${value}`;",
    "const a = 1, b = 2;\nconst x = a + b;",
    "const items = [];\nconst list = [...items];",
    "function Thing() {}\nconst made = new Thing();",
    "const unused = b;", // b 没有声明：全局可以是 getter（Object.defineProperty(globalThis, "b", { get() {…} })），也可能没定义而抛错
    "const kind = typeof missingGlobal;",
    "class A { static x = missingGlobal; }",
  ]) assert.equal(pure(code), false, code);
});

test("抹掉打包器改名：局部名字换后缀、顶层名字加 $数字 算同一条语句", () => {
  assert.equal(canon("function f() { const crest2 = pick(); return crest2.color; }"), canon("function f() { const crest = pick(); return crest.color; }"));
  assert.equal(canon("const STATUS$2 = [1];\nconst g = () => STATUS$2;"), canon("const STATUS = [1];\nconst g = () => STATUS;"));
  // 局部名字和对象简写属性：打包器改名后会把 { crest } 展开成 { crest: crest2 }
  assert.equal(canon("function f() { const crest2 = 1; return { crest: crest2 }; }"), canon("function f() { const crest = 1; return { crest }; }"));
});

test("抹掉打包器改名：字符串、属性名、顶层名字本身不同，都不能被归成一样", () => {
  assert.notEqual(canon('const a = "night-v16";'), canon('const a = "night-v14";'));
  assert.notEqual(canon("const pageV16 = 1;"), canon("const pageV14 = 1;"));
  assert.notEqual(canon("const a = obj.v16;"), canon("const a = obj.v14;"));
  // 解构简写读的是不同属性
  assert.notEqual(canon("function read(state) { const { phase } = state; return phase; }"), canon("function read(state) { const { status } = state; return status; }"));
  assert.notEqual(canon("function read(state) { const { phase = 1 } = state; return phase; }"), canon("function read(state) { const { status = 1 } = state; return status; }"));
  assert.notEqual(canon("function read({ phase }) { return phase; }"), canon("function read({ status }) { return status; }"));
  // 没有声明的自由名字（全局）带 $数字 不是打包器改的名，原样比较
  assert.notEqual(canon("globalHook$1();"), canon("globalHook();"));
});

test("被删选择器的必需类名：只认括号外的", () => {
  assert.deepEqual(requiredNames(".root:is(.item-a, .item-b)"), ["root"]);
  assert.deepEqual(requiredNames(".nv-action-dialog :is(button,a,.nv-action-body):focus-visible"), ["nv-action-dialog"]);
  assert.deepEqual(requiredNames(".x .y:not(.z)"), ["x", "y"]);
  assert.deepEqual(requiredNames(".p:has(.c) #id"), ["p", "id"]);
  assert.deepEqual(requiredNames('a[data-k=".q"]:hover'), []);
  assert.deepEqual(requiredNames(":where(.a, .b) button"), []);
});

test("动态加载：路径写死的认得出，拼出来的和变量别名都认不出", () => {
  const program = parse(
    'await import("../src/a.js"); await import(`../src/b.js?x=${Date.now()}`); const target = "../src/legacy.js"; await import(target);'
    + ' require("../src/r.js"); import(`../src/${name}.js`); import(FRONTEND_ENTRY);',
    { sourceType: "module" },
  ).program;
  assert.deepEqual(dynamicLoads(program).map((call) => staticPath(call.arg)), ["../src/a.js", "../src/b.js", null, "../src/r.js", null, null]);
});

test("使用方扫描：服务端文件里路径不是写死的动态加载直接报错，哪怕文件里没有 src 字样", () => {
  const server = path.join(process.cwd(), "server", "loader-example.mjs");
  // 路径藏在别的文件导出的常量里，这个文件自己一个 src 字都没有
  const hidden = 'import { FRONTEND_ENTRY } from "./paths.mjs";\nawait import(FRONTEND_ENTRY);\n';
  assert.throws(() => usesOf(server, hidden, false), /动态加载路径不是写死的/);
  assert.throws(() => usesOf(server, 'const target = "../src/api.js";\nawait import(target);\n', false), /动态加载路径不是写死的/);
  assert.throws(() => usesOf(server, "const mod = require(name);\n", false), /动态加载路径不是写死的/);
  // 写死的路径：整个模块算在用；静态导入按名字算
  assert.deepEqual(usesOf(server, 'await import("../src/api.js");\nimport { parse } from "../src/serialization.js";\n', false).map((u) => [path.basename(u.target), u.name]),
    [["api.js", "*"], ["serialization.js", "parse"]]);
  // 测试目录放宽：加载临时打包文件的写法不报错，但参数里直接提到 src 的仍然报错；界面组件不算在用
  const spec = path.join(process.cwd(), "tests", "example.test.mjs");
  assert.deepEqual(usesOf(spec, "const mod = await import(pathToFileURL(outfile));\n", true), []);
  assert.throws(() => usesOf(spec, "await import(`../src/${name}.js`);\n", true), /动态加载路径不是写死的/);
  assert.deepEqual(usesOf(spec, 'import { App } from "../src/App.jsx";\n', true), []);
});

test("修剪后只剩导入语句的文件：只有剩下的全是样式或第三方包时才删", () => {
  const before = 'import React from "react";\nimport "./x.css";\nexport function Dead() { return null; }\n';
  assert.equal(removableWhenEmpty(before, 'import React from "react";\nimport "./x.css";\n'), true);
  // 还导入着项目里别的脚本：导入就会执行它，带不带名字都一样
  assert.equal(removableWhenEmpty(before, 'import "./register-shortcut.js";\n'), false);
  assert.equal(removableWhenEmpty(before, 'import { register } from "./register.js";\n'), false);
  // 原来就只有导入语句的汇总入口不是修剪空的
  assert.equal(removableWhenEmpty('import "./a.css";\nimport "./b.css";\n', 'import "./a.css";\nimport "./b.css";\n'), false);
});

test("换了先后：只报真正换了相对位置的；加载时会执行到的调用要列全", () => {
  assert.deepEqual(movedOutOfOrder(["a", "b", "c", "d"], ["a", "c", "d", "b"]), ["b"]);
  assert.deepEqual(movedOutOfOrder(["a", "b", "c", "d"], ["a", "b", "d"]), []);
  assert.deepEqual(movedOutOfOrder(["a", "b", "c"], ["c", "a", "b"]), ["c"]);
  // 直接传给调用的回调在加载时就会执行，里面的调用也算；单独存起来的函数不算
  assert.deepEqual(loadTimeCalls(statement("const ids = LIST.map((s) => register(s.id));")), [".map", "register"]);
  assert.deepEqual(loadTimeCalls(statement("const later = () => register();")), []);
  assert.deepEqual(loadTimeCalls(statement("const byId = new Map(LIST.map((x) => [x.id, x]));")), ["new Map", ".map"]);
});

// ---- 核对器整体：喂两份模拟产物，看它放不放行 ----
const FAKE = path.join(process.cwd(), "src", "fake-module.js");
const bundle = (code) => ({ output: [{ type: "chunk", code }, { type: "asset", fileName: "index.css", source: "" }] });
// known：语句所在模块认不认得出（认得出时都算在 src/fake-module.js 里）
function check(before, after, { acceptRemoved = [], acceptMoved = [], known = true } = {}) {
  const count = (list) => { const m = new Map(); for (const id of list) m.set(id, (m.get(id) || 0) + 1); return m; };
  const modules = (code) => (known ? new Map([[FAKE, code]]) : new Map());
  return verify(bundle(before), bundle(after), modules(before), modules(after), { quiet: true, acceptRemoved: count(acceptRemoved), acceptMoved: count(acceptMoved), notClass: new Set() });
}
const HEAD = "function registerAll() {}\nfunction handle() {}\nconst registry = {};\n";

test("核对器：只是打包器改名、或少了纯声明，放行；多出语句，不放行", () => {
  assert.equal(check("const STATUS$2 = [1];\nfunction f() { const crest2 = STATUS$2; return crest2; }", "const STATUS = [1];\nfunction f() { const crest = STATUS; return crest; }").ok, true);
  assert.equal(check(`${HEAD}const label = "x";\n`, HEAD).ok, true);
  assert.equal(check(HEAD, `${HEAD}registerAll();\n`).ok, false);
});

test("核对器：少了看不出有没有副作用的语句，不放行；人工确认的指纹只管一次、只管所在模块认得出的", () => {
  const cases = [
    'window.addEventListener("focus", handle);', // 审查第 1 轮：变量名没人用、注册被删
    "const snapshot = registry.snapshot;", // 第 2 轮：读属性触发 getter
    "class Boot { static snapshot = registry.snapshot; }",
    "const unused = someGlobal;", // 第 3 轮：全局 getter
    "class Child extends registerAll {}",
  ];
  for (const line of cases) {
    const result = check(`${HEAD}${line}\n`, HEAD);
    assert.equal(result.ok, false, line);
    assert.equal(result.removed.length, 1, line);
    // 人确认后放行
    assert.equal(check(`${HEAD}${line}\n`, HEAD, { acceptRemoved: [result.removed[0].id] }).ok, true, line);
  }
  // 同一条少了两次，只确认一次不够
  const twice = check(`${HEAD}registerAll();\nregisterAll();\n`, HEAD);
  assert.equal(check(`${HEAD}registerAll();\nregisterAll();\n`, HEAD, { acceptRemoved: [twice.removed[0].id] }).ok, false);
  assert.equal(check(`${HEAD}registerAll();\nregisterAll();\n`, HEAD, { acceptRemoved: [twice.removed[0].id, twice.removed[1].id] }).ok, true);
  // 认不出所在模块的语句，光有指纹不放行
  const unknown = check(`${HEAD}registerAll();\n`, HEAD, { known: false });
  assert.equal(check(`${HEAD}registerAll();\n`, HEAD, { known: false, acceptRemoved: [unknown.removed[0].id] }).ok, false);
});

test("核对器：两条不能确定纯的语句换了先后，一律不放行；确认的指纹绑着它越过的语句", () => {
  // 审查第 3 轮：registerAll() 改共享状态，registry.snapshot 是依赖那份状态的 getter；换了先后行为就变了
  const before = `${HEAD}const ready = registerAll();\nconst snapshot = registry.snapshot;\n`;
  const after = `${HEAD}const snapshot = registry.snapshot;\nconst ready = registerAll();\n`;
  const swapped = check(before, after);
  assert.equal(swapped.ok, false);
  assert.equal(swapped.moved.length, 1);
  assert.equal(swapped.moved[0].crossed.length, 1);
  // 方法名像内置的（自定义对象的 .get()）、Math.random()，同样不自动放行
  assert.equal(check(`${HEAD}const value = registry.get();\nconst roll = Math.random();\n`, `${HEAD}const roll = Math.random();\nconst value = registry.get();\n`).ok, false);
  assert.equal(check(`${HEAD}const ids = [1].map(handle);\nconst keys = Object.keys(registry);\n`, `${HEAD}const keys = Object.keys(registry);\nconst ids = [1].map(handle);\n`).ok, false);
  // 人把两条都看过、确认无关后放行
  assert.equal(check(before, after, { acceptMoved: [swapped.moved[0].id] }).ok, true);
  // 同一条语句越过的东西变了（中间多了一条），旧指纹不再有效
  const before2 = `${HEAD}const ready = registerAll();\nconst extra = registry.get();\nconst snapshot = registry.snapshot;\n`;
  const after2 = `${HEAD}const snapshot = registry.snapshot;\nconst ready = registerAll();\nconst extra = registry.get();\n`;
  assert.equal(check(before2, after2, { acceptMoved: [swapped.moved[0].id] }).ok, false);
  // 先后没变就没有这回事
  assert.equal(check(before, before).ok, true);
});

test("核对器：表达式语句和初始化时碰宿主全局的声明换了先后，没有人工放行这一说", () => {
  const before = `${HEAD}registerAll();\nhandle();\n`;
  const after = `${HEAD}handle();\nregisterAll();\n`;
  const result = check(before, after);
  assert.equal(result.ok, false);
  assert.equal(check(before, after, { acceptMoved: result.moved.map((m) => m.id) }).ok, false);
  assert.equal(check(`${HEAD}const w = window.innerWidth;\nconst t = document.title;\n`, `${HEAD}const t = document.title;\nconst w = window.innerWidth;\n`).ok, false);
});

test("少掉的语句：字面量之间的运算只认不会抛错、不会调原型方法的（#149，DW147-P2-08）", () => {
  for (const code of ["const a = 1 + 2;", "const a = -1;", "const a = 'x' + 1 === 'x1';", "const a = `x${1}`;", "const a = 1n;", "const a = /a/;", "const a = { [1]: 2 };"]) assert.equal(pure(code), true, code);
  for (const code of [
    "const a = 1n / 0n;", // RangeError
    "const a = +1n;", // TypeError
    "const a = 1n + 1;", // TypeError：BigInt 和数字混算
    "const a = -1n;", // 不抛错，但 BigInt 参与的运算一律不认
    "const a = 'k' in 'text';", // 右边不是对象：TypeError
    "const a = 1 instanceof 2;", // TypeError
    "const a = /a/ + 1;", // 正则转字符串要调 RegExp.prototype 上的方法，可能被改过
    "const a = `${/a/}`;",
    "const a = { [/a/]: 1 };", // 计算属性名同样要转字符串
  ]) assert.equal(pure(code), false, code);
  // 核对器整体：少了会抛错的字面量运算，不放行
  assert.equal(check(`${HEAD}const boom = 1n / 0n;\n`, HEAD).ok, false);
});

// 按模块拼模拟产物：files 是 [模块路径, 代码]（模块先后就是这里的次序），产物按 beforeOrder / afterOrder 把各模块代码连起来；
// unknown 里的模块不交给核对器，它里面的语句只能靠前后相邻的模块去猜。
// renamed：{ 模块路径: 模块里的写法 }，模块在、但打包器把局部名字改了，原文对不上，同样认不出（更接近真实产物）。
function checkOrder(files, beforeOrder, afterOrder, { acceptRemoved = [], acceptMoved = [], unknown = [], renamed = {} } = {}) {
  const count = (list) => { const m = new Map(); for (const id of list) m.set(id, (m.get(id) || 0) + 1); return m; };
  const code = new Map(files);
  const modules = new Map(files.filter(([f]) => !unknown.includes(f) || f in renamed).map(([f, c]) => [path.join(process.cwd(), f), f in renamed ? renamed[f] : c]));
  const join = (order) => order.map((f) => code.get(f)).join("\n");
  return verify(bundle(join(beforeOrder)), bundle(join(afterOrder)), modules, modules, { quiet: true, acceptRemoved: count(acceptRemoved), acceptMoved: count(acceptMoved), notClass: new Set() });
}
const SWAP = [
  ["src/head.js", HEAD],
  ["src/x.js", "const cache$2 = new Map();"],
  ["src/z.js", "const ready = registerAll();"],
  ["src/y.js", "const cache$3 = new Map();"],
  ["src/tail.js", "const done = registerAll(1);"],
];

test("核对器：两个模块里长得一样的语句互换位置，要认成换了（#149，DW147-P2-07 A）", () => {
  // cache$2、cache$3 抹掉后缀后一样；互换后各自越过了 z.js 的 registerAll()
  const before = ["src/head.js", "src/x.js", "src/z.js", "src/y.js", "src/tail.js"], after = ["src/head.js", "src/y.js", "src/z.js", "src/x.js", "src/tail.js"];
  const swapped = checkOrder(SWAP, before, after);
  assert.equal(swapped.ok, false);
  assert.ok(swapped.moved.length >= 1);
  assert.equal(checkOrder(SWAP, before, after, { acceptMoved: swapped.moved.map((m) => m.id) }).ok, true);
  assert.equal(checkOrder(SWAP, before, before).ok, true);
  // 认不出模块的重复语句：分不清谁是谁，按换了处理，光有指纹不放行，要写成 指纹@模块路径
  const blind = { unknown: ["src/x.js", "src/y.js"] };
  const unknownSwap = checkOrder(SWAP, before, after, blind);
  assert.equal(unknownSwap.ok, false);
  assert.ok(unknownSwap.moved.length >= 1);
  assert.equal(checkOrder(SWAP, before, after, { ...blind, acceptMoved: unknownSwap.moved.map((m) => m.id) }).ok, false);
  assert.equal(checkOrder(SWAP, before, before, blind).ok, false);
});

test("核对器：换了先后的语句越过了认不出模块的语句，不能只凭指纹确认（#149，DW147-P2-07 B）", () => {
  const files = [
    ["src/head.js", HEAD],
    ["src/u.js", "const ready = registerAll();"], // 夹在两个不同模块之间、又没有字符串可认：认不出模块
    ["src/s.js", "const snapshot = registry.snapshot;"],
    ["src/tail.js", "const done = registerAll(1);"],
  ];
  const before = ["src/head.js", "src/u.js", "src/s.js", "src/tail.js"], after = ["src/head.js", "src/s.js", "src/u.js", "src/tail.js"];
  // u.js 在产物里，但打包器改了局部名字，原文对不上（DW149-P2-01 后改成这样：确认路径要能在模块里核到）
  const blind = { unknown: ["src/u.js"], renamed: { "src/u.js": "const ready$9 = registerAll();" } };
  const swapped = checkOrder(files, before, after, blind);
  assert.equal(swapped.ok, false);
  const moved = swapped.moved.find((m) => m.module === "src/s.js");
  assert.ok(moved, "registry.snapshot 那条换了先后");
  assert.deepEqual(moved.crossed.map((x) => x.module), ["（认不出模块）"]);
  assert.equal(checkOrder(files, before, after, { ...blind, acceptMoved: [moved.id] }).ok, false);
  // 人把越过的那条认出模块后写成 指纹@本条模块+越过的模块 才放行；个数不对、模块不在产物里、写错模块都不行
  assert.equal(checkOrder(files, before, after, { ...blind, acceptMoved: [`${moved.id}@src/s.js+src/u.js`] }).ok, true);
  assert.equal(checkOrder(files, before, after, { ...blind, acceptMoved: [`${moved.id}@src/s.js+src/tail.js`] }).ok, false);
  assert.equal(checkOrder(files, before, after, { ...blind, acceptMoved: [`${moved.id}@src/s.js`] }).ok, false);
  assert.equal(checkOrder(files, before, after, { ...blind, acceptMoved: [`${moved.id}@src/s.js+src/nowhere.js`] }).ok, false);
});

test("核对器：确认时写的模块路径里带 @（第三方包的作用域名）也认得（#149）", () => {
  const files = [
    ["node_modules/@scope/pkg/index.js", HEAD],
    ["src/u.js", "handle(2);"], // 表达式语句：去掉分号后也不在别的模块里
    ["src/tail.js", "const done = registerAll(1);"],
  ];
  const before = ["node_modules/@scope/pkg/index.js", "src/u.js", "src/tail.js"], after = ["node_modules/@scope/pkg/index.js", "src/tail.js"];
  const blind = { unknown: ["src/u.js"], renamed: { "src/u.js": "handle$1(2);" } };
  const result = checkOrder(files, before, after, blind);
  assert.equal(result.ok, false);
  assert.equal(result.removed[0].module, "（认不出模块）");
  // 写成第三方包的路径能解析（第一个 @ 之后才是路径），但那个包里没有这条语句：不放行（DW149-P2-01）；写真实来源才放行
  assert.equal(checkOrder(files, before, after, { ...blind, acceptRemoved: [`${result.removed[0].id}@node_modules/@scope/pkg/index.js`] }).ok, false);
  assert.equal(checkOrder(files, before, after, { ...blind, acceptRemoved: [`${result.removed[0].id}@src/u.js`] }).ok, true);
});

test("少掉的语句：打包器标了 PURE 的调用也算看不出；加载时读还没声明到的 let / const 也算看不出（#149，DW149-P1-01）", () => {
  for (const code of [
    'const registry = { get initialize() { throw new Error("初始化副作用"); } };\nconst unused = /* @__PURE__ */ registry.initialize();', // 读被调属性触发 getter
    "const target = {};\nconst unused = /* @__PURE__ */ target.make();", // 可能是 Proxy
    "function make() { sideEffect(); }\nconst a = /* @__PURE__ */ make(1);", // 局部函数：调用就执行函数体
    "const a = /* @__PURE__ */ (() => 1)();",
    "class Thing {}\nconst made = /* @__PURE__ */ new Thing();",
  ]) assert.equal(pure(code), false, code);
  // 暂时性死区：读的时候 b 还没初始化，抛 ReferenceError
  for (const code of ["const a = typeof b;\nconst b = 1;", "let x = y;\nlet y = 1;", "const a = [b];\nconst b = 1;", "const a = b;\nclass b {}"])
    assert.equal(canonicalStatements(code)[0].pure, false, code);
  // 先声明后读、函数里读（不在加载时执行）照旧算纯
  for (const code of ["const b = 1;\nconst a = typeof b;", "const g = () => b;\nconst b = 1;", "function f() { return b; }\nconst b = 1;", "var c = d;\nvar d = 1;"])
    assert.equal(canonicalStatements(code)[0].pure, true, code);
  assert.equal(check(`${HEAD}const early = typeof late;\nconst late = 1;\n`, `${HEAD}const late = 1;\n`).ok, false);
});

test("核对器：人工确认写的模块路径要对得上这条语句的真实来源（#149，DW149-P2-01）", () => {
  // u.js 在产物里，但局部名字被改了，原文对不上，认不出模块；确认时写的路径要能在那个模块里找到同样结构的语句
  const files = [
    ["src/head.js", HEAD],
    ["src/u.js", "const ready = registerAll();"],
    ["src/s.js", "const snapshot = registry.snapshot;"],
    ["src/tail.js", "const done = registerAll(1);"],
  ];
  const before = ["src/head.js", "src/u.js", "src/s.js", "src/tail.js"], after = ["src/head.js", "src/s.js", "src/u.js", "src/tail.js"];
  const blind = { unknown: ["src/u.js"], renamed: { "src/u.js": "const ready$9 = registerAll();" } };
  const swapped = checkOrder(files, before, after, blind);
  const moved = swapped.moved.find((m) => m.module === "src/s.js");
  assert.deepEqual(moved.crossed.map((x) => x.module), ["（认不出模块）"]);
  const accept = (token) => checkOrder(files, before, after, { ...blind, acceptMoved: [`${moved.id}@${token}`] }).ok;
  assert.equal(accept("src/s.js+src/u.js"), true);
  assert.equal(accept("src/s.js+src/tail.js"), false, "实际越过的是 u.js，写 tail.js 不行");
  assert.equal(accept("src/s.js+src/head.js"), false);
  assert.equal(accept("src/tail.js+src/u.js"), false, "本条模块认得出时只认它自己");
  assert.equal(accept("src/s.js+src/u.js+src/u.js"), false, "个数要对上");
  // 少掉的语句认不出模块：写的路径同样要核
  const goneBefore = ["src/head.js", "src/u.js", "src/tail.js"], goneAfter = ["src/head.js", "src/tail.js"];
  const gone = checkOrder(files, goneBefore, goneAfter, blind);
  assert.equal(gone.removed[0].module, "（认不出模块）");
  const acceptGone = (token) => checkOrder(files, goneBefore, goneAfter, { ...blind, acceptRemoved: [`${gone.removed[0].id}@${token}`] }).ok;
  assert.equal(acceptGone("src/u.js"), true);
  assert.equal(acceptGone("src/tail.js"), false);
  assert.equal(acceptGone("src/head.js"), false);
});

test("核对器：确认路径里的 @、+ 和重复路径（#149，DW149-P2-01）", () => {
  // 第三方包作用域名里的 @：第一个 @ 之后才是路径
  const scoped = [
    ["src/head.js", HEAD],
    ["node_modules/@scope/pkg/u.js", "handle(2);"],
    ["src/tail.js", "const done = registerAll(1);"],
  ];
  const sBefore = ["src/head.js", "node_modules/@scope/pkg/u.js", "src/tail.js"], sAfter = ["src/head.js", "src/tail.js"];
  const sBlind = { unknown: ["node_modules/@scope/pkg/u.js"], renamed: { "node_modules/@scope/pkg/u.js": "handle$1(2);" } };
  const sGone = checkOrder(scoped, sBefore, sAfter, sBlind);
  const sAccept = (token) => checkOrder(scoped, sBefore, sAfter, { ...sBlind, acceptRemoved: [`${sGone.removed[0].id}@${token}`] }).ok;
  assert.equal(sAccept("node_modules/@scope/pkg/u.js"), true);
  assert.equal(sAccept("src/head.js"), false);
  // 路径里的 +：写成 %2B，原样写会被当成分隔符
  const plus = [
    ["src/head.js", HEAD],
    ["src/a+b.js", "handle(3);"],
    ["src/tail.js", "const done = registerAll(1);"],
  ];
  const pBefore = ["src/head.js", "src/a+b.js", "src/tail.js"], pAfter = ["src/head.js", "src/tail.js"];
  const pBlind = { unknown: ["src/a+b.js"], renamed: { "src/a+b.js": "handle$2(3);" } };
  const pGone = checkOrder(plus, pBefore, pAfter, pBlind);
  const pAccept = (token) => checkOrder(plus, pBefore, pAfter, { ...pBlind, acceptRemoved: [`${pGone.removed[0].id}@${token}`] }).ok;
  assert.equal(pAccept("src/a%2Bb.js"), true);
  assert.equal(pAccept("src/a+b.js"), false);
  // 越过两条认不出的语句：逐条核，同一个模块可以写两次，但每条都要对得上
  const two = [
    ["src/head.js", HEAD],
    ["src/u.js", "const ready = registerAll();\nconst again = registerAll();"],
    ["src/s.js", "const snapshot = registry.snapshot;"],
    ["src/tail.js", "const done = registerAll(1);"],
  ];
  const tBefore = ["src/head.js", "src/u.js", "src/s.js", "src/tail.js"], tAfter = ["src/head.js", "src/s.js", "src/u.js", "src/tail.js"];
  const tBlind = { unknown: ["src/u.js"], renamed: { "src/u.js": "const ready$9 = registerAll();\nconst again$9 = registerAll();" } };
  const tSwap = checkOrder(two, tBefore, tAfter, tBlind);
  const tMoved = tSwap.moved.find((m) => m.module === "src/s.js");
  assert.equal(tMoved.crossed.length, 2);
  const tAccept = (token) => checkOrder(two, tBefore, tAfter, { ...tBlind, acceptMoved: [`${tMoved.id}@${token}`] }).ok;
  assert.equal(tAccept("src/s.js+src/u.js+src/u.js"), true);
  assert.equal(tAccept("src/s.js+src/u.js+src/tail.js"), false);
  assert.equal(tAccept("src/s.js+src/u.js"), false);
});

test("核对器：确认路径核来源时只抹打包器改的名字，函数名、属性名、全局名照旧比（#149，DW149-P2-01 第 2 轮）", () => {
  const head = ["src/head.js", HEAD];
  const tail = ["src/tail.js", "const done = registerAll(1);"];
  // 少掉的语句来自 u.js（认不出模块），确认时写的是 wrong.js：wrong.js 里只有「结构相同、名字不同」的语句，不放行
  const cases = [
    // wrong.js 的名字带 $1：和 u.js 同名、被打包器加了后缀，抹掉后缀后只差在函数名 / 属性名上
    ["const ready = registerAll();", "const ready$9 = registerAll();", "const ready$1 = unregisterAll();"],
    ["const snap = registry.snapshot;", "const snap$9 = registry.snapshot;", "const snap$1 = registry.currentState;"],
    ["const flags = { enabled: true };", "const flags$9 = { enabled: true };", "const flags$1 = { disabled: true };"],
  ];
  for (const [code, renamedCode, wrongCode] of cases) {
    const files = [head, ["src/u.js", code], ["src/wrong.js", wrongCode], tail];
    const before = ["src/head.js", "src/u.js", "src/wrong.js", "src/tail.js"], after = ["src/head.js", "src/wrong.js", "src/tail.js"];
    const blind = { unknown: ["src/u.js"], renamed: { "src/u.js": renamedCode } };
    const gone = checkOrder(files, before, after, blind);
    const target = gone.removed.find((r) => r.module === "（认不出模块）");
    if (!target) { assert.ok(gone.ok, `${code} 是纯声明，不需要确认`); continue; }
    const accept = (token) => checkOrder(files, before, after, { ...blind, acceptRemoved: [`${target.id}@${token}`] }).ok;
    assert.equal(accept("src/wrong.js"), false, `${code} 不能用 ${wrongCode} 确认`);
    assert.equal(accept("src/u.js"), true, `${code} 只是局部名字被改，用真实来源确认`);
  }
});

test("暂时性死区：类静态字段在定义时求值算加载时读取，函数默认参数不算（#149，DW149-P2-01 第 2 轮建议）", () => {
  assert.equal(canonicalStatements("class A { static x = b; }\nconst b = 1;")[0].pure, false);
  assert.equal(canonicalStatements("function f(x = b) { return x; }\nconst b = 1;")[0].pure, true);
  assert.equal(canonicalStatements("const g = (x = b) => x;\nconst b = 1;")[0].pure, true);
});

test("核对器：确认路径核来源时不计排版差别（模块代码是源码排版，产物重新排过）（#149，DW149-P2-01 第 2 轮）", () => {
  const files = [["src/head.js", HEAD], ["src/u.js", "const ready = registerAll('x');"], ["src/tail.js", "const done = registerAll(1);"]];
  const before = ["src/head.js", "src/u.js", "src/tail.js"], after = ["src/head.js", "src/tail.js"];
  const blind = { unknown: ["src/u.js"], renamed: { "src/u.js": "const ready$9=registerAll('x');" } };
  const gone = checkOrder(files, before, after, blind);
  const target = gone.removed.find((r) => r.module === "（认不出模块）");
  assert.ok(target);
  assert.equal(checkOrder(files, before, after, { ...blind, acceptRemoved: [`${target.id}@src/u.js`] }).ok, true);
});
