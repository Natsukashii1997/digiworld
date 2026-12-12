import test from "node:test";
import assert from "node:assert/strict";
import { seed, current } from "../src/store.js";
import { usageOf } from "../src/asset-usage.js";

// 原在 tests/pending.test.mjs 经待处理线索间接检查（#149 删除待处理汇总时一并删掉），改为直接测现役 usageOf。
const feedback = (asset, rating, extra = {}) => ({
  schema: 1,
  id: `f-${asset.id}-${rating}`,
  assetId: asset.id,
  versionId: current(asset).id,
  at: "2026-09-29T00:00:00.000Z",
  kind: "feedback",
  rating,
  note: "",
  ...extra,
});

test("同一版本先需改进再好评时，取最新的反馈", () => {
  const [a, b] = seed().assets;
  const activity = [feedback(a, "improve"), feedback(b, "good")];
  assert.equal(usageOf(a, activity).feedback.rating, "improve");
  assert.equal(usageOf(b, activity).feedback.rating, "good", "只看本资产自己的反馈");
  activity.push(feedback(a, "good", { id: "later", at: "2026-09-29T01:00:00.000Z" }));
  assert.equal(usageOf(a, activity).feedback.rating, "good");
  assert.equal(usageOf(a, activity).feedback.id, "later");
});
