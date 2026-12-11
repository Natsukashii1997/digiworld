// 夜巡 v2 已下线（#111）。正式入口不注入任何夜巡 v2 适配器，留下的只有查看和收尾：
// GET status、POST stop、晨报列表 / 晨报 / 产物，早上动作的 query、decisions、suggestion-query。
// 夹具 tests/fixtures/night-v2-records.json 是改动前的代码在合成模式下真实跑出的本机记录。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { startServer } from '../server/http.mjs';
import { createLocalCapabilityState } from '../server/local-capability-state.mjs';
import { seed } from '../src/store.js';
import records from './fixtures/night-v2-records.json' with { type: 'json' };

const NOW = '2026-12-12T08:00:00.000Z';
// 执行记录（harness）用系统时钟，不吃服务的 clock 参数；只核对时间落在调用前后之间。
const between = (value, from) => Date.parse(value) >= from && Date.parse(value) <= Date.now();
const BLANK = {
  'night-v2-ledger': { schema: 'night-v2-ledger', preview: null, approval: null, run: null, history: [] },
  'night-v2-morning': { schema: 'night-v2-morning-ledger', reports: [] },
  'night-v2-actions': { schema: 'night-v2-actions-ledger', operations: [] },
};
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function server(t) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'night-v2-records-')));
  const app = await startServer({ directory, port: 0, staticRoot: join(import.meta.dirname, '../dist'), clock: () => Date.parse(NOW) });
  t.after(async () => { await app.close(); await rm(directory, { recursive: true, force: true }); });
  const initial = await app.repository.write(seed(), { initialize: true });
  await app.repository.write({ ...initial, nightV2: records.workspace.nightV2, notes: [...records.workspace.notes, ...initial.notes] });
  const ledger = folder => createLocalCapabilityState(directory, { folder, initial: BLANK[folder], validateValue: v => v });
  const put = async (folder, value) => { const l = ledger(folder), before = await l.read();
    await l.write(value, { expectedSha256: before.sha256, action: 'test-seed', targetRef: 'test' }); };
  const get = async folder => (await ledger(folder).read()).value;
  const { token } = await (await fetch(`${app.url}/api/session`, { headers: { 'X-Workbench-Client': '1' } })).json();
  const call = async (path, body) => {
    const response = await fetch(`${app.url}/api/night-v2/${path}`, body === undefined ? { headers: { 'X-Workbench-Token': token } }
      : { method: 'POST', headers: { 'X-Workbench-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  return { put, get, call };
}

test('夜巡 v2 旧运行：status 与 stop 在不接适配器时的结果', async t => {
  const { put, get, call } = await server(t);
  const runId = records.runId;
  await put('night-v2-ledger', records.harness);
  const done = await call('status');
  assert.equal(done.status, 200);
  assert.equal(done.body.schema, 'night-v2-status');
  assert.equal(done.body.runId, runId);
  assert.equal(done.body.status, 'completed');
  assert.equal(done.body.executionMode, 'disabled');
  const started = Date.now();
  assert.ok(between(done.body.serverNow, started - 5000));
  assert.equal(done.body.canRecheck, false);
  assert.equal(done.body.planRevision, records.harness.run.planRevision);
  assert.deepEqual(done.body.slots.map(s => [s.slotId, s.status]), records.harness.run.slots.map(s => [s.slotId, s.status]));
  assert.deepEqual(Object.keys(done.body).sort(), ['canRecheck', 'checks', 'currentSlotId', 'executionMode', 'nightDate', 'planRevision',
    'quotaEstimatePercent', 'recheckUntil', 'runId', 'schema', 'serverNow', 'slots', 'status', 'stopRequestedAt'].sort());

  assert.equal((await call('stop', { runId: randomUUID() })).status, 404);
  const stoppedDone = await call('stop', { runId });
  assert.equal(stoppedDone.body.status, 'completed');
  assert.ok(between(stoppedDone.body.stopRequestedAt, started));

  const running = structuredClone(records.harness);
  running.run.status = 'running'; running.run.stopRequestedAt = null; running.run.currentSlotId = running.run.slots[0].slotId;
  running.run.slots[0].status = 'running'; running.run.slots[0].roundInFlight = true; running.run.slots[0].endedAt = null;
  await put('night-v2-ledger', running);
  assert.equal((await call('stop', { runId })).body.status, 'unknown');
  let slot = (await get('night-v2-ledger')).run.slots[0];
  assert.deepEqual([slot.status, slot.fromWhere, slot.endedAt], ['unknown', '停止时进程或 worktree 状态未知，需先查询', null]);
  assert.equal((await call('stop', { runId })).body.status, 'unknown', '已请求过停止的不再改写');

  running.run.slots[0].roundInFlight = false; running.run.slots[0].prepareInFlight = true; running.run.slots[0].status = 'preparing';
  await put('night-v2-ledger', running);
  assert.equal((await call('stop', { runId })).body.status, 'unknown');

  running.run.slots[0].prepareInFlight = false; running.run.slots[0].status = 'running';
  await put('night-v2-ledger', running);
  const stopped = await call('stop', { runId });
  assert.deepEqual([stopped.body.status, stopped.body.currentSlotId, stopped.body.slots[0].status],
    ['stopped', null, 'interrupted']);
  assert.ok(between(stopped.body.slots[0].endedAt, started));
});

test('夜巡 v2 旧晨报：列表、晨报和产物在不接产物回读器时的结果', async t => {
  const { put, call } = await server(t);
  const runId = records.runId, report = records.morning.reports[0].report;
  await put('night-v2-ledger', records.harness);
  await put('night-v2-morning', records.morning);
  await put('night-v2-actions', records.actions);
  const list = await call('morning-reports');
  assert.equal(list.status, 200);
  assert.equal(list.body.schema, 'night-v2-morning-list');
  assert.deepEqual(list.body.items, [{ reportId: report.reportId, runId, nightDate: report.nightDate, readyAt: report.readyAt,
    generatedAt: report.generatedAt, status: report.status, revision: report.revision, counts: report.counts,
    quotaEstimatePercent: report.quotaEstimatePercent, decisionPending: true }]);
  assert.deepEqual(list.body.decisions.map(d => [d.slotId, d.action, d.status]),
    [[records.actions.operations[0].lock.slotId, 'continue', 'queued']]);

  const read = await call(`morning-report?runId=${runId}`);
  const expected = structuredClone(report); delete expected._fingerprint; delete expected._sourceHash;
  for (const slot of expected.slots) delete slot._outputReceipt;
  assert.deepEqual(read.body, expected);
  assert.equal((await call(`morning-report?runId=${randomUUID()}`)).status, 404);
  assert.equal((await call('morning-report?runId=bad')).status, 404);

  for (const slot of report.slots) {
    const output = await call(`output?runId=${runId}&slotId=${slot.slotId}`);
    assert.deepEqual(output.body, { schema: 'night-v2-output-view', runId, slotId: slot.slotId,
      validation: { status: 'unknown', issues: ['应用产物回读器不可用'] }, output: null });
  }
  assert.equal((await call(`output?runId=${runId}&slotId=missing`)).status, 404);

  const decisions = await call(`actions/decisions?runId=${runId}`);
  assert.equal(decisions.body.schema, 'night-v2-decisions');
  assert.deepEqual(decisions.body.backlog, [{ projectId: 'demo-project', count: 1, blocked: false }]);
  assert.deepEqual((await call('actions/decisions')).body, decisions.body);
  assert.equal((await call('actions/decisions?runId=bad')).status, 404);
});

test('夜巡 v2 旧早上动作：query 与 suggestion-query 在不接分支适配器时如何收尾', async t => {
  const { put, get, call } = await server(t);
  await put('night-v2-ledger', records.harness);
  await put('night-v2-morning', records.morning);
  const [cont, note, pending, previewed] = records.actions.operations;
  // 续跑和建议转写按「原操作编号」回读主库：原编号改回执行中能对上；复制出来的新编号对不上。
  const executing = (op, change) => { const copy = structuredClone(op); copy.status = 'executing'; delete copy.result; change?.(copy); return copy; };
  const variant = (op, change) => executing(op, copy => { copy.id = randomUUID(); change?.(copy); });
  const ops = {
    cont: executing(cont),
    contFinished: { ...structuredClone(cont), id: randomUUID() },
    contOtherId: variant(cont),
    contMissing: variant(cont, op => { op.lock.slotId = 'n3-slot-x'; }),
    contInvalid: variant(cont, op => { delete op.lock.goal; }),
    merge: variant(cont, op => { op.lock.action = 'merge'; }),
    discard: variant(cont, op => { op.lock.action = 'discard'; op.lock.retainUntil = '2026-10-14T00:00:00.000Z'; }),
    day: variant(cont, op => { op.lock.action = 'day'; }),
    note: executing(note),
    pendingChanged: executing(pending, op => { op.lock.text = '另一段文字'; }),
    noteOtherId: variant(note),
  };
  await put('night-v2-actions', { ...records.actions, operations: [ops.cont, ops.note, ops.pendingChanged, previewed,
    ...Object.entries(ops).filter(([k]) => !['cont', 'note', 'pendingChanged'].includes(k)).map(([, op]) => op)] });
  const query = async (op, kind = 'actions/query') => (await call(`${kind}?operationId=${op.id}`)).body;
  const pick = r => [r.status, r.targetId ?? null, r.at];

  assert.deepEqual(pick(await query(ops.contFinished)), ['queued', cont.result.targetId, cont.result.at], '已有结果只读回');
  assert.deepEqual(pick(await query(ops.cont)), ['queued', cont.result.targetId, NOW]);
  assert.deepEqual(pick(await query(ops.cont)), ['queued', cont.result.targetId, NOW], '再查只读回');
  assert.deepEqual(pick(await query(ops.contOtherId)), ['unknown', null, null]);
  assert.deepEqual(pick(await query(ops.contMissing)), ['not_started', null, NOW]);
  assert.deepEqual(pick(await query(ops.contInvalid)), ['unknown', null, null]);
  assert.deepEqual(pick(await query(ops.merge)), ['unknown', null, null]);
  assert.deepEqual(pick(await query(ops.discard)), ['unknown', null, null]);
  assert.deepEqual(pick(await query(ops.day)), ['dispatched',
    `night-day-${digest([ops.day.lock.runId, ops.day.lock.slotId]).slice(0, 20)}`, NOW]);
  assert.deepEqual(pick(await query(previewed, 'actions/suggestion-query')), ['not_started', null, null]);
  assert.deepEqual(pick(await query(ops.note, 'actions/suggestion-query')), ['saved', note.result.targetId, NOW]);
  assert.deepEqual(pick(await query(ops.pendingChanged, 'actions/suggestion-query')), ['unknown', null, null]);
  assert.deepEqual(pick(await query(ops.noteOtherId, 'actions/suggestion-query')), ['not_started', null, NOW]);
  assert.equal((await call(`actions/query?operationId=${note.id}`)).status, 404);
  assert.equal((await call(`actions/suggestion-query?operationId=${cont.id}`)).status, 404);
  assert.equal((await call(`actions/query?operationId=${randomUUID()}`)).status, 404);

  const stored = new Map((await get('night-v2-actions')).operations.map(op => [op.id, op]));
  assert.deepEqual(['contOtherId', 'contInvalid', 'merge', 'discard', 'pendingChanged'].map(k => stored.get(ops[k].id).status),
    ['unknown', 'unknown', 'unknown', 'unknown', 'unknown']);
  assert.equal(stored.get(ops.cont.id).status, 'queued');
  assert.equal(stored.get(ops.day.id).status, 'dispatched');

  for (const path of ['recheck', 'actions/preview', 'actions/confirm', 'actions/suggestion-preview', 'actions/suggestion-confirm', 'morning/reconcile'])
    assert.equal((await call(path, { runId: records.runId })).status, 410, path);
});
