// 模型能力、读书书架、逆向记录的旧数据夹具（#165）：把 tests/fixtures/model-learning-reverse-records.json
// （改动前的代码合成跑出的主库状态与记录文件）放进隔离临时目录，起真实 HTTP 服务，取留下的查看接口的完整返回。
// 只用合成数据：书架文件夹是临时目录里的两个空书文件；REA 用 tests/fake-rea.mjs，不联网、不碰原生 Codex 与宿主日历。
import { mkdtemp, mkdir, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openRepository } from '../server/repository.mjs';
import { createReaProcess } from '../server/reverse-process.mjs';
import { startServer } from '../server/http.mjs';
import records from './fixtures/model-learning-reverse-records.json' with { type: 'json' };

export { records };
export const ids = records.ids;
const deny = name => async () => { throw new Error('合成测试禁止' + name); };
const fakeRea = () => createReaProcess({ command: process.execPath, prefix: [fileURLToPath(new URL('./fake-rea.mjs', import.meta.url))] });
const BOOK_TIME = new Date('2026-11-09T08:00:00.000Z');

// 准备数据目录：主库按夹具写入（书架文件夹换成临时目录），记录文件原样落盘。
// running：把指定参照物再加一次「运行中」的取证，模拟服务在取证时被杀。
export async function seedDirectory({ withRecords = true, running } = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'model-learning-reverse-')));
  const data = join(root, 'data'), books = join(root, 'books');
  await mkdir(join(books, 'sub'), { recursive: true });
  for (const [path, text] of [['合成甲.epub', 'synthetic epub'], ['sub/合成乙.pdf', 'synthetic pdf'], ['说明.txt', '不是书']]) {
    await writeFile(join(books, path), text);
    await utimes(join(books, path), BOOK_TIME, BOOK_TIME);
  }
  if (withRecords) {
    const repository = await openRepository(data);
    await repository.write(structuredClone(records.state), { initialize: true });
    const learning = JSON.parse(JSON.stringify(records.learning).replaceAll('<BOOKS>', books));
    await repository.updateLearning(() => learning, { expectedRevision: (await repository.read()).revision });
    if (running) await repository.updateReverse(list => list.map(r => r.id !== running ? r : ({ ...r, reaRuns: [...r.reaRuns, {
      id: 'synthetic-running-run', status: 'running', startedAt: '2026-11-10T03:00:00.000Z', version: '6.4.0',
      target: structuredClone(r.material.target), log: [], sequence: 0, truncated: false }] })));
    await repository.close();
    for (const [path, base64] of Object.entries(records.files)) {
      await mkdir(dirname(join(data, path)), { recursive: true, mode: 0o700 });
      await writeFile(join(data, path), Buffer.from(base64, 'base64'), { mode: 0o600 });
    }
  }
  return { root, data, books, close: () => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) };
}

export async function seededServer(options) {
  const seeded = await seedDirectory(options);
  const execute = fakeRea();
  const app = await startServer({
    directory: seeded.data, port: 0, staticRoot: join(import.meta.dirname, '../dist'),
    reverse: { execute },
    reaUpdate: { execute, fetchImpl: deny('外网'), probe: async () => [] },
    reverseNative: { connect: deny('真实原生 Codex') },
    discovery: {
      calendarHelper: { platform: 'linux', run: deny('宿主日历') },
      projectsSpace: { rosterPath: join(seeded.root, 'no-roster.json') },
      mySkills: { home: join(seeded.root, 'fake-home'), git: async () => null },
    },
  });
  const { token } = await (await fetch(`${app.url}/api/session`, { headers: { 'X-Workbench-Client': '1' } })).json();
  const request = async (path, body, { withToken = true } = {}) => {
    const headers = withToken ? { 'X-Workbench-Token': token } : {};
    const response = await fetch(`${app.url}/api${path}`, body === undefined ? { headers }
      : { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  return { ...seeded, app, request, async close() { await app.close(); await seeded.close(); } };
}

// 把返回里的临时目录换成占位，随机检查编号换成形状，便于和改动前的结果逐字段比较。
// 书的编号由书架文件夹的绝对路径算出（临时目录每次不同），换成占位；编号本身由测试另行核对。
export function normalize(value, { books, data, root }) {
  return JSON.parse(JSON.stringify(value).replaceAll(books, '<BOOKS>').replaceAll(data, '<DATA>').replaceAll(root, '<ROOT>')
    .replace(/"checkId":"[0-9a-f-]{36}"/g, '"checkId":"<UUID>"').replace(/"id":"b[0-9a-f]{40}"/g, '"id":"<BOOK_ID>"'));
}

// 留下的查看接口按固定顺序各取一次（预检要在切换版本之前：切换会让主库 revision 加一）。
export async function collect(server) {
  const { request } = server, out = {};
  const ok = async (key, path, body) => {
    const response = await request(path, body);
    if (response.status !== 200) throw new Error(`${key} 返回 ${response.status}：${JSON.stringify(response.body)}`);
    out[key] = normalize(response.body, server);
  };
  await ok('model/status', '/capabilities/model/status');
  await ok('model/history', '/capabilities/model/history');
  await ok('learning/shelf', '/learning/shelf');
  await ok('reverse/status', '/reverse/status');
  for (const name of ['W', 'S', 'F', 'I']) await ok(`reverse/query/${name}`, `/reverse/runs/query?recordId=${ids[name]}`);
  for (const name of ['reaRun', 'codex1', 'failedAi', 'claude2']) await ok(`reverse/query/W/${name}`, `/reverse/runs/query?recordId=${ids.W}&runId=${ids[name]}`);
  await ok('reverse/stop/S', '/reverse/runs/stop', { recordId: ids.S, runId: ids.stopped });
  const target = join(server.root, 'target');
  await mkdir(join(target, '合成.app/Contents/Resources'), { recursive: true });
  await writeFile(join(target, '合成.asar'), 'synthetic asar');
  await mkdir(join(target, '解包'), { recursive: true });
  await ok('reverse/check/asar', '/reverse/target/check', { path: join(target, '合成.asar') });
  await ok('reverse/check/app-without-asar', '/reverse/target/check', { path: join(target, '合成.app') });
  await ok('reverse/check/dir', '/reverse/target/check', { path: join(target, '解包') });
  await ok('reverse/check/missing', '/reverse/target/check', { path: join(target, '不存在.asar') });
  const revision = (await server.app.repository.read()).revision;
  await ok('reverse/precheck/W', '/reverse/target/precheck', { recordId: ids.W, expectedRevision: revision });
  const selected = await request('/reverse/pack/select', { recordId: ids.W, versionId: ids.codex1, expectedRevision: revision });
  if (selected.status !== 200) throw new Error('pack/select 返回 ' + selected.status);
  out['reverse/select/W'] = normalize({ revision: selected.body.revision, record: selected.body.reverseRecords.find(r => r.id === ids.W) }, server);
  return out;
}

// 已下线的写接口：每个都要带令牌回 410、不带令牌回 403。
export const RETIRED_POSTS = [
  ...['preview-credentials', 'apply-credentials', 'preview-test', 'confirm-test', 'preview-book', 'confirm-book', 'read', 'check',
    'rollback-preview', 'rollback'].map(action => '/capabilities/model/' + action),
  '/learning/metadata', '/learning/folders/add', '/learning/folders/remove',
  '/reverse/runs/start',
];
