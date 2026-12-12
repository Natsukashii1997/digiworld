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
import { createNightV2Harness } from '../server/night-v2-harness.mjs';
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
  return { put, get, call, directory };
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

test('夜巡 v2 晨报来源：已归档的夜巡照旧能回读；锁定来源变化时只回「未知」、不给旧产物', async t => {
  const { put, call, directory } = await server(t);
  const runId = records.runId, slotId = records.morning.reports[0].report.slots[0].slotId;
  await put('night-v2-morning', records.morning);
  const issue = async () => { const r = (await call(`output?runId=${runId}&slotId=${slotId}`)).body; assert.equal(r.output, null); return r.validation.issues[0]; };

  await put('night-v2-ledger', records.harness);
  assert.equal(await issue(), '应用产物回读器不可用', '来源对得上时才走到产物回读这一步');
  const source = await createNightV2Harness({ directory, readWorkspace: async () => ({}) }).morningSource({ runId });
  await put('night-v2-ledger', { ...BLANK['night-v2-ledger'], history: [{ runId, source }] });
  assert.equal(await issue(), '应用产物回读器不可用', '归档进 history 的来源照旧能回读');
  await put('night-v2-ledger', BLANK['night-v2-ledger']);
  assert.equal(await issue(), '锁定夜巡来源不可回读');

  for (const change of [
    h => { h.run.planHash = 'f'.repeat(64); h.approval.planHash = 'f'.repeat(64); },
    h => { h.run.quotaEstimatePercent = (h.run.quotaEstimatePercent ?? 0) + 1; },
    h => { h.history = [{ runId, source: { ...source, nightDate: '2026-10-07' } }]; h.run = null; },
  ]) {
    const changed = structuredClone(records.harness); change(changed);
    await put('night-v2-ledger', changed);
    assert.equal(await issue(), '锁定夜巡来源已变化');
  }
});

test('夜巡 v2 分支积压：同一物理分支跨夜只算一次，旧决策不抵新一夜，三条起 blocked', async t => {
  const { put, call } = await server(t);
  const at = (day, hour) => `2026-10-${day}T${hour}:00:00.000Z`;
  const night = (n, day, slots) => ({ runId: `00000000-0000-4000-8000-00000000000${n}`, source: { schema: 'night-v2-morning-source',
    runId: `00000000-0000-4000-8000-00000000000${n}`, nightDate: `2026-10-${day}`,
    slots: slots.map(([slotId, branch, hour]) => ({ slotId, projectId: 'p-backlog', branch, endedAt: at(day, hour) })) } });
  const history = [night(1, '05', [['a1', 'night/a', '20'], ['b1', 'night/b', '21']]), night(2, '06', [['a2', 'night/a', '20'], ['c2', 'night/c', '21']])];
  await put('night-v2-ledger', { ...BLANK['night-v2-ledger'], history });
  const backlog = async () => (await call('actions/decisions')).body.backlog.find(b => b.projectId === 'p-backlog');
  assert.deepEqual(await backlog(), { projectId: 'p-backlog', count: 3, blocked: true }, 'night/a 跨两夜只算一次');

  const merged = (slot, runN, resultAt) => { const op = structuredClone(records.actions.operations[0]);
    op.id = randomUUID(); op.status = 'merged'; op.result = { status: 'merged', at: resultAt };
    Object.assign(op.lock, { action: 'merge', projectId: 'p-backlog', branch: 'night/a', runId: `00000000-0000-4000-8000-00000000000${runN}`, slotId: slot });
    return op; };
  await put('night-v2-actions', { ...records.actions, operations: [merged('a1', 1, at('05', '22'))] });
  assert.deepEqual(await backlog(), { projectId: 'p-backlog', count: 3, blocked: true }, '第一夜的合并不能抵第二夜同一分支');
  await put('night-v2-actions', { ...records.actions, operations: [merged('a2', 2, at('06', '22'))] });
  assert.deepEqual(await backlog(), { projectId: 'p-backlog', count: 2, blocked: false });
  await put('night-v2-actions', { ...records.actions, operations: [merged('a1', 1, at('06', '23'))] });
  assert.deepEqual(await backlog(), { projectId: 'p-backlog', count: 2, blocked: false }, '晚于最近一次出现的决策也算处理过');
});

test('夜巡 v2 建议转写：待处理便签格式与正文都对得上时回读为已保存', async t => {
  const { put, call } = await server(t);
  await put('night-v2-ledger', records.harness);
  const pending = structuredClone(records.actions.operations[2]); pending.status = 'executing'; delete pending.result;
  await put('night-v2-actions', { ...records.actions, operations: [pending] });
  const r = (await call(`actions/suggestion-query?operationId=${pending.id}`)).body;
  assert.deepEqual([r.status, r.targetId], ['saved', records.actions.operations[2].result.targetId]);
});
