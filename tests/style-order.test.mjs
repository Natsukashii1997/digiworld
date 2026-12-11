// 样式顺序清单（src/style-order.js）必须列全从 main.jsx 出发能导入到的样式文件，且是 main.jsx 的第一条导入（#147）。
// 漏列的样式会按组件导入的先后落位，层叠顺序又变回隐式的。
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const ORDER = join(SRC, "style-order.js");
// 这个仓库里有不少 import{a}from'./x.js' 这种不带空格的写法，两种都要认。
const SPEC = /(?:^|[\n;])\s*(?:import|export)\b\s*(?:[^"';]*?\bfrom\s*)?["'](\.[^"']+)["']/g;
const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };
function resolve(from, spec) {
  const base = join(dirname(from), spec);
  return ["", ".js", ".jsx", ".mjs", ".ts", ".tsx"].map((ext) => base + ext).find(isFile) || null;
}
const specsOf = (file) => [...readFileSync(file, "utf8").matchAll(SPEC)].map((m) => m[1]);
const importsOf = (file) => specsOf(file).map((spec) => resolve(file, spec)).filter(Boolean);

test("样式顺序清单列全了页面会导入到的样式，没有重复，也没有多列", () => {
  assert.deepEqual(specsOf(ORDER).filter((spec) => !resolve(ORDER, spec)), [], "清单里列了不存在的样式文件");
  const order = importsOf(ORDER);
  assert.ok(order.length > 0, "清单读出来是空的");
  assert.equal(new Set(order).size, order.length, "清单里有重复的样式");
  assert.ok(order.every((f) => f.endsWith(".css")), "清单里只放样式导入");
  const seen = new Set([ORDER]), styles = new Set(), queue = [join(SRC, "main.jsx")];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const target of importsOf(file)) (target.endsWith(".css") ? styles.add(target) : queue.push(target));
  }
  const names = (list) => list.map((f) => relative(SRC, f)).sort();
  assert.deepEqual(names([...styles].filter((f) => !order.includes(f))), [], "有样式被页面导入却没列进顺序清单");
  assert.deepEqual(names(order.filter((f) => !styles.has(f))), [], "清单里列了页面已经不导入的样式");
});

test("main.jsx 第一条导入就是样式顺序清单", () => {
  const first = readFileSync(join(SRC, "main.jsx"), "utf8").split("\n").find((line) => line.startsWith("import"));
  assert.equal(first, 'import "./style-order.js";');
});
