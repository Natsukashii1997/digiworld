// 项目空间顶栏「开着的 issue」合计（#132 审查 DWP133-P2-02 / P3-01）：纯逻辑，不依赖 macOS，CI 上照常跑。
import { test } from "node:test";
import assert from "node:assert/strict";
import { issueTotals, issuesCaption } from "../src/projects-space-totals.js";

const ok = (open, truncated = false) => ({ github: { state: "ok", issues: { open, truncated } } });
const failed = { github: { state: "error", message: "GitHub 读取失败" } };
const none = { github: { state: "none", message: "没有 GitHub 远端" } };

test("合计：读不出来和读满上限分开标，没有远端的不算缺", () => {
  assert.deepEqual(issueTotals([ok(3), ok(5), none]), { issues: 8, issuesPartial: false, issuesTruncated: false });
  assert.deepEqual(issueTotals([ok(20, true), ok(5), none]), { issues: 25, issuesPartial: false, issuesTruncated: true });
  assert.deepEqual(issueTotals([ok(3), failed, none]), { issues: 3, issuesPartial: true, issuesTruncated: false });
  assert.deepEqual(issueTotals([ok(20, true), failed]), { issues: 20, issuesPartial: true, issuesTruncated: true });
  assert.deepEqual(issueTotals([]), { issues: 0, issuesPartial: false, issuesTruncated: false });
});

test("顶栏标签：四种组合各一句，没有合计时写原名", () => {
  assert.equal(issuesCaption({ issuesPartial: false, issuesTruncated: false }), "开着的 issue");
  assert.equal(issuesCaption({ issuesPartial: false, issuesTruncated: true }), "开着的 issue · 至少");
  assert.equal(issuesCaption({ issuesPartial: true, issuesTruncated: false }), "开着的 issue · 有项目读不到");
  assert.equal(issuesCaption({ issuesPartial: true, issuesTruncated: true }), "开着的 issue · 数据不完整");
  assert.equal(issuesCaption(undefined), "开着的 issue");
});
