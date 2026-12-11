// 修剪脚本（scripts/prune-unbundled.mjs）的核对逻辑：这些判断一旦放松，「核对通过」就不再可信。
// 用例来自 #147 的工程审查（DW147-P1-01、P2-01、P2-02、P2-03、P2-05）：每条都是一种「删了有用的东西却没被拦下」的路径。
import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "@babel/parser";
import {
  pureStatement, canonicalStatements, requiredNames, dynamicLoads, staticPath, removableWhenEmpty, loadTimeCalls, movedOutOfOrder,
} from "../scripts/prune-unbundled.mjs";

const statement = (code) => parse(code, { sourceType: "module" }).program.body[0];
const pure = (code) => pureStatement(statement(code));
const canon = (code) => canonicalStatements(code).map((s) => s.canon).join("\n");

test("少掉的语句：只有写法上确定没有副作用的才算纯", () => {
  for (const code of [
    "function f() { sideEffect(); }",
    "const a = 1;",
    'const a = [1, "x", { k: () => sideEffect(), m() {} }];',
    "const a = /* @__PURE__ */ make(1);",
    "class A { m() {} static x = 1; }",
    "const a = b;",
    "const a = typeof b === 'undefined' ? 1 : 2;",
  ]) assert.equal(pure(code), true, code);
});

test("少掉的语句：调用、读属性、计算属性名、解构、类型转换都算看不出，必须人工确认", () => {
  for (const code of [
    'const registration = window.addEventListener("focus", handleFocus);', // 返回值没人用，注册本身是副作用
    "registerA();",
    "const snapshot = registry.snapshot;", // 读属性可能触发 getter
    "class Boot { static snapshot = registry.snapshot; }", // 类的静态字段在声明时求值
    "class Boot { static { register(); } }",
    "class A extends mixin(B) {}",
    "const hooks = { [registerHook()]() {} };", // 方法的计算属性名在建对象时求值
    "const hooks = { [registerHook()]: 1 };",
    "const { [registerHook()]: ignored } = {};", // 解构模式里的计算属性名
    "const { a } = source;", // 解构会读属性
    "const n = +value;", // 类型转换会调 valueOf
    "const t = `${value}`;",
    "const x = a + b;",
    "const list = [...items];",
    "const made = new Thing();",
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

test("动态加载：路径写死的认得出，拼出来的和变量别名都认不出（由调用方决定报错）", () => {
  const program = parse(
    'await import("../src/a.js"); await import(`../src/b.js?x=${Date.now()}`); const target = "../src/legacy.js"; await import(target);'
    + ' require("../src/r.js"); import(`../src/${name}.js`); import(FRONTEND_ENTRY);',
    { sourceType: "module" },
  ).program;
  assert.deepEqual(dynamicLoads(program).map((call) => staticPath(call.arg)), ["../src/a.js", "../src/b.js", null, "../src/r.js", null, null]);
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
  assert.deepEqual(loadTimeCalls(statement("const token = register();")), ["register"]);
});
