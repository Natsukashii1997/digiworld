// 正式配置（不注入执行适配器）下，受控执行只剩查看和收尾：list、status、check、stop。
// 本测试直接往本机记录里放各种状态的旧运行，走真 HTTP 钉住这四个动作的结果。
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture.mjs";
import { stringify, parse } from "../src/serialization.js";
import { createLocalCapabilityState } from "../server/local-capability-state.mjs";
import { createControlledExecution } from "../server/controlled-execution.mjs";

const NOW = Date.parse("2026-12-12T08:00:00.000Z");
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sha = (c) => c.repeat(64);
const plan = (steps) => ({
  schema: 1, projectId: "project-a", targetId: "target-a", taskKind: "verification", goal: "合成目标",
  acceptance: ["合成验收"], budget: { maxMinutesPerStep: 5, maxTurnsPerStep: 2 },
  steps: Array.from({ length: steps }, (_, i) => ({ id: `step-${i + 1}`, goal: `第 ${i + 1} 步`, acceptance: ["完成"] })),
});
const step = (stepId, status) => ({ id: stepId, status, startedAt: null, finishedAt: null, result: null, artifact: null });
const run = (n, status, steps, extra = {}) => ({
  id: id(n), planHash: sha("a"), plan: plan(steps.length), target: { projectId: "project-a", targetId: "target-a", identity: sha("b"), workspaceRef: "合成隔离区" },
  adapterIdentity: sha("c"), authGeneration: "generation-1", mode: "synthetic", status, currentStep: 0,
  createdAt: "2026-10-20T00:00:00.000Z", approvedAt: "2026-10-20T00:00:00.000Z", stopRequestedAt: null,
  steps: steps.map((s, i) => step(`step-${i + 1}`, s)), ...extra,
});

test("受控执行旧记录：list / status / check / stop 在不接执行适配器时的结果", async () => {
  const app = await fixture({ controlledExecution: { clock: () => NOW } });
  try {
    const ledger = createLocalCapabilityState(app.repository.directory, {
      folder: "controlled-execution-ledger", initial: { schema: "controlled-execution-v1", runs: [], closedIds: [] }, validateValue: (v) => v,
    });
    const before = await ledger.read();
    await ledger.write({
      schema: "controlled-execution-v1", closedIds: [id(99)],
      runs: [
        run(1, "ready", ["ready"]), run(2, "starting", ["starting"]), run(3, "running", ["running"]),
        run(4, "unknown", ["unknown"]), run(5, "awaiting_gate", ["verified", "pending"]), run(6, "completed", ["verified"]),
        run(7, "running", ["running"]), run(8, "stopping", ["running"], { stopRequestedAt: "2026-10-21T00:00:00.000Z" }),
      ],
    }, { expectedSha256: before.sha256, action: "seed", targetRef: "test" });
    const session = await (await fetch(app.url + "/api/session", { headers: { "x-workbench-client": "1" } })).json();
    const call = async (action, data) => {
      const response = await fetch(app.url + "/api/controlled-execution/" + action, {
        method: "POST", headers: { "x-workbench-token": session.token, "content-type": "application/json" }, body: stringify(data),
      });
      return { status: response.status, body: parse(await response.text()) };
    };
    const brief = (r) => r.run ? { status: r.status, run: r.run.status, steps: r.run.steps.map((s) => [s.status, s.finishedAt, s.result?.reason ?? null]), stopRequestedAt: r.run.stopRequestedAt, ...(r.processStatus ? { processStatus: r.processStatus } : {}) } : r;

    const list = await call("list", {});
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.capabilities, { enabled: false, executionMode: "disabled", productionReady: false, reason: "真实执行适配器与本任务独立授权未接入，不能启动" });
    assert.deepEqual(list.body.items.map((r) => r.status), ["ready", "starting", "running", "unknown", "awaiting_gate", "completed", "running", "stopping"]);
    assert.deepEqual(list.body.closedIds, [id(99)]);

    assert.deepEqual((await call("status", { runId: id(99) })).body, { status: "not_started" });
    assert.deepEqual((await call("status", { runId: id(98) })).body, { status: "unknown" });
    assert.equal((await call("status", { runId: id(1) })).body.run.id, id(1));
    assert.equal((await call("status", { runId: "bad" })).status, 400);

    const at = "2026-12-12T08:00:00.000Z";
    assert.deepEqual(brief((await call("check", { runId: id(2) })).body),
      { status: "cancelled", run: "cancelled", steps: [["cancelled", at, "启动准备未完成且没有原进程；已安全取消"]], stopRequestedAt: null, processStatus: "not-launched" });
    assert.deepEqual(brief((await call("check", { runId: id(3) })).body),
      { status: "unknown", run: "unknown", steps: [["unknown", at, "进程查询能力不可用；禁止重放"]], stopRequestedAt: null });
    assert.deepEqual(brief((await call("check", { runId: id(4) })).body),
      { status: "unknown", run: "unknown", steps: [["unknown", null, null]], stopRequestedAt: null });
    assert.deepEqual(brief((await call("check", { runId: id(6) })).body),
      { status: "completed", run: "completed", steps: [["verified", null, null]], stopRequestedAt: null });
    assert.equal((await call("check", { runId: id(98) })).status, 404);

    assert.deepEqual(brief((await call("stop", { runId: id(1) })).body),
      { status: "cancelled", run: "cancelled", steps: [["ready", null, null]], stopRequestedAt: at });
    assert.deepEqual(brief((await call("stop", { runId: id(5) })).body),
      { status: "cancelled", run: "cancelled", steps: [["verified", null, null], ["pending", null, null]], stopRequestedAt: at });
    assert.deepEqual(brief((await call("stop", { runId: id(6) })).body),
      { status: "completed", run: "completed", steps: [["verified", null, null]], stopRequestedAt: null });
    assert.deepEqual(brief((await call("stop", { runId: id(7) })).body),
      { status: "unknown", run: "unknown", steps: [["unknown", at, "进程查询能力不可用；禁止重放"]], stopRequestedAt: at });
    assert.deepEqual(brief((await call("stop", { runId: id(8) })).body),
      { status: "unknown", run: "unknown", steps: [["unknown", at, "进程查询能力不可用；禁止重放"]], stopRequestedAt: "2026-10-21T00:00:00.000Z" });
    assert.equal((await call("stop", { runId: id(98) })).status, 404);

    for (const action of ["preview", "confirm", "resolve", "start", "gate-preview", "gate", "collect"])
      assert.equal((await call(action, { runId: id(1) })).status, 410, action);
  } finally { await app.close(); }
});

test("受控执行旧记录：终态不被改写；starting 记录 stop 时在调用前取消", async () => {
  const app = await fixture({ controlledExecution: { clock: () => NOW } });
  try {
    const ledger = createLocalCapabilityState(app.repository.directory, {
      folder: "controlled-execution-ledger", initial: { schema: "controlled-execution-v1", runs: [], closedIds: [] }, validateValue: (v) => v,
    });
    const before = await ledger.read();
    await ledger.write({
      schema: "controlled-execution-v1", closedIds: [],
      runs: [run(11, "starting", ["starting"]), run(12, "stopped", ["stopped"]), run(13, "cancelled", ["cancelled"]), run(14, "failed", ["failed"])],
    }, { expectedSha256: before.sha256, action: "seed", targetRef: "test" });
    const session = await (await fetch(app.url + "/api/session", { headers: { "x-workbench-client": "1" } })).json();
    const call = async (action, data) => {
      const response = await fetch(app.url + "/api/controlled-execution/" + action, {
        method: "POST", headers: { "x-workbench-token": session.token, "content-type": "application/json" }, body: stringify(data),
      });
      return { status: response.status, body: parse(await response.text()) };
    };
    const brief = (r) => ({ status: r.status, run: r.run.status, steps: r.run.steps.map((s) => [s.status, s.finishedAt, s.result?.reason ?? null]), stopRequestedAt: r.run.stopRequestedAt });
    const at = "2026-12-12T08:00:00.000Z";

    for (const [n, status] of [[12, "stopped"], [13, "cancelled"], [14, "failed"]]) {
      const unchanged = { status, run: status, steps: [[status, null, null]], stopRequestedAt: null };
      assert.deepEqual(brief((await call("status", { runId: id(n) })).body), unchanged, "status " + status);
      assert.deepEqual(brief((await call("check", { runId: id(n) })).body), unchanged, "check " + status);
      assert.deepEqual(brief((await call("stop", { runId: id(n) })).body), unchanged, "stop " + status);
    }
    assert.deepEqual(brief((await call("stop", { runId: id(11) })).body),
      { status: "cancelled", run: "cancelled", steps: [["cancelled", at, "执行者调用前已取消"]], stopRequestedAt: at });
    assert.deepEqual((await call("list", {})).body.items.map((r) => r.status), ["cancelled", "stopped", "cancelled", "failed"]);
  } finally { await app.close(); }
});

test("受控执行服务：缺记录目录时拒绝构造；目录里还没有记录时 list 返回空且说明不能启动", async () => {
  for (const options of [undefined, {}, { directory: "" }])
    assert.throws(() => createControlledExecution(options), (e) => e.code === "SERVICE_INVALID" && e.status === 503);
  const service = createControlledExecution({ directory: "/nonexistent-synthetic-controlled-execution" });
  assert.deepEqual(await service.list(), { items: [], closedIds: [], capabilities: {
    enabled: false, executionMode: "disabled", productionReady: false, reason: "真实执行适配器与本任务独立授权未接入，不能启动" } });
  await assert.rejects(service.check({ runId: id(1) }), (e) => e.code === "RUN_NOT_FOUND" && e.status === 404);
});
