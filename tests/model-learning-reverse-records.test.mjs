// 模型能力、读书、AI 逆推启动已下线（2026-11-20 起回 410，#165 删实现）。留下的只有：
// 模型能力 GET status、history；读书 GET shelf；逆向 runs/query、runs/stop、target/check、target/precheck、pack/select、status，
// 以及服务重启时把遗留的「运行中」标成中断。
// 夹具 tests/fixtures/model-learning-reverse-records.json 是改动前的代码（main 5a59c1e）合成跑出的主库状态和记录文件；
// tests/fixtures/model-learning-reverse-responses.json 是改动前的代码对同一份夹具取的完整返回（连取两次一致）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { openRepository } from '../server/repository.mjs';
import { createCapabilitySettings } from '../server/capability-settings.mjs';
import { createCapabilitiesHttp } from '../server/capabilities-http.mjs';
import { createModelCapability } from '../server/model-capability.mjs';
import { createLearning, bookId } from '../server/learning.mjs';
import { createReverseRunner } from '../server/reverse-runner.mjs';
import { ids, seedDirectory, seededServer, collect, normalize, RETIRED_POSTS } from './model-learning-reverse-fixture.mjs';
import responses from './fixtures/model-learning-reverse-responses.json' with { type: 'json' };

const deny = () => { throw new Error('合成测试：不应调用'); };

test('旧记录：留下的查看接口完整返回与改动前逐字段一致', async t => {
  const server = await seededServer();
  t.after(() => server.close());
  assert.deepEqual(await collect(server), responses);
});

test('旧记录：模型能力、书架、逆向记录的要点', async t => {
  const server = await seededServer();
  t.after(() => server.close());
  const get = async path => (await server.request(path)).body;
  const history = (await get('/capabilities/model/history')).items;
  assert.deepEqual(history.map(row => [row.operationId, row.action, row.status]).sort(), [
    [ids.credentials, 'credentials', 'verified'], [ids.test, 'connection-test', 'verified'], [ids.book, 'single-book', 'verified'],
    [ids.rolledBack, 'single-book', 'rolled_back'], [ids.unknown, 'connection-test', 'unknown']].sort());
  assert.equal(history.find(row => row.operationId === ids.book).outputArtifactRef, ids.book + '/output.md');
  assert.ok(history.every(row => row.billedCost === null));
  const status = await get('/capabilities/model/status');
  assert.deepEqual([status.enabled, status.provider, status.model, status.hasCredential], [false, 'anthropic', 'claude-haiku-4-5-20251001', null]);

  const shelf = await get('/learning/shelf');
  assert.deepEqual(shelf.folders.map(f => [f.path, f.status]), [[server.books, 'ok']]);
  assert.deepEqual(shelf.books.map(b => [b.path, b.id]).sort(), [['sub/合成乙.pdf', bookId(server.books, 'sub/合成乙.pdf')], ['合成甲.epub', bookId(server.books, '合成甲.epub')]].sort());

  const query = async (name, runId) => get(`/reverse/runs/query?recordId=${ids[name]}${runId ? '&runId=' + runId : ''}`);
  assert.deepEqual([(await query('W')).run.id, (await query('W')).rawAvailable], [ids.claude2, true]);
  assert.equal((await query('W', ids.failedAi)).run.status, 'failed');
  assert.equal((await query('S')).run.status, 'stopped');
  assert.equal((await query('F')).run.error.code, 'SYNTHETIC_BAD_TARGET');
  assert.equal((await query('I')).run.status, 'interrupted');
  assert.deepEqual((await query('W', 'no-such-run')).run, null);
  // 改动前参照物不存在就回 500 和通用说明（逆向的输入错误没有映射成 400），这里只钉住不变。
  const missing = await server.request('/reverse/runs/query?recordId=no-such-record');
  assert.equal(missing.status, 500);
  assert.equal(missing.body.error, "本地服务处理失败，数据未被静默重置。");
});

test('已下线的写接口：带令牌回 410、不带令牌回 403，主库不变', async t => {
  const server = await seededServer();
  t.after(() => server.close());
  const before = await server.app.repository.read();
  for (const path of RETIRED_POSTS) {
    const retired = await server.request(path, { recordId: ids.W, requestId: 'synthetic-request', expectedRevision: before.revision, executor: 'rea' });
    assert.equal(retired.status, 410, path);
    assert.equal((await server.request(path, {}, { withToken: false })).status, 403, path);
  }
  assert.deepEqual(await server.app.repository.read(), before);
  assert.equal((await server.request('/capabilities/model/unknown-action')).status, 404);
});

test('服务重启：遗留的运行中取证标为中断，不自动重跑', async t => {
  const server = await seededServer({ running: ids.S });
  t.after(() => server.close());
  const { run, busy } = (await server.request(`/reverse/runs/query?recordId=${ids.S}`)).body;
  assert.equal(run.id, 'synthetic-running-run');
  assert.equal(run.status, 'interrupted');
  assert.deepEqual(run.error, { kind: 'interrupted', code: '', message: '服务重启，取证已中断；未自动重跑' });
  assert.match(run.finishedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(busy, false);
  assert.deepEqual((await server.request('/reverse/runs/stop', { recordId: ids.S, runId: run.id })).body.run, run);
});

test('空数据目录：模型能力没有连接与历史，书架为空', async t => {
  const server = await seededServer({ withRecords: false });
  t.after(() => server.close());
  const status = (await server.request('/capabilities/model/status')).body;
  assert.deepEqual([status.enabled, status.provider, status.model, status.endpoint], [false, '', '', '']);
  assert.deepEqual(status.supportedProviders, ['anthropic', 'openai']);
  assert.deepEqual((await server.request('/capabilities/model/history')).body, { items: [] });
  assert.deepEqual((await server.request('/learning/shelf')).body, { folders: [], books: [] });
});

test('直接构造：模型能力、书架、逆向 runner 构造时不碰宿主，查看结果与 HTTP 一致', async t => {
  const seeded = await seedDirectory();
  const repository = await openRepository(seeded.data);
  t.after(async () => { await repository.close(); await seeded.close(); });
  const adapters = { modelTransport: deny, runKeychainHelper: deny, resolveBookInput: deny };
  const model = createModelCapability(repository, { settings: createCapabilitySettings(repository), adapters });
  assert.deepEqual(await model.status(), responses['model/status']);
  assert.deepEqual({ items: await model.history() }, responses['model/history']);
  const capabilities = createCapabilitiesHttp(repository, { adapters });
  assert.deepEqual((await capabilities.dispatch('/api/capabilities/model/status', 'GET')).value, responses['model/status']);
  assert.deepEqual((await capabilities.dispatch('/api/capabilities/model/history', 'GET')).value, responses['model/history']);
  assert.equal(await capabilities.dispatch('/api/reverse/status', 'GET'), null);

  assert.deepEqual(normalize(await createLearning(repository).shelf(), seeded), responses['learning/shelf']);

  const runner = await createReverseRunner({ repository, execute: deny, getVersion: deny });
  t.after(() => runner.close());
  for (const name of ['W', 'S', 'F', 'I']) assert.deepEqual(await runner.query({ recordId: ids[name] }), responses['reverse/query/' + name], name);
  assert.deepEqual(await runner.stop({ recordId: ids.S, runId: ids.stopped }), responses['reverse/stop/S']);
  assert.deepEqual(await runner.check({ path: seeded.root + '/不存在.asar' }), responses['reverse/check/missing']);
  assert.equal(runner.busy, false);
});
