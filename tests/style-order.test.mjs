// 样式顺序清单（src/style-order.js）必须列全从 main.jsx 出发能导入到的样式文件，且是 main.jsx 的第一条导入（#147）。
// 漏列的样式会按组件导入的先后落位，层叠顺序又变回隐式的。
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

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

// 顺序本身：清单里样式的先后决定同权重规则谁盖谁。这里记一份指纹，谁改了顺序（包括格式化工具给导入排序、合并冲突解错）都会变红。
// 有意增删或调整顺序时：先确认页面层叠效果，再把下面的指纹换成报错里给的新值。
// 2026-12-17：磁盘清理页加 disk-slim.css（只用 .dk- 开头的选择器），排在 cockpit.css 之后。
// 2026-12-17（#181）：待定新工具占位页加 pending-tool.css（只用 .pt- 开头的选择器），紧跟 disk-slim.css。
// 2026-12-18（#185）：AI 划词助手页加 selection-assistant.css（只用 .sa- 开头的选择器），紧跟 pending-tool.css。
// 2026-12-21（#195）：超级剪贴板加 clipboard.css（只用 .cb- 开头的选择器），紧跟 selection-assistant.css。
// 2026-12-22（#199）：悬浮窗、采集器、文件整理器共用 new-tools.css（只用 .nt- 开头的选择器），紧跟 clipboard.css。
// 2026-12-23（#232）：工具轮盘加 tool-wheel.css（只用 .tw- 开头的选择器），紧跟 new-tools.css。
const ORDER_FINGERPRINT = "0771eb6bc0f00e18";
test("样式先后顺序没有被悄悄改动", () => {
  const actual = createHash("sha256").update(specsOf(ORDER).join("\n")).digest("hex").slice(0, 16);
  assert.equal(actual, ORDER_FINGERPRINT, `样式顺序清单变了（增删或换了位置）。确认是有意的、页面层叠没问题后，把 ORDER_FINGERPRINT 换成 ${actual}`);
});
