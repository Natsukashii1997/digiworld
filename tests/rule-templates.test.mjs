// 规则模板的装入、升级、撤回已下线（2026-11-20 起回 410，#167 删实现）。区块计划与写入的用例随实现删除；
// 留下的核对与装入情况由 tests/agent-skill-records.test.mjs 用改动前的真实记录覆盖。这里只留规则资产本身的保存与使用记录。
import test from "node:test";
import assert from "node:assert/strict";
import { contextFixture } from "./context-fixture.mjs";
import { makeAsset } from "../src/store.js";

async function withRule(app, body = "## 协同协议\n先读 CURRENT.md。\n") {
  const state = (await app.call("/workspace")).body;
  const asset = makeAsset({
    title: "项目协同协议",
    type: "Rule",
    description: "所有 Agent 共用的接力规则",
    content: body,
    tags: ["协同"],
  });
  const saved = await app.call(
    "/workspace",
    { state: { ...state, assets: [...state.assets, asset] } },
    "PUT",
  );
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  return { asset, revision: saved.body.revision };
}
test("规则资产类型可以保存，复制记为 copy-rule 使用", async () => {
  const app = await contextFixture();
  try {
    const { asset, revision } = await withRule(app);
    const used = await app.call("/asset-activity", {
      id: crypto.randomUUID(),
      assetId: asset.id,
      versionId: asset.versions[0].id,
      kind: "use",
      action: "copy-rule",
      usedAt: new Date().toISOString(),
      expectedRevision: revision,
    });
    assert.equal(used.status, 200, JSON.stringify(used.body));
    const wrong = await app.call("/asset-activity", {
      id: crypto.randomUUID(),
      assetId: asset.id,
      versionId: asset.versions[0].id,
      kind: "use",
      action: "copy-prompt",
      usedAt: new Date().toISOString(),
      expectedRevision: used.body.state.revision,
    });
    assert.equal(wrong.status, 400);
  } finally {
    await app.close();
  }
});
