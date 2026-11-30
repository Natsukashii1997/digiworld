// 项目空间两层（#134）：产品 / 支撑分层、冻结排后、附属件挂靠、键盘顺序与名册字段。
import test from "node:test";
import assert from "node:assert/strict";
import { tierItems, splitName } from "../src/project-tiers.js";
import { parseRoster } from "../server/project-roster.mjs";

const p = (id, type, extra = {}) => ({ id, name: id, type, ...extra });

test("产品在前、支撑另一层；各层内在做的在前、冻结的排后，原顺序不变", () => {
  const t = tierItems([
    p("gh", "product", { category: "冻结" }), p("postpane", "product", { category: "活跃" }),
    p("ui", "capability", { category: "冻结" }), p("kit", "infrastructure", { category: "活跃" }),
    p("dw", "product"), p("old"),
  ]);
  assert.deepEqual(t.products.map((s) => s.item.id), ["postpane", "dw", "old", "gh"], "没写 type 的按产品处理");
  assert.deepEqual(t.support.map((s) => s.item.id), ["kit", "ui"]);
  assert.deepEqual(t.order.map((i) => i.id), ["postpane", "dw", "old", "gh", "kit", "ui"]);
});

test("附属件挂在所属项目下、不单列，键盘顺序紧跟父项；父项不在名册里时照常单列", () => {
  const t = tierItems([
    p("dt", "product"), p("kb", "infrastructure"),
    p("hermes", "infrastructure", { parent: "dt" }), p("get", "infrastructure", { parent: "kb", category: "冻结" }),
    p("orphan", "product", { parent: "不存在" }),
  ]);
  assert.deepEqual(t.products.map((s) => [s.item.id, s.children.map((c) => c.id)]), [["dt", ["hermes"]], ["orphan", []]]);
  assert.deepEqual(t.support.map((s) => [s.item.id, s.children.map((c) => c.id)]), [["kb", ["get"]]]);
  assert.deepEqual(t.order.map((i) => i.id), ["dt", "hermes", "orphan", "kb", "get"]);
});

test("挂靠成环或挂在附属件下面的不会消失，退回单列", () => {
  const t = tierItems([p("a", "product", { parent: "b" }), p("b", "product", { parent: "a" }), p("c", "product"), p("d", "product", { parent: "e" }), p("e", "product", { parent: "c" })]);
  assert.deepEqual(new Set(t.order.map((i) => i.id)), new Set(["a", "b", "c", "d", "e"]));
  assert.equal(t.order.length, 5);
  const visual = [...t.products, ...t.support].flatMap((s) => [s.item.id, ...s.children.map((c) => c.id)]);
  assert.deepEqual(t.order.map((i) => i.id), visual, "键盘顺序和画面顺序一致");
});

test("名册解析带上 category 与合法 parent，不认挂自己和非法 id", () => {
  const r = parseRoster(JSON.stringify({ projects: [
    { id: "a", name: "甲", path: "/x/a", category: "冻结", parent: "b" },
    { id: "b", name: "乙", path: "/x/b", parent: "b" },
    { id: "c", name: "丙", path: "/x/c", parent: "../坏" },
  ] }), { home: "/h" });
  assert.equal(r.projects[0].category, "冻结");
  assert.equal(r.projects[0].parent, "b");
  assert.equal(r.projects[1].parent, undefined);
  assert.equal(r.projects[2].parent, undefined);
  assert.equal(r.projects[2].category, undefined);
});

test("英文在前、中文在后的名字拆成两行，其余原样", () => {
  assert.deepEqual(splitName("PostPane 驿窗"), { en: "PostPane", zh: "驿窗" });
  assert.deepEqual(splitName("GitHub Tidings 快速中心"), { en: "GitHub Tidings", zh: "快速中心" });
  assert.deepEqual(splitName("CarvoMOTO 汽配出海"), { en: "CarvoMOTO", zh: "汽配出海" });
  assert.deepEqual(splitName("ChatGPT Clipper 回答收藏器"), { en: "ChatGPT Clipper", zh: "回答收藏器" });
  assert.equal(splitName("数码世界"), null);
  assert.equal(splitName("agent-kit"), null);
  assert.equal(splitName("个人 AI 工作台（数码世界）"), null);
});

test("退回单列的项目同样守「在做的在前、冻结的在后」（审查 P2-02）", () => {
  const t = tierItems([
    p("A", "product", { category: "活跃" }), p("B", "product", { parent: "A" }), p("C", "product", { parent: "B", category: "活跃" }),
    p("D", "product", { category: "冻结" }), p("E", "product", { parent: "B", category: "冻结" }),
  ]);
  assert.deepEqual(t.products.map((s) => s.item.id), ["A", "C", "D", "E"]);
  assert.deepEqual(t.order.map((i) => i.id), ["A", "B", "C", "D", "E"]);
});

test("名字拆行：英文段带数字、点、连字符、括号，中文段以全角括号开头（审查 P3-03）", () => {
  assert.deepEqual(splitName("GPT-6.2 (Preview) （中文）"), { en: "GPT-6.2 (Preview)", zh: "（中文）" });
  assert.deepEqual(splitName("V1.2-Agent (Mac) 驿窗"), { en: "V1.2-Agent (Mac)", zh: "驿窗" });
  assert.equal(splitName("Foo（中文）"), null);
});
