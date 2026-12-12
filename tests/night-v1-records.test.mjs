// 夜巡 v1 已下线（#111）。正式入口关着能力定时器，也没有一次夜巡能启动；留下的只有查看和停止：
// GET night/status、history、targets、morning-reports、draft-history，POST night/stop。
// 夹具 tests/fixtures/night-v1-records.json 是改动前的代码合成跑出的记录文件（base64），原样放进数据目录。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { startServer } from '../server/http.mjs';
import { createNightCapability } from '../server/night-capability.mjs';
import records from './fixtures/night-v1-records.json' with { type: 'json' };
// 改动前的代码（main 714ea6f）对同一份夹具返回的完整结果，生成方式见 #162 审查 DW161-P2-02 的处理说明。
import responses from './fixtures/night-v1-responses.json' with { type: 'json' };

async function server(t, { withRecords = true } = {}) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'night-v1-records-')));
  if (withRecords) for (const [path, base64] of Object.entries(records.files)) {
    await mkdir(dirname(join(directory, path)), { recursive: true, mode: 0o700 });
    await writeFile(join(directory, path), Buffer.from(base64, 'base64'), { mode: 0o600 });
  }
  const app = await startServer({ directory, port: 0, staticRoot: join(import.meta.dirname, '../dist') });
  t.after(async () => { await app.close(); await rm(directory, { recursive: true, force: true }); });
  const { token } = await (await fetch(`${app.url}/api/session`, { headers: { 'X-Workbench-Client': '1' } })).json();
  const call = async (action, body) => {
    const response = await fetch(`${app.url}/api/capabilities/night/${action}`, body === undefined ? { headers: { 'X-Workbench-Token': token } }
      : { method: 'POST', headers: { 'X-Workbench-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  const anonymous = async (action) => (await fetch(`${app.url}/api/capabilities/night/${action}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status;
  return { call, anonymous };
}

test('夜巡 v1 旧记录：status、history、targets、morning-reports、draft-history 与 stop 的结果', async t => {
  const { call } = await server(t);
  const status = await call('status');
  assert.equal(status.status, 200);
  assert.deepEqual(Object.keys(status.body).sort(), ['budgetMeaning', 'draft', 'draftSha256', 'enabled', 'generation', 'options', 'requiredAgent', 'running']);
  assert.equal(status.body.enabled, false, '本数据目录没有开过夜巡授权');
  assert.equal(status.body.generation, 'initial');
  assert.deepEqual(status.body.options, {});
  assert.deepEqual(status.body.running, []);
  assert.equal(status.body.draft.end, '12:30');
  assert.deepEqual(status.body.draft.tasks.map(task => task.id), ['two']);
  assert.match(status.body.draftSha256, /^[a-f0-9]{64}$/);
  assert.equal(status.body.requiredAgent, 'Claude Code >=2.1.286 + macOS Seatbelt');
  assert.equal(status.body.budgetMeaning, 'USD执行停止阈值；账单未核验');

  const history = (await call('history')).body.items;
  assert.deepEqual(history.map(row => [row.action, row.status]).sort(), [['approval', 'verified'], ['night-run', 'verified'], ['task', 'verified']]);
  const run = history.find(row => row.action === 'night-run'), task = history.find(row => row.action === 'task');
  assert.equal(run.operationId, records.runOperationId);
  assert.equal(task.sourceOperationId, records.runOperationId);
  assert.equal(task.agentTargetId, records.targetId);
  assert.equal(task.projectId, 'p');
  assert.equal(task.taskId, 'one');
  assert.equal(task.nightDate, run.nightDate);
  assert.equal(task.stopped, true);

  const targets = (await call('targets')).body.items;
  assert.deepEqual(targets.map(item => [item.id, item.projectId, item.version, item.files.map(f => f.path), item.adoption]),
    [[records.targetId, 'p', '2.1.286', ['README.md'], '待真实执行验收']]);
  const reports = (await call('morning-reports')).body.items;
  assert.equal(reports.length, 1);
  assert.equal(reports[0].operationId, records.runOperationId);
  const drafts = (await call('draft-history')).body.items;
  assert.deepEqual(drafts.map(item => [item.draft?.tasks.map(task => task.id), item.previousDraft?.tasks.map(task => task.id) ?? null]),
    [[['one'], null], [['two'], ['one']]]);

  assert.deepEqual((await call('stop', {})).body, { stopRequested: true, running: [] });
  assert.equal((await call('stop', { extra: 1 })).status, 400);
  for (const action of ['register-preview', 'register-confirm', 'unregister-preview', 'unregister', 'save-tasks', 'preview', 'confirm',
    'run', 'read', 'check', 'rollback-preview', 'rollback', 'draft-rollback-preview', 'draft-rollback', 'deliver-morning'])
    assert.equal((await call(action, {})).status, 410, action);
  assert.equal((await call('unknown-action')).status, 404);
});

test('夜巡 v1 旧记录：五个查看接口的完整返回与改动前逐字段一致；无令牌先回 403', async t => {
  const { call, anonymous } = await server(t);
  for (const action of ['status', 'history', 'targets', 'morning-reports', 'draft-history']) {
    const response = await call(action);
    assert.equal(response.status, 200, action);
    assert.deepEqual(response.body, responses[action], action);
  }
  for (const action of ['stop', 'preview', 'run', 'rollback']) assert.equal(await anonymous(action), 403, action);
});

test('夜巡 v1 空数据目录：status 与各列表为空', async t => {
  const { call } = await server(t, { withRecords: false });
  const status = (await call('status')).body;
  assert.deepEqual([status.enabled, status.draft, status.running], [false, { time: '23:00', end: '07:00', tasks: [] }, []]);
  assert.deepEqual((await call('history')).body, { items: [] });
  assert.deepEqual((await call('targets')).body, { items: [] });
  assert.deepEqual((await call('morning-reports')).body, { items: [] });
  assert.deepEqual((await call('draft-history')).body, { items: [] });
});

test('夜巡 v1 服务直接构造：不读写宿主；stop 没有运行中的任务', async () => {
  let reads = 0;
  const deny = () => { reads++; throw new Error('构造时不应读写'); };
  const night = createNightCapability({ directory: '/nonexistent-synthetic-night-v1', read: deny },
    { settings: { get: deny, assertEnabled: deny }, adapters: { capabilityFilesystem: new Proxy({}, { get: () => deny }) } });
  assert.equal(reads, 0);
  assert.deepEqual(await night.stop(), { stopRequested: true, running: [] });
  assert.equal(reads, 0);
});
