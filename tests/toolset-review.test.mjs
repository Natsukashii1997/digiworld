import test from "node:test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

// 小工具合集（#178）工程审查第 2 轮补的回归：首页第 2 块点开资产的去处、磁盘瘦身状态只认最后一次读取。
const out = join(import.meta.dirname, "../test-results/toolset-review");
await mkdir(out, { recursive: true });
async function bundle(entry, name) {
  await build({ absWorkingDir: join(import.meta.dirname, ".."), entryPoints: [entry], outfile: join(out, name), bundle: true, platform: "node", format: "esm", packages: "external", logLevel: "silent", loader: { ".css": "empty" } });
  return import(pathToFileURL(join(out, name)));
}
const { openHomeAsset } = await bundle("src/HomeV16.jsx", "HomeV16.mjs");
const { latestOnly } = await bundle("src/DiskSlim.jsx", "DiskSlim.mjs");

function recorder(allow = true) {
  const calls = [];
  return { calls, navigate: (id, detail) => { calls.push(["navigate", id, detail]); return allow; }, select: id => calls.push(["select", id]) };
}

test("工具集首页第 2 块：Prompt 去提示词页打开，Design、Skill 等只开详情、不进提示词页", () => {
  for (const type of ["Design", "Skill", "Workflow", "Rule", "MCP"]) {
    const r = recorder();
    assert.equal(openHomeAsset({ tools: true, asset: { id: "x-" + type, type }, navigate: r.navigate, select: r.select }), true);
    assert.deepEqual(r.calls, [["select", "x-" + type]], type);
  }
  const p = recorder();
  openHomeAsset({ tools: true, asset: { id: "p1", type: "Prompt" }, navigate: p.navigate, select: p.select });
  assert.deepEqual(p.calls, [["navigate", "prompts", { filter: "all" }], ["select", "p1"]]);
});

test("驾驶舱首页第 2 块保持原行为：任何类型都去资产仓库再打开；离不开当前页时不打开", () => {
  for (const type of ["Prompt", "Design", "Skill"]) {
    const r = recorder();
    openHomeAsset({ tools: false, asset: { id: "a", type }, navigate: r.navigate, select: r.select });
    assert.deepEqual(r.calls, [["navigate", "assets", { filter: "all" }], ["select", "a"]], type);
  }
  const blocked = recorder(false);
  assert.equal(openHomeAsset({ tools: false, asset: { id: "a", type: "Prompt" }, navigate: blocked.navigate, select: blocked.select }), false);
  assert.deepEqual(blocked.calls, [["navigate", "assets", { filter: "all" }]]);
  assert.equal(openHomeAsset({ tools: true, asset: undefined, navigate: blocked.navigate, select: blocked.select }), false);
});

test("磁盘瘦身状态：先发后到的旧读取不覆盖新的", () => {
  const order = latestOnly();
  const first = order.begin(), second = order.begin();
  assert.equal(order.isLatest(first), false);
  assert.equal(order.isLatest(second), true);
});
