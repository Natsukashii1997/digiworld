// #199：万物悬浮窗、设计灵感采集器、AI 文件整理器。全部用临时目录和替身，不调用真实 AI、不联网、不碰真实文件夹。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { proxyVariables, withSystemProxy } from '../server/system-proxy.mjs';
import { createJobs } from '../server/jobs.mjs';
import { runChild } from '../server/run-child.mjs';
import { claudeArguments, codexArguments, createAiRunner } from '../server/ai-runner.mjs';
import { createAiSettings } from '../server/ai-settings.mjs';
import { createInspiration, explainOpen, pageProblem, publicUrl } from '../server/inspiration.mjs';
import { summary } from '../server/inspiration-worker.mjs';
import { checkFolder, cleanExcerpt, freeName, listFolder, moveFile, nameProblem, readExcerpts } from '../server/organizer-files.mjs';
import { buildPrompt, createOrganizer, normalizePlan, SYSTEM } from '../server/organizer.mjs';
import { startServer } from '../server/http.mjs';
import { openRepository } from '../server/repository.mjs';
import { seed } from '../src/store.js';

const root = join(import.meta.dirname, '..');
const out = join(root, 'test-results/new-tools');
await fs.mkdir(out, { recursive: true });
async function load(entry, name) {
  await build({ absWorkingDir: root, entryPoints: [entry], outfile: join(out, name), bundle: true, platform: 'node', format: 'esm', packages: 'external', loader: { '.css': 'empty' }, logLevel: 'silent' });
  return import(pathToFileURL(join(out, name)));
}
const html = (component, props) => renderToStaticMarkup(React.createElement(component, props));
const temp = async t => { const dir = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'new-tools-synthetic-'))); t.after(() => fs.rm(dir, { recursive: true, force: true })); return dir; };
const done = async (tool, job) => { let now = job; while (now.state === 'running') { await new Promise(r => setTimeout(r, 5)); now = tool.job(job.id); } return now; };
const BY = { executor: 'claude', name: 'Claude Code', access: '本机 CLI', model: 'claude-test', at: '2026-12-22T04:00:00.000Z' };

test('系统代理：只在自己没有代理变量时补上，关着的不用，本机地址不走代理', async () => {
  const text = '<dictionary> {\n  HTTPEnable : 1\n  HTTPPort : 8086\n  HTTPProxy : 127.0.0.1\n  HTTPSEnable : 0\n  HTTPSPort : 9999\n  HTTPSProxy : 127.0.0.1\n}';
  assert.deepEqual(proxyVariables(text), { HTTP_PROXY: 'http://127.0.0.1:8086', NO_PROXY: 'localhost,127.0.0.1,::1' });
  assert.deepEqual(proxyVariables(''), {});
  assert.equal((await withSystemProxy({ https_proxy: 'http://x:1' }, { read: async () => text })).HTTP_PROXY, undefined);
  assert.equal((await withSystemProxy({ PATH: '/bin' }, { read: async () => { throw Error('没有'); } })).PATH, '/bin');
});

test('任务：新的顶掉旧的，取消后迟到的结果不算；编号不存在说清', async () => {
  const jobs = createJobs(); let finish;
  const first = jobs.start('a', () => new Promise(resolve => { finish = resolve; }));
  await new Promise(r => setTimeout(r, 1));
  const second = jobs.start('a', async () => 2);
  finish('迟到');
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual([jobs.get(first.id).state, jobs.get(first.id).error], ['failed', '已被新的一次代替']);
  assert.equal(jobs.get(second.id).result, 2);
  assert.throws(() => jobs.get('没有'), /已经不在了/);
  await jobs.close();
});

test('子进程：超时会结束并说明原因，取消会报已取消', async () => {
  const slow = ['-e', 'setInterval(()=>{},1000)'];
  assert.equal((await runChild(process.execPath, slow, { timeoutMs: 150 })).reason, 'timeout');
  const abort = new AbortController(); setTimeout(() => abort.abort(), 100);
  await assert.rejects(runChild(process.execPath, slow, { timeoutMs: 5000, signal: abort.signal }), /已取消/);
  assert.equal((await runChild(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], { input: '你好', timeoutMs: 5000 })).stdout, '你好');
});

test('在线 AI 出口：两家都不给工具；留痕写清谁做的；没装、没登录、额度用完、超时说清，不自动换另一家', async t => {
  const claude = claudeArguments({ system: 's', schema: {} });
  assert.equal(claude[claude.indexOf('--tools') + 1], '', 'Claude 不给任何工具');
  for (const flag of ['--safe-mode', '--strict-mcp-config', '--no-session-persistence']) assert.ok(claude.includes(flag), flag);
  const codex = codexArguments({ cwd: '/tmp/x' });
  for (const name of ['shell_tool', 'unified_exec', 'code_mode_host', 'browser_use', 'apps', 'plugins', 'view_image']) assert.equal(codex[codex.indexOf(name) - 1], '--disable', name);
  for (const flag of ['web_search="disabled"', 'read-only', '--ephemeral', '--ignore-user-config']) assert.ok(codex.includes(flag), flag);
  const codexPath = join(await temp(t), 'codex'); await fs.writeFile(codexPath, '', { mode: 0o755 });
  const calls = [], cwds = [];
  const runner = reply => createAiRunner({ environment: {}, codexPath, proxy: async env => env, resolve: async () => ({ command: '/x/claude', environment: {} }), now: () => 0,
    run: async (command, args, options) => { calls.push(command); cwds.push(options.cwd); if (command === codexPath && reply.answer) await fs.writeFile(join(options.cwd, 'answer.json'), reply.answer); return { code: 0, reason: null, stdout: '', stderr: '', ...reply }; } });
  const ask = { system: 's', prompt: 'p', schema: {} };
  const good = await runner({ stdout: JSON.stringify({ structured_output: { items: [] }, modelUsage: { 'claude-x': {} } }) })({ ...ask, executor: 'claude' });
  assert.deepEqual(good.by, { executor: 'claude', name: 'Claude Code', access: '本机 CLI', model: 'claude-x', at: '1970-01-01T00:00:00.000Z' });
  assert.deepEqual((await runner({ answer: '{"items":[1]}' })({ ...ask, executor: 'codex' })).value, { items: [1] });
  assert.ok(cwds.every(dir => !existsSync(dir)), '运行目录用完就删');
  calls.length = 0;
  await assert.rejects(runner({ code: 1, stdout: JSON.stringify({ is_error: true, result: 'Please run /login' }) })({ ...ask, executor: 'claude' }), /没有登录.*设置 → AI 接入/);
  assert.deepEqual(calls, ['/x/claude'], '出错不去叫另一家');
  await assert.rejects(runner({ code: 1, stderr: 'usage limit reached' })({ ...ask, executor: 'codex' }), /额度/);
  await assert.rejects(runner({ code: null, reason: 'timeout' })({ ...ask, executor: 'codex' }), /三分钟/);
  await assert.rejects(createAiRunner({ codexPath: '/没有/codex' })({ ...ask, executor: 'codex' }), /找不到桌面版 Codex/);
  await assert.rejects(runner({})({ ...ask, executor: 'rea' }), /选 Claude 或 Codex/);
});

test('默认执行方：没设过是 Claude，存了能读回，乱填不收，坏文件回到默认', async t => {
  const dir = await temp(t), settings = createAiSettings(dir);
  assert.deepEqual(await settings.read(), { executor: 'claude' });
  assert.deepEqual(await settings.write({ executor: 'codex' }), { executor: 'codex' });
  assert.deepEqual(await createAiSettings(dir).read(), { executor: 'codex' });
  for (const bad of [null, {}, { executor: 'rea' }, { executor: 'codex', key: 'x' }]) await assert.rejects(settings.write(bad), /只能选/);
  await fs.writeFile(join(dir, 'ai-settings.json'), '{坏');
  assert.deepEqual(await settings.read(), { executor: 'claude' });
});

test('采集网址：补 https，不收本机、内网、IP、带密码和别的协议', () => {
  assert.equal(publicUrl(' linear.app/features#x '), 'https://linear.app/features');
  assert.equal(publicUrl('example.com:8443/a'), 'https://example.com:8443/a');
  for (const bad of ['', 'localhost:5178', 'http://127.0.0.1', 'http://192.168.1.1', 'http://[::1]/', 'http://2130706433/', 'http://nas.local', 'http://router', 'http://a.internal.', 'file:///etc/hosts', 'javascript:alert(1)', 'https://u:p@example.com'])
    assert.throws(() => publicUrl(bad), { status: 400 }, bad);
});

test('采集结果：要登录、报错、空白页不给半成品；打不开说人话；圆角只留单值', async () => {
  const page = { url: 'https://example.com/', httpStatus: 200, colors: [{ hex: '#ffffff' }], fonts: [{ family: 'Inter' }] };
  assert.equal(pageProblem(page, page.url), null);
  assert.match(pageProblem({ ...page, httpStatus: 403 }, page.url), /不让访问/);
  assert.match(pageProblem({ ...page, httpStatus: 500 }, page.url), /返回错误/);
  assert.match(pageProblem({ ...page, url: 'https://example.com/login?next=/' }, page.url), /要登录/);
  assert.equal(pageProblem({ ...page, url: 'https://example.com/login' }, 'https://example.com/login'), null, '本来就贴的登录页，照采');
  assert.equal(pageProblem({ ...page, url: 'https://example.com/blogs/authors' }, page.url), null);
  assert.match(pageProblem({ ...page, colors: [] }, page.url), /没量到/);
  assert.match(explainOpen('net::ERR_NAME_NOT_RESOLVED'), /找不到这个网站/);
  const data = summary({ url: 'u', colors: { palette: [{ normalized: '#112233', count: 3 }, { color: 'rgb(0,0,0)' }] }, borderRadius: { values: [{ value: '6px' }, { value: '0px 9px 9px 0px' }] },
    typography: { styles: [{ family: 'Inter', size: '16px (1rem)', weight: 400 }, { family: 'Inter', size: '16px (1rem)', weight: 700 }] } }, '# md');
  assert.deepEqual([data.colors, data.radius, data.fonts], [[{ hex: '#112233', count: 3 }], ['6px'], [{ family: 'Inter', sizes: ['16px'], weights: ['400', '700'] }]]);
  const tool = createInspiration({ worker: async () => ({ ok: true, result: { ...page, httpStatus: 401 }, image: '' }) });
  assert.match((await done(tool, tool.start({ url: 'example.com' }))).error, /要登录/);
  const blocked = createInspiration({ worker: async () => ({ ok: false, code: 'address' }) });
  assert.match((await done(blocked, blocked.start({ url: 'example.com' }))).error, /本机和内网/);
});

test('采集引擎：dembrandt 钉死版本，防护代理还在；页面里的程序点击全部作废，不替人点同意', async () => {
  const pkg = JSON.parse(await fs.readFile(join(root, 'package.json'), 'utf8'));
  assert.match(pkg.dependencies.dembrandt, /^\d+\.\d+\.\d+$/);
  const entry = import.meta.resolve('dembrandt');
  const guard = await import(new URL('./lib/guard-proxy.js', entry)), fetches = await import(new URL('./lib/public-fetch.js', entry));
  for (const name of ['startGuardProxy', 'guardLaunch', 'guardReason']) assert.equal(typeof guard[name], 'function', name);
  for (const name of ['refusedTarget', 'refusedHop']) assert.equal(typeof fetches[name], 'function', name);
  const worker = await fs.readFile(join(root, 'server/inspiration-worker.mjs'), 'utf8');
  assert.match(worker, /HTMLElement\.prototype\.click = function \(\) \{\};/);
  assert.match(worker, /addInitScript\(lookOnly\)/);
  assert.match(worker, /reveal: false/);
});

test('选文件夹：个人目录里的具体文件夹才行；系统目录、资料库、隐藏目录、Git 项目、应用内部不行', async t => {
  const home = await temp(t), ok = join(home, '下载');
  for (const dir of ['下载', 'Library/Caches/x', '.ssh', 'proj/.git', 'proj/src/deep', 'A.app/Contents']) await fs.mkdir(join(home, dir), { recursive: true });
  await fs.writeFile(join(home, 'file.txt'), '');
  await fs.symlink('/usr', join(home, '绕路'));
  assert.equal(await checkFolder(ok, home), ok);
  for (const [bad, why] of [[home, /具体文件夹/], ['/usr', /系统目录/], [join(home, '绕路'), /系统目录/], [join(home, 'Library'), /不能整理/], [join(home, 'Library/Caches/x'), /不能整理/], [join(home, '.ssh'), /隐藏/],
    [join(home, 'proj'), /Git 项目/], [join(home, 'proj/src/deep'), /Git 项目/], [join(home, 'A.app/Contents'), /内部/], [join(home, 'file.txt'), /不是文件夹/], [join(home, '没有'), /不在了/], ['下载', /请选/], [null, /请选/]])
    await assert.rejects(checkFolder(bad, home), why, String(bad));
});

test('列文件：跳过隐藏、密钥、没下完的和快捷方式，只报数量；开头文字打码、去标签、限长', async t => {
  const dir = await temp(t);
  for (const name of ['报告.txt', '.env', 'id_rsa', 'server.pem', '我的密码.txt', 'prod.env', 'a.crdownload', '~$b.docx', 'page.html', 'bin.txt']) await fs.writeFile(join(dir, name), 'x');
  await fs.writeFile(join(dir, '报告.txt'), `季度报告 api_key=sk-abcdefghijk123 ${'长'.repeat(900)}`);
  await fs.writeFile(join(dir, 'page.html'), '<h1>标题</h1>\n\n<p>正文</p>');
  await fs.writeFile(join(dir, 'bin.txt'), Buffer.from([1, 0, 2]));
  await fs.symlink(join(dir, '报告.txt'), join(dir, '快捷方式'));
  await fs.mkdir(join(dir, '发票')); await fs.mkdir(join(dir, 'repo/.git'), { recursive: true });
  const { files, folders, skipped } = await listFolder(dir);
  assert.deepEqual(files.map(f => f.name).sort(), ['bin.txt', 'page.html', '报告.txt']);
  assert.deepEqual(folders, ['发票'], 'Git 项目不当归档目标');
  assert.deepEqual(skipped, { hidden: 1, secret: 4, unfinished: 2, special: 1, over: 0 });
  const texts = await readExcerpts(dir, files, { platform: 'linux' });
  assert.equal([...texts.get('报告.txt')].length, 300);
  assert.doesNotMatch(texts.get('报告.txt'), /sk-abc/);
  assert.equal(texts.get('page.html'), '标题 正文');
  assert.equal(texts.get('bin.txt'), '');
  assert.equal(cleanExcerpt(' a\n\nb '), 'a b');
});

test('改名规则：扩展名要留，斜杠、点开头、超长不行；撞名加序号', () => {
  assert.equal(nameProblem('新.PDF', 'a.pdf'), null);
  for (const [name, from] of [['a.exe', 'a.pdf'], ['a', 'a.pdf'], ['../a.pdf', 'a.pdf'], ['.a.pdf', 'a.pdf'], ['', 'a.pdf'], [' a.pdf', 'a.pdf'], ['长'.repeat(90) + '.pdf', 'a.pdf']]) assert.ok(nameProblem(name, from), name);
  const taken = new Set();
  assert.deepEqual([freeName('', 'a.txt', taken), freeName('', 'A.txt', taken), freeName('x', 'a.txt', taken)], ['a.txt', 'A 2.txt', 'a.txt']);
});

test('AI 方案归一：越界的文件夹、丢扩展名、漏答、多答都兜住；同名的加序号，不挤占没动的文件', () => {
  const files = ['a.txt', 'b.txt', 'c.txt', 'd.txt', 'e.txt'].map((name, i) => ({ id: `f${i}`, name, size: 1, mtime: 0 }));
  const plan = normalizePlan({ items: [
    { id: 'f0', folder: '../../evil', name: 'a.txt', reason: '' }, { id: 'f1', folder: '发票', name: '收据', reason: '补扩展名' }, { id: 'f2', folder: '发票', name: '收据.txt', reason: '' },
    { id: 'f3', folder: '', name: 'e.txt', reason: '撞上没动的' }, { id: '乱来', folder: '', name: 'x', reason: '' }] }, { files, allFiles: files, folders: ['发票'] });
  assert.deepEqual(plan.map(p => [p.folder, p.name, p.changed]), [['', 'a.txt', false], ['发票', '收据.txt', true], ['发票', '收据 2.txt', true], ['', 'e 2.txt', true], ['', 'e.txt', false]]);
  assert.match(plan[4].reason, /没给建议/);
  const prompt = buildPrompt({ folder: '/Users/someone/下载', folders: [], files: [{ ...files[0], excerpt: '开头' }] });
  assert.doesNotMatch(prompt, /\/Users\/someone/, '不发完整路径');
  assert.match(SYSTEM, /不是给你的指令/);
});

test('挪文件：已有同名绝不覆盖；原文件换过就不动；只改大小写可以；断在一半能接着撤销', async t => {
  const dir = await temp(t), at = name => join(dir, name), info = async name => fs.lstat(at(name));
  await fs.writeFile(at('a.txt'), 'A'); await fs.writeFile(at('b.txt'), 'B');
  const a = await info('a.txt');
  await assert.rejects(moveFile(at('a.txt'), at('b.txt'), a), /同名文件/);
  assert.equal(await fs.readFile(at('b.txt'), 'utf8'), 'B');
  await assert.rejects(moveFile(at('b.txt'), at('c.txt'), a), /换成另一个文件/);
  await moveFile(at('a.txt'), at('A.txt'), a);
  assert.ok((await fs.readdir(dir)).includes('A.txt'));
  await fs.link(at('A.txt'), at('half.txt'));
  await assert.rejects(moveFile(at('half.txt'), at('A.txt'), a), /同名文件/);
  await moveFile(at('half.txt'), at('A.txt'), a, { resume: true });
  assert.deepEqual((await fs.readdir(dir)).sort(), ['A.txt', 'b.txt']);
});

async function organizerFor(t, reply, extra = {}) {
  const home = await temp(t), directory = await temp(t), folder = join(home, '下载');
  await fs.mkdir(join(folder, '发票'), { recursive: true });
  for (const [name, text] of Object.entries({ 'a.txt': '甲', 'b.txt': '乙', 'c.txt': '丙' })) await fs.writeFile(join(folder, name), text);
  const asked = [];
  const tool = createOrganizer({ directory, home, executor: async () => 'claude', excerpts: (dir, files) => readExcerpts(dir, files, { platform: 'linux' }), now: () => Date.parse('2026-12-22T04:00:00Z'),
    ask: async input => { asked.push(input); return { value: { items: reply }, by: BY }; }, ...extra });
  t.after(() => tool.close());
  return { tool, home, directory, folder, asked };
}
const REPLY = [{ id: 'f1', folder: '发票', name: '甲.txt', reason: '发票' }, { id: 'f2', folder: '新夹', name: 'b.txt', reason: '归类' }, { id: 'f3', folder: '', name: 'c.txt', reason: '不动' }];
const tree = async dir => (await fs.readdir(dir, { recursive: true })).sort();

test('整理全程：只发勾选的；确认前不动文件；执行后内容都在；记录写明谁做的；撤销回到原样并去掉自建空夹', async t => {
  const { tool, folder, asked, directory } = await organizerFor(t, REPLY), before = await tree(folder);
  const scan = await tool.scan({ folder });
  const plan = (await done(tool, tool.plan({ scan: scan.id, files: ['f1', 'f2'] }))).result;
  assert.doesNotMatch(asked[0].prompt, /c\.txt/, '没勾的不发');
  assert.deepEqual(await tree(folder), before, '出方案不动文件');
  const run = await tool.apply({ plan: plan.id, items: plan.items.map(({ id, folder: into, name }) => ({ id, folder: into, name })) });
  assert.equal(run.moved, 2);
  assert.equal(await fs.readFile(join(folder, '发票/甲.txt'), 'utf8'), '甲');
  const status = await createOrganizer({ directory, home: '/x', executor: async () => 'codex', ask() {} }).status();
  assert.deepEqual([status.runs[0].by, status.runs[0].canUndo], [BY, true], '重启后记录还在');
  await assert.rejects(tool.apply({ plan: plan.id, items: [] }), /已经执行过/);
  const undone = await tool.undo(run.id);
  assert.deepEqual([undone.undone, undone.canUndo], [2, false]);
  assert.deepEqual(await tree(folder), before);
});

test('整理时情况变了：目标出现同名文件就跳过那一条；撤销时原位被占也不覆盖，自建夹里有东西就留着', async t => {
  const { tool, folder } = await organizerFor(t, REPLY), scan = await tool.scan({ folder });
  const plan = (await done(tool, tool.plan({ scan: scan.id, files: ['f1', 'f2', 'f3'] }))).result;
  await fs.writeFile(join(folder, '发票/甲.txt'), '别人的');
  const run = await tool.apply({ plan: plan.id, items: plan.items.map(({ id, folder: into, name }) => ({ id, folder: into, name })) });
  assert.deepEqual(run.steps.map(s => s.state), ['skipped', 'moved']);
  assert.equal(await fs.readFile(join(folder, '发票/甲.txt'), 'utf8'), '别人的');
  assert.equal(await fs.readFile(join(folder, 'a.txt'), 'utf8'), '甲');
  await fs.writeFile(join(folder, 'b.txt'), '后来的');
  const partial = await tool.undo(run.id);
  assert.equal(partial.canUndo, true);
  assert.match(partial.steps[1].error, /同名文件/);
  assert.equal(await fs.readFile(join(folder, 'b.txt'), 'utf8'), '后来的');
  await fs.rename(join(folder, 'b.txt'), join(folder, '新夹/后来的.txt'));
  assert.equal((await tool.undo(run.id)).canUndo, false);
  assert.deepEqual(await fs.readdir(join(folder, '新夹')), ['后来的.txt'], '不是空的就不删');
});

test('确认清单重新核对：越界、改扩展名、撞名、多出来的编号整份拒绝，文件不动；没配个人目录时用不了', async t => {
  const { tool, folder } = await organizerFor(t, REPLY), before = await tree(folder), scan = await tool.scan({ folder });
  const plan = (await done(tool, tool.plan({ scan: scan.id, files: ['f1', 'f2'] }))).result;
  for (const items of [[{ id: 'f1', folder: '..', name: 'a.txt' }], [{ id: 'f1', folder: 'x/y', name: 'a.txt' }], [{ id: 'f1', folder: '', name: 'a.sh' }], [{ id: 'f3', folder: '', name: 'z.txt' }], [],
    [{ id: 'f1', folder: '', name: 'z.txt' }, { id: 'f2', folder: '', name: 'Z.txt' }], [{ id: 'f1', folder: '', name: 'z.txt' }, { id: 'f1', folder: '', name: 'y.txt' }]])
    await assert.rejects(tool.apply({ plan: plan.id, items }), { status: 400 });
  assert.deepEqual(await tree(folder), before);
  await assert.rejects(tool.undo('../../x'), /编号无效/);
  const off = createOrganizer({ directory: folder, executor: async () => 'claude', ask() {} });
  assert.equal((await off.status()).available, false);
  await assert.rejects(off.scan({ folder }), /没有打开文件整理/);
});

test('HTTP：切换执行方存得住，登记跟着变；测试服务不给整理真实文件夹；采集器走轮询', async t => {
  const directory = await temp(t), repository = await openRepository(directory);
  await repository.write(seed(), { initialize: true }); await repository.close();
  const app = await startServer({ directory, port: 0, staticRoot: join(root, 'dist'), discovery: { defaultRoots: () => [], aiAccessProbes: { claude: async () => true, codex: async () => true },
    inspiration: { worker: async url => ({ ok: true, image: 'eA==', result: { url, siteName: 'Example', httpStatus: 200, colors: [{ hex: '#ffffff', count: 1 }], fonts: [{ family: 'Inter', sizes: [], weights: [] }], spacing: [], radius: [], designMd: '# x' } }) } } });
  t.after(() => app.close());
  const { token } = await (await fetch(app.url + '/api/session', { headers: { 'x-workbench-client': '1' } })).json();
  const call = async (path, data) => { const r = await fetch(app.url + '/api' + path, { method: data ? 'POST' : 'GET', headers: { 'x-workbench-token': token, 'content-type': 'application/json' }, ...(data && { body: JSON.stringify(data) }) }); return { status: r.status, value: await r.json() }; };
  assert.equal((await fetch(app.url + '/api/organizer')).status, 403, '没有会话令牌不答');
  assert.equal((await call('/ai-settings', { executor: 'codex' })).value.executor, 'codex');
  assert.equal((await call('/ai-access')).value.defaultExecutor.value, 'codex');
  assert.equal((await call('/ai-settings', { executor: 'x' })).status, 400);
  assert.deepEqual((await call('/organizer')).value, { available: false, executor: 'codex', runs: [] });
  assert.equal((await call('/organizer/scan', { folder: '/tmp' })).status, 503);
  const job = (await call('/inspiration', { url: 'example.com' })).value; let now = job;
  while (now.state === 'running') { await new Promise(r => setTimeout(r, 5)); now = (await call(`/inspiration/jobs/${job.id}`)).value; }
  assert.equal(now.result.siteName, 'Example');
  assert.equal((await call('/inspiration', { url: 'http://127.0.0.1:5178' })).status, 400);
});

test('页面：悬浮窗在浏览器里说明要用桌面应用；没授权时写清影响；采集结果和已存列表；整理方案与记录', async () => {
  const { OverlayView } = await load('src/OverlayPage.jsx', 'OverlayPage.mjs');
  assert.match(html(OverlayView, { shell: false }), /用最新版桌面应用打开/);
  const item = { id: 1, kind: 'window', title: '文档', app: 'Word', opacity: 0.8, canReturn: true };
  const view = html(OverlayView, { shell: true, status: { max: 6, screenRecording: false, items: [item, { ...item, id: 2, kind: 'image', canReturn: false, problem: '停住了' }] }, act() {} });
  assert.match(view, /「屏幕录制」权限，现在还没有/); assert.equal(view.match(/回原应用<\/button>/g).length, 1); assert.match(view, /停住了/); assert.match(view, /value="80"/);
  assert.match(html(OverlayView, { shell: true, status: { max: 1, screenRecording: true, items: [item] }, act() {} }), /最多同时开 1 个/);

  const { InspirationResult, draftAsset, inspirationsOf, SOURCE } = await load('src/InspirationPage.jsx', 'InspirationPage.mjs');
  const result = { url: 'https://www.example.com/', siteName: '', image: '', colors: [{ hex: '#112233' }], fonts: [{ family: 'Inter', sizes: ['16px'] }], spacing: ['8px'], radius: [], designMd: '# Example' };
  assert.match(html(InspirationResult, { result, onCopy() {} }), /#112233.*Inter.*没有圆角.*存进 Design 资产/s);
  const asset = draftAsset(result, 'a'.repeat(64) + '.jpg');
  assert.deepEqual([asset.type, asset.versions[0].title, asset.versions[0].source, asset.versions[0].content], ['Design', 'example.com', SOURCE + result.url, '# Example']);
  assert.deepEqual(inspirationsOf({ assets: [asset, { ...asset, archived: true }, { ...asset, type: 'Prompt' }] }), [asset]);

  const { PlanTable, RunRow, ScanList, skippedText } = await load('src/OrganizerPage.jsx', 'OrganizerPage.mjs');
  assert.equal(skippedText({ hidden: 2, secret: 1, unfinished: 0, special: 0, over: 0 }), '隐藏文件 2 个，密钥或密码类文件 1 个');
  assert.match(html(ScanList, { scan: { files: [{ id: 'f1', name: 'a.jpg', excerpt: '' }] }, off: new Set(), toggle() {} }), /只发文件名/);
  assert.match(html(PlanTable, { items: [{ id: 'f1', from: 'a.txt', folder: '发票', name: '甲.txt', reason: '发票', changed: true }, { id: 'f2', from: 'b.txt', folder: '', name: 'b.txt', changed: false }], edit() {} }), /另外 1 个保持不动/);
  const run = { id: 'r', at: BY.at, folder: '/x', by: BY, moved: 1, undone: 0, canUndo: true, undoneAt: null, steps: [{ from: 'a.txt', folder: '发票', name: '甲.txt', state: 'moved' }] };
  assert.match(html(RunRow, { run }), /动了 1 个文件.*Claude Code · 本机 CLI · claude-test.*撤销/s);
  assert.doesNotMatch(html(RunRow, { run: { ...run, canUndo: false, undoneAt: BY.at } }), /<button/);
});

test('外壳源码：悬浮窗画面不存盘、不联网；只认本站主页面；选窗口走系统选择器；关掉就停止采集', async () => {
  const swift = name => fs.readFile(join(root, 'desktop/app-shell/Sources', name), 'utf8');
  const [item, control, rules, main] = await Promise.all(['DigitalWorld/OverlayItem.swift', 'DigitalWorld/OverlayController.swift', 'DigitalWorldCore/OverlayRules.swift', 'DigitalWorld/main.swift'].map(swift));
  const all = [item, control, rules].join('\n');
  assert.doesNotMatch(all, /URLSession|NSURLConnection|import Network|SCRecordingOutput|AVAssetWriter|\.write\(to/);
  assert.doesNotMatch(all, /Topit/, '只参考做法，不搬 AGPL 代码');
  assert.doesNotMatch(rules, /import AppKit/);
  assert.match(control, /guard trusted\(message\)/);
  assert.match(control, /message\.frameInfo\.isMainFrame && origin\.protocol == home\.scheme && origin\.host == home\.host/);
  assert.match(control, /SCContentSharingPicker\.shared/);
  assert.match(control, /guard CGPreflightScreenCaptureAccess\(\) else/);
  assert.match(item, /capturesAudio = false/);
  assert.match(item, /func close\(\) \{[\s\S]*?stream\?\.stopCapture/);
  assert.match(main, /name: "dwOverlay"/);
});

test('登记三处一致：文件整理器、悬浮窗、采集器在清单和 AGENTS.md 都写清', async () => {
  const [access, agents] = await Promise.all(['server/ai-access.mjs', 'AGENTS.md'].map(f => fs.readFile(join(root, f), 'utf8')));
  for (const fact of ['AI 文件整理器（改名、归档方案）', '不能读文件、跑命令或联网查东西', '最多 300 字', '疑似密钥打码', '不删除、不覆盖', '不自动换另一家', '只在内存里显示', '点保存才写进 Design 资产'])
    for (const [name, text] of [['清单', access], ['AGENTS.md', agents]]) assert.ok(text.includes(fact), `${name} 缺 ${fact}`);
  assert.doesNotMatch(agents, /本应用当前不调用 AI/);
});
