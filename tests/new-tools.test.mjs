// #199：万物悬浮窗、设计灵感采集器、AI 文件整理器。全部用临时目录和替身，不调用真实 AI、不联网、不碰真实文件夹。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { execFile } from 'node:child_process';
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
import { neverClick, refusedCode, summary } from '../server/inspiration-worker.mjs';
import { startPublicProxy } from '../server/public-proxy.mjs';
import { checkFolder, cleanExcerpt, freeName, listFolder, looksSecret, nameProblem, readExcerpts } from '../server/organizer-files.mjs';
import { locate, moveFile, openMover, volumeOf } from '../server/organizer-move.mjs';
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
// 真机用系统的排他改名；CI 是 Linux，没有那个接口，用同样「有同名就不动」的 mv 顶替，只在测试里用。
const mover = process.platform === 'darwin' ? openMover : async folder => {
  const { ino, dev } = await fs.lstat(folder);
  return { here: { ino, dev }, async close() {}, move: async (from, to) => {
    if (existsSync(join(folder, to))) return 17;
    return new Promise(resolve => execFile('mv', ['-nT', '--', from, to], { cwd: folder }, error => resolve(error ? 2 : 0)));
  } };
};
/** 在真正改名的前后插一脚，复现别的程序刚好抢在中间。 */
const meddling = ({ before = async () => {}, after = async code => code }) => { let n = 0; return async folder => {
  const real = await mover(folder);
  return { ...real, move: async (from, to) => { n++; await before(from, to, n); return after(await real.move(from, to), n); } };
}; };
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

test('任务关闭：先不接新的；在跑的判为停下，迟到的成功不算；已取消但没收完尾的也等到底', async () => {
  const jobs = createJobs(), ends = [], slow = () => new Promise(resolve => { ends.push(resolve); });
  const first = jobs.start('a', slow), second = jobs.start('b', slow);
  await new Promise(r => setTimeout(r, 1));
  jobs.cancel(first.id);
  let closed = false;
  const closing = jobs.close().then(() => { closed = true; });
  assert.throws(() => jobs.start('c', async () => 1), { status: 503 });
  assert.match(jobs.get(second.id).error, /关闭/);
  ends[1]('迟到的成功');
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual([jobs.get(second.id).state, closed], ['failed', false], '取消过的那个还没收完尾，不能算关完');
  ends[0]();
  await closing;
});

test('子进程：另起进程组、不理会终止信号的后代也要结束干净，才算停下', async t => {
  const dir = await temp(t), note = join(dir, 'pid');
  // 像浏览器那样：自己一个进程组，父进程走了也不跟着走，还攥着输出管道
  const stubborn = `process.on('SIGTERM',()=>{});require('fs').writeFileSync(${JSON.stringify(note)},String(process.pid));setInterval(()=>{},1000)`;
  const parent = `require('child_process').spawn(process.execPath,['-e',${JSON.stringify(stubborn)}],{detached:true,stdio:'inherit'});process.on('SIGTERM',()=>process.exit(0));setInterval(()=>{},1000)`;
  const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const abort = new AbortController();
  const run = runChild(process.execPath, ['-e', parent], { timeoutMs: 60_000, signal: abort.signal });
  run.catch(() => {});
  let pid = 0;
  for (let i = 0; i < 400 && !pid; i++) { await new Promise(r => setTimeout(r, 25)); pid = Number(await fs.readFile(note, 'utf8').catch(() => 0)); }
  assert.ok(pid && alive(pid));
  abort.abort();
  await assert.rejects(run, /已取消/);
  assert.equal(alive(pid), false);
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
  assert.match(pageProblem({ ...page, url: 'https://example.com/#/login' }, page.url), /要登录/, '前端路由的登录页');
  assert.match(pageProblem({ ...page, url: 'https://accounts.example.com/v3/x' }, page.url), /要登录/);
  assert.match(pageProblem({ ...page, password: true }, page.url), /要登录/, '网址没变但摆着密码框');
  assert.match(pageProblem({ ...page, title: '登录 - 某系统' }, page.url), /要登录/);
  assert.equal(pageProblem({ ...page, title: 'Signing bonus' }, page.url), null);
  for (const url of ['http://93.184.216.34/', 'http://127.0.0.1/', 'http://nas.local/', 'chrome-error://chromewebdata/']) assert.match(pageProblem({ ...page, url }, page.url), /跳到了别处/, url);
  assert.match(pageProblem({ ...page, colors: [] }, page.url), /没量到/);
  assert.match(explainOpen('net::ERR_NAME_NOT_RESOLVED'), /找不到这个网站/);
  const data = summary({ url: 'u', colors: { palette: [{ normalized: '#112233', count: 3 }, { color: 'rgb(0,0,0)' }] }, borderRadius: { values: [{ value: '6px' }, { value: '0px 9px 9px 0px' }] },
    typography: { styles: [{ family: 'Inter', size: '16px (1rem)', weight: 400 }, { family: 'Inter', size: '16px (1rem)', weight: 700 }] } }, '# md');
  assert.deepEqual([data.colors, data.radius, data.fonts], [[{ hex: '#112233', count: 3 }], ['6px'], [{ family: 'Inter', sizes: ['16px'], weights: ['400', '700'] }]]);
  const tool = createInspiration({ worker: async () => ({ ok: true, result: { ...page, httpStatus: 401 }, image: '' }) });
  assert.match((await done(tool, tool.start({ url: 'example.com' }))).error, /要登录/);
  const blocked = createInspiration({ worker: async () => ({ ok: false, code: 'address' }) });
  assert.match((await done(blocked, blocked.start({ url: 'example.com' }))).error, /本机和内网/);
  await blocked.close();
  const misled = createInspiration({ worker: async () => ({ ok: false, code: 'resolved' }) });
  assert.match((await done(misled, misled.start({ url: 'example.com' }))).error, /本机.*解析.*内网.*代理/);
  await misled.close();
  const proxied = createInspiration({ worker: async () => ({ ok: false, code: 'open', viaUpstream: true, detail: 'net::ERR_NAME_NOT_RESOLVED' }) });
  assert.match((await done(proxied, proxied.start({ url: 'example.com' }))).error, /找不到这个网站.*代理.*解析不准/);
  await proxied.close();
  assert.deepEqual([refusedCode('PRIVATE', 'a.com', true), refusedCode('PRIVATE', 'a.com', false), refusedCode('PRIVATE', '10.0.0.1', true), refusedCode('PRIVATE', '[::1]', true), refusedCode('FAKE', 'a.com', true)], ['resolved', 'address', 'address', 'address', 'fake']);
  assert.throws(() => blocked.start({ url: 'example.com' }), { status: 503 });
});

test('采集引擎：dembrandt 钉死版本；带点击的脚本整段不送进网页，自带点击方法的控件也点不到；不给它绕开浏览器联网', async () => {
  const pkg = JSON.parse(await fs.readFile(join(root, 'package.json'), 'utf8'));
  assert.match(pkg.dependencies.dembrandt, /^\d+\.\d+\.\d+$/);
  const entry = import.meta.resolve('dembrandt');
  assert.equal(typeof (await import(new URL('./lib/public-fetch.js', entry))).isPrivateAddress, 'function');
  const { dismissConsent } = await import(new URL('./lib/extractors/consent.js', entry));
  const ran = [];
  class Frame { evaluate(script) { ran.push(String(script)); return Promise.resolve('点了'); } }
  class Page { constructor() { this.main = new Frame(); } mainFrame() { return this.main; } frames() { return [this.main, new Frame()]; } evaluate(script) { ran.push(String(script)); return Promise.resolve(1); } }
  const page = new Page();
  assert.equal(await dismissConsent(page), '点了', '不拦时会去点');
  ran.length = 0;
  neverClick(page); neverClick(page);
  assert.equal(await dismissConsent(page), null);
  assert.deepEqual(await page.evaluate(() => document.body.click()), []);
  assert.deepEqual(ran, []);
  assert.equal(await page.evaluate(() => document.title), 1, '只量不点的照常');
  // 升级时如果多出别的点击办法，这里会先红
  const lib = new URL('./lib/', entry), clicking = [];
  for (const name of await fs.readdir(lib, { recursive: true })) if (name.endsWith('.js') && /\.(click|tap|dblclick)\(|mouse\.(down|click)/.test(await fs.readFile(new URL(name, lib), 'utf8'))) clicking.push(name);
  assert.deepEqual(clicking.sort(), ['extractors/consent.js', 'extractors/index.js']);
  const worker = await fs.readFile(join(root, 'server/inspiration-worker.mjs'), 'utf8');
  assert.match(worker, /globalThis\.fetch = async \(\) => \{ throw/);
  assert.match(worker, /reveal: false/);
});

test('采集出口：内网和虚拟地址不连；直连就连核对过的地址；有上级代理时只交出核对过的地址，不交域名', async t => {
  const { isPrivateAddress } = await import(new URL('./lib/public-fetch.js', import.meta.resolve('dembrandt')));
  const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => { t.after(() => { server.closeAllConnections?.(); server.close(); }); resolve(server.address().port); }));
  const site = await listen(http.createServer((req, res) => res.end(`${req.headers.host}${req.url}`)));
  const get = (proxy, url) => new Promise((resolve, reject) => { const at = new URL(proxy.server); http.get({ host: at.hostname, port: at.port, path: url, headers: { host: new URL(url).host } }, res => { let body = ''; res.on('data', part => { body += part; }); res.on('end', () => resolve(body)); }).on('error', reject); });
  const connect = (proxy, target) => new Promise((resolve, reject) => { const at = new URL(proxy.server); http.request({ host: at.hostname, port: at.port, method: 'CONNECT', path: target }).on('connect', (res, socket) => { socket.destroy(); resolve(res.statusCode); }).on('error', reject).end(); });

  let asked = 0;
  const answers = { 'nas.example.com': ['10.0.0.8'], 'mixed.example.com': ['93.184.216.34', '192.168.1.1'], 'fake.example.com': ['198.18.0.7'], 'none.example.com': [] };
  const guard = await startPublicProxy({ isPrivate: isPrivateAddress, env: {}, resolve: async host => { asked++; return (answers[host] || []).map(address => ({ address })); } });
  t.after(() => guard.close());
  for (const host of ['nas.example.com', 'mixed.example.com', 'fake.example.com', '127.0.0.1', '169.254.169.254', '[::1]', '[::ffff:10.0.0.1]']) assert.equal(await connect(guard, `${host}:443`), 403, host);
  assert.equal(await connect(guard, 'none.example.com:443'), 502);
  await assert.rejects(get(guard, `http://nas.example.com:${site}/`));
  assert.deepEqual([guard.refused.get('nas.example.com'), guard.refused.get('fake.example.com'), guard.failed.get('none.example.com')], ['PRIVATE', 'FAKE', 'ENOTFOUND']);

  // 解析结果每次都变：一个连接只解析一次，连的就是核对过的那个
  asked = 0;
  const direct = await startPublicProxy({ isPrivate: address => address !== '127.0.0.1', env: {}, resolve: async () => [{ address: asked++ ? '10.0.0.1' : '127.0.0.1' }] });
  t.after(() => direct.close());
  assert.equal(await get(direct, `http://site.example.com:${site}/a?b=1`), `site.example.com:${site}/a?b=1`);
  assert.equal(asked, 1);

  const direct2 = await startPublicProxy({ isPrivate: () => false, env: {}, resolve: async () => [{ address: '127.0.0.1' }] });
  t.after(() => direct2.close());
  const seen = [], upstream = http.createServer(); upstream.on('connect', (req, socket) => { seen.push([req.url, req.headers.host]); socket.end('HTTP/1.1 200 OK\r\n\r\n'); });
  const port = await listen(upstream);
  const chained = await startPublicProxy({ isPrivate: isPrivateAddress, env: { HTTPS_PROXY: `http://127.0.0.1:${port}` }, resolve: async () => [{ address: '2606:2800:220::1' }, { address: '93.184.216.34' }] });
  t.after(() => chained.close());
  assert.equal(await connect(chained, 'site.example.com:443'), 200);
  assert.deepEqual(seen, [['93.184.216.34:443', '93.184.216.34:443']]);
  assert.deepEqual([chained.viaUpstream, direct.viaUpstream], [true, false]);
  // 对方回了不合法的状态码：只断这一个请求，出口照常
  const broken = net.createServer(socket => { socket.on('error', () => {}); socket.once('data', () => socket.end('HTTP/1.1 099 Bad\r\ncontent-length: 0\r\n\r\n')); });
  const odd = await listen(broken);
  await assert.rejects(get(direct2, `http://odd.example.com:${odd}/`));
  const switching = await listen(net.createServer(socket => { socket.on('error', () => {}); socket.once('data', () => socket.write('HTTP/1.1 101 Switching Protocols\r\nupgrade: x\r\nconnection: upgrade\r\n\r\n')); }));
  await assert.rejects(get(direct2, `http://odd.example.com:${switching}/`));
  assert.equal(await get(direct2, `http://site.example.com:${site}/ok`), `site.example.com:${site}/ok`);
  await assert.rejects(startPublicProxy({ isPrivate: isPrivateAddress, env: { ALL_PROXY: 'socks5://127.0.0.1:1' } }));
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
  await fs.mkdir(join(home, '.git'));
  await assert.rejects(checkFolder(ok, home), /Git 项目/, '个人目录自己是 Git 项目也算');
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

test('像密钥、密码的名字不列不发；普通文件名不误伤', () => {
  for (const name of ['密钥.txt', 'api_key.txt', 'apiKey.json', 'accessKeys.csv', 'putty.ppk', 'client_secret.json', 'github-token.txt', 'aws-credentials.csv', 'service account key.json', 'passwords.xlsx', '登录凭证.docx', '恢复码.txt', '令牌.md', 'key.txt', 'keys.txt', 'key (1).txt', 'key 2.txt', 'keys.xlsx', 'cookies (1).txt', 'www.example.com_cookies.txt', 'auth 副本.json', 'LastPass export.xlsx', 'gcp-key.json', 'service-account.json', 'auth.json', 'wallet.dat', 'Bitwarden export.json', 'cookies.txt', 'session.txt', 'jwt.txt', 'env.production', 'terraform.tfvars', 'terraform.tfstate.backup', 'kubeconfig', 'wallet seed phrase.txt', 'x.jks', '2fa.txt', 'backup-codes.txt'])
    assert.ok(looksSecret(name), name);
  for (const name of ['记账凭证.pdf', 'keynote 讲稿.pdf', 'monkey.jpg', 'key points.docx', 'secretary.docx', 'tokenizer 论文.pdf', '发票.pdf', 'backup 2026.zip', '会议 session 1.md', 'cookies 食谱.docx', 'wallet 设计稿.pdf', 'environment.md', 'author.json', 'hotkeys.txt', 'LastPass 使用说明.pdf']) assert.ok(!looksSecret(name), name);
});

test('读开头：列完之后换成快捷方式或别的文件，不会读到所选文件夹外面', async t => {
  const dir = await temp(t), outside = join(await temp(t), '外面.txt');
  await fs.writeFile(outside, '不该读到');
  for (const name of ['a.txt', 'b.docx', 'c.pdf', 'd.txt']) await fs.writeFile(join(dir, name), '原来的');
  const { files } = await listFolder(dir);
  for (const name of ['a.txt', 'b.docx', 'c.pdf']) { await fs.unlink(join(dir, name)); await fs.symlink(outside, join(dir, name)); }
  await fs.writeFile(join(dir, 'new'), '不该读到'); await fs.rename(join(dir, 'new'), join(dir, 'd.txt'));
  assert.deepEqual([...(await readExcerpts(dir, files)).values()].filter(Boolean), []);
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

test('挪文件：已有同名绝不覆盖；原文件换过、改过就不动；经过快捷方式不行；只改大小写可以', async t => {
  const dir = await temp(t), at = name => join(dir, name), step = async name => { const info = await fs.lstat(at(name)); return { ino: info.ino, dev: info.dev, size: info.size, mtime: info.mtimeMs }; };
  const tool = await mover(dir); t.after(() => tool.close());
  await fs.writeFile(at('a.txt'), 'A'); await fs.writeFile(at('b.txt'), 'B'); await fs.mkdir(at('real')); await fs.symlink('real', at('link'));
  const a = await step('a.txt');
  await assert.rejects(moveFile(tool, dir, 'a.txt', 'b.txt', a), /同名文件/);
  assert.equal(await fs.readFile(at('b.txt'), 'utf8'), 'B');
  await assert.rejects(moveFile(tool, dir, 'b.txt', 'c.txt', a), /换成另一个文件/);
  if (process.platform === 'darwin') {
    await assert.rejects(moveFile(tool, dir, 'a.txt', 'link/a.txt', a), /快捷方式/);
    await moveFile(tool, dir, 'a.txt', 'A.txt', a);
    assert.ok((await fs.readdir(dir)).includes('A.txt'));
    assert.equal(await locate(dir, 'a.txt', 'A.txt', a), 'to', '只改大小写也分得清挪没挪');
    await moveFile(tool, dir, 'A.txt', 'a.txt', a);
  }
  await fs.link(at('a.txt'), at('twin.txt'));
  await assert.rejects(moveFile(tool, dir, 'a.txt', 'twin.txt', a), /同名文件/, '同一个文件的另一个名字也不动');
  await fs.writeFile(at('a.txt'), '改长了一点');
  await assert.rejects(moveFile(tool, dir, 'a.txt', 'z.txt', a, { fresh: true }), /改过/);
  assert.deepEqual((await fs.readdir(dir)).sort(), ['a.txt', 'b.txt', 'link', 'real', 'twin.txt']);
});

test('源码：整理器没有任何删除文件、覆盖、复制的调用', async () => {
  for (const name of ['organizer-move.mjs', 'organizer-files.mjs']) assert.doesNotMatch(await fs.readFile(join(root, 'server', name), 'utf8'), /\bunlink\b|\brm\(|copyFile|writeFile|\blink\(|\brename\(/, name);
  const main = await fs.readFile(join(root, 'server/organizer.mjs'), 'utf8');
  assert.equal(main.match(/\bunlink\b|\brm\(|copyFile|\blink\(/), null);
  // 断电没法在测试里演：守住「记录和所在目录都等落盘」这两步还在
  assert.match(main, /await handle\.sync\(\)/); assert.match(main, /await flushed\(runsDirectory, 'r'\)/);
});

async function organizerFor(t, reply, extra = {}) {
  const home = await temp(t), directory = await temp(t), folder = join(home, '下载');
  await fs.mkdir(join(folder, '发票'), { recursive: true });
  for (const [name, text] of Object.entries({ 'a.txt': '甲', 'b.txt': '乙', 'c.txt': '丙' })) await fs.writeFile(join(folder, name), text);
  const asked = [];
  const tool = createOrganizer({ directory, home, mover, executor: async () => 'claude', excerpts: (dir, files) => readExcerpts(dir, files, { platform: 'linux' }), now: () => Date.parse('2026-12-22T04:00:00Z'),
    ask: async input => { asked.push(input); return { value: { items: reply }, by: BY }; }, ...extra });
  t.after(() => tool.close());
  return { tool, home, directory, folder, asked };
}
const REPLY = [{ id: 'f1', folder: '发票', name: '甲.txt', reason: '发票' }, { id: 'f2', folder: '新夹', name: 'b.txt', reason: '归类' }, { id: 'f3', folder: '', name: 'c.txt', reason: '不动' }];
const tree = async dir => (await fs.readdir(dir, { recursive: true })).sort();

test('整理全程：只发勾选的；确认前不动文件；执行后内容都在；记录写明谁做的；撤销回到原样并去掉自建空夹', async t => {
  const { tool, folder, asked, directory } = await organizerFor(t, REPLY), before = await tree(folder);
  const scan = await tool.scan({ folder });
  const plan = (await done(tool, await tool.plan({ scan: scan.id, executor: 'claude', files: ['f1', 'f2'] }))).result;
  assert.doesNotMatch(asked[0].prompt, /c\.txt/, '没勾的不发');
  assert.deepEqual(await tree(folder), before, '出方案不动文件');
  const run = await tool.apply({ plan: plan.id, items: plan.items.map(({ id, folder: into, name }) => ({ id, folder: into, name })) });
  assert.equal(run.moved, 2);
  assert.equal(await fs.readFile(join(folder, '发票/甲.txt'), 'utf8'), '甲');
  const status = await createOrganizer({ directory, home: '/x', executor: async () => 'codex', ask() {} }).status();
  assert.equal(status.downloads, '/x/Downloads', '#240 轮盘上「整理下载」用它');
  assert.deepEqual([status.runs[0].by, status.runs[0].canUndo], [BY, true], '重启后记录还在');
  await assert.rejects(tool.apply({ plan: plan.id, items: [] }), /已经执行过/);
  const undone = await tool.undo(run.id);
  assert.deepEqual([undone.undone, undone.canUndo], [2, false]);
  assert.deepEqual(await tree(folder), before);
});

const planned = async (tool, folder, files = ['f1', 'f2']) => { const scan = await tool.scan({ folder }), plan = (await done(tool, await tool.plan({ scan: scan.id, executor: 'claude', files }))).result; return { plan: plan.id, items: plan.items.map(({ id, folder: into, name }) => ({ id, folder: into, name })) }; };
const all = async dir => { const out = []; for (const one of await fs.readdir(dir, { recursive: true, withFileTypes: true })) if (one.isFile()) out.push(await fs.readFile(join(one.parentPath, one.name), 'utf8')); return out.sort(); };

test('核对完到动手之间文件被改存：新内容一份都不丢，放回原处；原位又被占就留在新位置，照样能撤销', async t => {
  const swap = async (dir, text) => { await fs.writeFile(join(dir, 'tmp'), text); await fs.rename(join(dir, 'tmp'), join(dir, 'a.txt')); };
  let dir;
  const one = await organizerFor(t, REPLY, { mover: meddling({ before: async (from, _to, n) => { if (n === 1) await swap(dir, '甲的新版'); } }) });
  dir = one.folder;
  const run = await one.tool.apply(await planned(one.tool, dir, ['f1']));
  assert.deepEqual([run.steps[0].state, await fs.readFile(join(dir, 'a.txt'), 'utf8')], ['skipped', '甲的新版']);
  assert.match(run.steps[0].error, /刚好被改存/);

  const two = await organizerFor(t, REPLY, { mover: meddling({ before: async (_from, _to, n) => { if (n === 1 || n === 2) await swap(dir, `第 ${n} 版`); } }) });
  dir = two.folder;
  const kept = await two.tool.apply(await planned(two.tool, dir, ['f1']));
  assert.deepEqual([kept.steps[0].state, kept.canUndo], ['moved', true]);
  assert.deepEqual(await all(dir), ['丙', '乙', '第 1 版', '第 2 版'].sort());
  await fs.rename(join(dir, 'a.txt'), join(dir, '第二版.txt'));
  assert.equal((await two.tool.undo(kept.id)).undone, 1);
  assert.equal(await fs.readFile(join(dir, 'a.txt'), 'utf8'), '第 1 版');
});

test('撤销时归档夹变成指回原目录的快捷方式：认出文件已在原位，唯一的一份不会被删', async t => {
  const { tool, folder } = await organizerFor(t, REPLY), run = await tool.apply(await planned(tool, folder, ['f2']));
  await fs.rename(join(folder, '新夹/b.txt'), join(folder, 'b.txt'));
  await fs.rmdir(join(folder, '新夹')); await fs.symlink(folder, join(folder, '新夹'));
  assert.equal((await tool.undo(run.id)).undone, 1);
  assert.equal(await fs.readFile(join(folder, 'b.txt'), 'utf8'), '乙');
  assert.ok((await fs.lstat(join(folder, '新夹'))).isSymbolicLink(), '别人放的快捷方式也不动');
});

test('文件夹身份：确认期间换成快捷方式或另一个文件夹、变成 Git 项目，都不发不动；归档夹换过或成了 Git 项目，撤销不从里面拿', async t => {
  const swapRoot = async (folder, home, link) => { await fs.rename(folder, join(home, '挪走')); if (link) { await fs.mkdir(join(home, '别处')); await fs.rename(join(home, '挪走/a.txt'), join(home, '别处/a.txt')); await fs.symlink(join(home, '别处'), folder); } else await fs.cp(join(home, '挪走'), folder, { recursive: true }); };
  for (const link of [true, false]) {
    const { tool, folder, home, asked } = await organizerFor(t, REPLY), confirmed = await planned(tool, folder), scan = await tool.scan({ folder });
    await swapRoot(folder, home, link);
    const before = await tree(home);
    await assert.rejects(tool.apply(confirmed), /换成另一个/);
    await assert.rejects(tool.plan({ scan: scan.id, executor: 'claude', files: ['f1'] }), /换成另一个/);
    assert.deepEqual([await tree(home), asked.length], [before, 1]);
  }
  const late = await organizerFor(t, REPLY), scan = await late.tool.scan({ folder: late.folder });
  await fs.mkdir(join(late.folder, '.git'));
  await assert.rejects(late.tool.plan({ scan: scan.id, executor: 'claude', files: ['f1'] }), /Git 项目/);
  assert.equal(late.asked.length, 0);

  const { tool, folder } = await organizerFor(t, REPLY), run = await tool.apply(await planned(tool, folder, ['f1']));
  await fs.mkdir(join(folder, '发票/.git'));
  const kept = await tool.undo(run.id);
  assert.deepEqual([kept.canUndo, kept.steps[0].state], [true, 'moved']); assert.match(kept.steps[0].error, /Git 项目/);
  await fs.rmdir(join(folder, '发票/.git'));
  assert.equal((await tool.undo(run.id)).canUndo, false);

  const fresh = await organizerFor(t, REPLY), items = await planned(fresh.tool, fresh.folder, ['f2']);
  await fs.mkdir(join(fresh.folder, '新夹')); // 出方案之后才冒出来的同名文件夹
  assert.match((await fresh.tool.apply(items)).steps[0].error, /不在读取时的子文件夹里/);
  assert.equal(await fs.readFile(join(fresh.folder, 'b.txt'), 'utf8'), '乙');
});

test('动到一半：改名成功但没收到回音，照实记成已挪、能撤销；断电留下的记录，没找回来之前撤销入口不消失', async t => {
  const lost = await organizerFor(t, REPLY, { mover: meddling({ after: async (code, n) => { if (n <= 2) throw Object.assign(new Error('没有回音'), { sent: true }); return code; } }) });
  const run = await lost.tool.apply(await planned(lost.tool, lost.folder, ['f1']));
  assert.deepEqual([run.steps[0].state, run.canUndo], ['moved', true]);
  assert.equal((await lost.tool.undo(run.id)).undone, 1);
  assert.equal(await fs.readFile(join(lost.folder, 'a.txt'), 'utf8'), '甲');

  const { tool, folder, directory } = await organizerFor(t, REPLY), cut = await tool.apply(await planned(tool, folder));
  const file = join(directory, 'organizer', `${cut.id}.json`), record = JSON.parse(await fs.readFile(file, 'utf8'));
  for (const step of record.steps) step.state = 'waiting';
  await fs.writeFile(file, JSON.stringify(record));
  await fs.writeFile(join(folder, 'a.txt'), '占了原位');
  await fs.rename(join(folder, '新夹/b.txt'), join(folder, '不知去向.txt'));
  const half = await tool.undo(cut.id);
  assert.deepEqual([half.undoneAt, half.canUndo, half.steps.map(s => s.state)], [null, true, ['moved', 'waiting']]);
  assert.match(half.steps[0].error, /同名文件/); assert.match(half.steps[1].error, /不在记录的位置/);
  await fs.rename(join(folder, 'a.txt'), join(folder, '让开.txt')); await fs.rename(join(folder, '不知去向.txt'), join(folder, 'b.txt'));
  const whole = await tool.undo(cut.id);
  assert.deepEqual([whole.canUndo, whole.steps.map(s => s.state)], [false, ['undone', 'skipped']]);
  assert.deepEqual(await all(folder), ['甲', '乙', '丙', '占了原位'].sort());
});

test('外接硬盘重新接上后设备号变了：磁盘编号和文件夹都没变就照样撤销；换了一块盘、认不出盘就不动，并说清怎么办', async t => {
  let disk = '盘甲';
  const { tool, folder, directory } = await organizerFor(t, REPLY, { volume: async () => disk }), before = await tree(folder);
  const run = await tool.apply(await planned(tool, folder)), file = join(directory, 'organizer', `${run.id}.json`);
  const record = JSON.parse(await fs.readFile(file, 'utf8')), old = record.root.dev + 1000;
  assert.equal(record.volume, '盘甲');
  for (const one of [record.root, ...Object.values(record.folders), ...record.steps]) one.dev = old;
  await fs.writeFile(file, JSON.stringify(record));
  const after = await tree(folder);
  for (const other of ['盘乙', null]) {
    disk = other;
    await assert.rejects(tool.undo(run.id), error => error.status === 409 && /外接硬盘/.test(error.message) && !/重新读取/.test(error.message));
    assert.deepEqual(await tree(folder), after);
  }
  disk = '盘甲';
  await fs.rename(folder, `${folder}-拔掉`);
  await assert.rejects(tool.undo(run.id), /接好硬盘/);
  await fs.rename(`${folder}-拔掉`, folder);
  const undone = await tool.undo(run.id);
  assert.deepEqual([undone.undone, undone.canUndo], [2, false]);
  assert.deepEqual(await tree(folder), before);

  // 设备号碰巧一样，但已经是另一块盘，或者这次认不出是哪块
  const same = await organizerFor(t, REPLY, { volume: async () => disk }), kept = await same.tool.apply(await planned(same.tool, same.folder, ['f1']));
  const still = await tree(same.folder);
  for (const other of ['盘乙', null]) { disk = other; await assert.rejects(same.tool.undo(kept.id), /外接硬盘/); }
  assert.deepEqual(await tree(same.folder), still);
  // 没读成编号不等于没有编号：先重试一次，还不行就停下
  let tries = 0;
  const flaky = failures => (_command, _args, _options, reply) => reply(tries++ < failures ? new Error('超时') : null, 'ABC\n');
  assert.equal(await volumeOf('/x', { run: flaky(1), platform: 'darwin' }), 'ABC');
  tries = 0;
  await assert.rejects(volumeOf('/x', { run: flaky(2), platform: 'darwin' }), /没读到.*没有动任何文件/);
});

test('刚挪完、还没来得及记账就断电：动手前的记录已经写清归档夹是哪一个，照样能撤销', async t => {
  let first;
  const { tool, folder, directory } = await organizerFor(t, REPLY, { mover: meddling({ before: async () => { const [name] = await fs.readdir(join(directory, 'organizer')); first ??= [name, await fs.readFile(join(directory, 'organizer', name), 'utf8')]; } }) });
  const run = await tool.apply(await planned(tool, folder, ['f1']));
  await fs.writeFile(join(directory, 'organizer', first[0]), first[1]);
  assert.equal(JSON.parse(first[1]).steps[0].state, 'waiting');
  const undone = await tool.undo(run.id);
  assert.deepEqual([undone.undone, undone.canUndo], [1, false]);
  assert.equal(await fs.readFile(join(folder, 'a.txt'), 'utf8'), '甲');
});

test('改名工具：同时来两条就排队，各得各的结果', { skip: process.platform === 'darwin' ? false : '系统改名接口只在 macOS 有' }, async t => {
  const dir = await temp(t), tool = await openMover(dir); t.after(() => tool.close());
  await fs.writeFile(join(dir, 'a'), 'A'); await fs.writeFile(join(dir, 'b'), 'B');
  assert.deepEqual(await Promise.all([tool.move('没有', 'x'), tool.move('a', 'a2'), tool.move('b', 'a2')]), [2, 0, 17]);
  assert.match(await volumeOf(dir), /^[0-9A-F-]{36}$/);
  assert.equal(await volumeOf(join(dir, '不存在')), null);
});

test('只发给页面写明的那一家：别处换过执行方就先停下，一个字都不发；整理多次后最早那次仍能撤销', async t => {
  let who = 'claude';
  const { tool, folder, asked } = await organizerFor(t, REPLY, { executor: async () => who }), scan = await tool.scan({ folder });
  who = 'codex';
  await assert.rejects(tool.plan({ scan: scan.id, executor: 'claude', files: ['f1'] }), /已经换成 Codex.*还没有发出去/);
  await assert.rejects(tool.plan({ scan: scan.id, files: ['f1'] }), { status: 409 });
  assert.equal(asked.length, 0);
  await done(tool, await tool.plan({ scan: scan.id, executor: 'codex', files: ['f1'] }));
  assert.equal(asked[0].executor, 'codex');
  who = 'claude';
  const first = await tool.apply(await planned(tool, folder, ['f1']));
  const file = join((await fs.realpath(folder)), 'c.txt'), runs = [];
  for (let i = 0; i < 21; i++) { const again = await tool.scan({ folder }), c = again.files.find(one => one.name.startsWith('c')); const plan = (await done(tool, await tool.plan({ scan: again.id, executor: 'claude', files: [c.id] }))).result; const run = await tool.apply({ plan: plan.id, items: [{ id: c.id, folder: '', name: 'c2.txt' }] }); runs.push(run); await tool.undo(run.id); }
  assert.ok(existsSync(file));
  assert.ok((await tool.status()).runs.some(run => run.id === first.id && run.canUndo));
});

test('整理时情况变了：目标出现同名文件就跳过那一条；撤销时原位被占也不覆盖，自建夹里有东西就留着', async t => {
  const { tool, folder } = await organizerFor(t, REPLY), scan = await tool.scan({ folder });
  const plan = (await done(tool, await tool.plan({ scan: scan.id, executor: 'claude', files: ['f1', 'f2', 'f3'] }))).result;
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
  const plan = (await done(tool, await tool.plan({ scan: scan.id, executor: 'claude', files: ['f1', 'f2'] }))).result;
  for (const items of [[{ id: 'f1', folder: '..', name: 'a.txt' }], [{ id: 'f1', folder: 'x/y', name: 'a.txt' }], [{ id: 'f1', folder: '', name: 'a.sh' }], [{ id: 'f3', folder: '', name: 'z.txt' }], [],
    [{ id: 'f1', folder: '', name: 'z.txt' }, { id: 'f2', folder: '', name: 'Z.txt' }], [{ id: 'f1', folder: '', name: 'z.txt' }, { id: 'f1', folder: '', name: 'y.txt' }]])
    await assert.rejects(tool.apply({ plan: plan.id, items }), { status: 400 });
  assert.deepEqual(await tree(folder), before);
  await assert.rejects(tool.undo('../../x'), /编号无效/);
  const off = createOrganizer({ directory: folder, executor: async () => 'claude', ask() {} });
  assert.equal((await off.status()).available, false);
  await assert.rejects(off.scan({ folder }), /没有打开文件整理/);
  await tool.close();
  assert.throws(() => tool.apply({ plan: plan.id, items: [] }), { status: 503 });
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
  assert.deepEqual((await call('/organizer')).value, { available: false, downloads: null, executor: 'codex', runs: [] });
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
  assert.doesNotMatch(view, /早于 macOS 15\.2/);
  assert.match(html(OverlayView, { shell: true, status: { max: 6, exactReturn: false, screenRecording: true, items: [{ ...item, away: true }] }, act() {} }), /早于 macOS 15\.2.*画面可能停住/s);
  assert.match(html(OverlayView, { shell: true, status: { max: 1, screenRecording: true, items: [item] }, act() {} }), /最多同时开 1 个/);

  const { InspirationResult } = await load('src/InspirationPage.jsx', 'InspirationPage.mjs'), { draftAsset, inspirationsOf, SOURCE } = await load('src/inspiration-save.js', 'inspiration-save.mjs');
  const result = { url: 'https://www.example.com/', siteName: '', image: '', colors: [{ hex: '#112233' }], fonts: [{ family: 'Inter', sizes: ['16px'] }], spacing: ['8px'], radius: [], designMd: '# Example' };
  assert.match(html(InspirationResult, { result, onCopy() {} }), /#112233.*Inter.*没有圆角.*存进 Design 资产/s);
  const asset = draftAsset(result, 'a'.repeat(64) + '.jpg');
  assert.deepEqual([asset.type, asset.versions[0].title, asset.versions[0].source, asset.versions[0].content], ['Design', 'example.com', SOURCE + result.url, '# Example']);
  assert.deepEqual(inspirationsOf({ assets: [asset, { ...asset, archived: true }, { ...asset, type: 'Prompt' }] }), [asset]);

  const { PlanTable, RunRow, ScanList, skippedText } = await load('src/OrganizerPage.jsx', 'OrganizerPage.mjs');
  assert.equal(skippedText({ hidden: 2, secret: 1, unfinished: 0, special: 0, over: 0 }), '隐藏文件 2 个，密钥或密码类文件 1 个');
  assert.match(html(ScanList, { scan: { files: [{ id: 'f1', name: 'a.jpg', excerpt: '' }] }, off: new Set(), toggle() {} }), /只发文件名/);
  assert.match(html(PlanTable, { items: [{ id: 'f1', from: 'a.txt', folder: '发票', name: '甲.txt', reason: '发票', changed: true }, { id: 'f2', from: 'b.txt', folder: '', name: 'b.txt', changed: false }], edit() {} }), /另外 1 个保持不动/);
  const run = { id: 'r', at: BY.at, folder: '/x', by: BY, moved: 1, undone: 0, unsure: 0, canUndo: true, undoneAt: null, steps: [{ from: 'a.txt', folder: '发票', name: '甲.txt', state: 'moved' }] };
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
  // 全部关掉要让还没等到结果的选择和采集作废
  assert.match(control, /func closeAll\(\) \{\s*generation \+= 1\s*picking = nil\s*chooser\?\.cancel\(\)/);
  assert.match(control, /guard let asked = self\.picking, asked == self\.generation else/);
  assert.match(control, /guard let self, asked == self\.generation else \{ return \}/);
  assert.match(main, /name: "dwOverlay"/);
});

test('登记三处一致：文件整理器、悬浮窗、采集器在清单和 docs/AI接入.md 都写清，AGENTS.md 留着明细的链接', async () => {
  const [access, detail, agents] = await Promise.all(['server/ai-access.mjs', 'docs/AI接入.md', 'AGENTS.md'].map(f => fs.readFile(join(root, f), 'utf8')));
  for (const fact of ['AI 文件整理器（改名、归档方案）', '不能读文件、跑命令或联网查东西', '最多 300 字', '疑似密钥打码', '不删除、不覆盖', '不自动换另一家', '只在内存里显示', '点保存才写进 Design 资产'])
    for (const [name, text] of [['清单', access], ['docs/AI接入.md', detail]]) assert.ok(text.includes(fact), `${name} 缺 ${fact}`);
  for (const text of [detail, agents]) assert.doesNotMatch(text, /本应用当前不调用 AI/);
  assert.ok(agents.includes('](docs/AI接入.md)'), 'AGENTS.md「AI 接入」一节要留着明细的链接');
});
