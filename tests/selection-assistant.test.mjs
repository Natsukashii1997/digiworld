// #185 AI 划词助手：只读 Easydict 装没装、版本、在不在运行；页面只写怎么点、不教快捷键；设置页「AI 接入」一行。
// 全部合成数据：假的应用目录、假的命令执行，不读本机真实应用、不启动 Easydict。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readSelectionAssistant, easydictPaths, EASYDICT_BUNDLE } from '../server/selection-assistant.mjs';
import { selfTestRows } from '../src/settings-selftest.js';
import { createAiAccess } from '../server/ai-access.mjs';
import { openRepository } from '../server/repository.mjs';
import { startServer } from '../server/http.mjs';
import { seed } from '../src/store.js';

const out = join(import.meta.dirname, '../test-results/selection-assistant'); await fs.mkdir(out, { recursive: true });
await build({ absWorkingDir: join(import.meta.dirname, '..'), entryPoints: ['src/SelectionAssistant.jsx'], outfile: join(out, 'SelectionAssistant.mjs'),
  bundle: true, platform: 'node', format: 'esm', packages: 'external', loader: { '.css': 'empty' }, logLevel: 'silent' });
const { SelectionView, SelectionAssistantPage, statusLine, STEPS, PERMISSIONS } = await import(pathToFileURL(join(out, 'SelectionAssistant.mjs')));

const NOW = Date.parse('2026-12-18T04:00:00.000Z');
async function fakeApps(t, { bundleId = EASYDICT_BUNDLE, version = '2.30.0' } = {}) {
  const root = await fs.mkdtemp(join(tmpdir(), 'selection-synthetic-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const systemApps = join(root, 'Applications'), home = join(root, 'home');
  await fs.mkdir(join(systemApps, 'Easydict.app/Contents'), { recursive: true });
  await fs.mkdir(home, { recursive: true });
  return { systemApps, home, info: { CFBundleIdentifier: bundleId, CFBundleShortVersionString: version } };
}
// 假的命令执行：plutil 回 Info.plist 的 JSON；pgrep 按 running 回 0 / 1 / 其他错误。
const runner = (info, running) => async (cmd, args) => {
  if (cmd.endsWith('plutil')) {
    if (!info) throw Object.assign(new Error('plutil failed'), { code: 1 });
    assert.ok(args.at(-1).endsWith('Easydict.app/Contents/Info.plist'));
    return { stdout: JSON.stringify(info) };
  }
  if (cmd.endsWith('pgrep')) {
    assert.deepEqual(args, ['-x', 'Easydict']);
    if (running === true) return { stdout: '123\n' };
    throw Object.assign(new Error('pgrep'), { code: running === false ? 1 : 'ENOENT' });
  }
  throw new Error(`没想到会跑 ${cmd}`);
};

test('装了：读出版本和运行状态；pgrep 跑不起来算不知道，不冒充没在运行', async t => {
  const { systemApps, home, info } = await fakeApps(t);
  const on = await readSelectionAssistant({ home, systemApps, now: NOW, run: runner(info, true) });
  assert.equal(on.state, 'installed');
  assert.equal(on.installed, true);
  assert.equal(on.version, '2.30.0');
  assert.equal(on.running, true);
  assert.equal(on.at, '2026-12-18T04:00:00.000Z');
  assert.equal(on.tryUrl, 'easydict://query?text=Hello%20world');
  assert.equal((await readSelectionAssistant({ home, systemApps, now: NOW, run: runner(info, false) })).running, false);
  assert.equal((await readSelectionAssistant({ home, systemApps, now: NOW, run: runner(info, 'broken') })).running, null);
  const noPlist = await readSelectionAssistant({ home, systemApps, now: NOW, run: runner(null, true) });
  assert.equal(noPlist.installed, true);
  assert.equal(noPlist.version, null);
});

test('没装、同名但不是 Easydict、没配置：都如实报，不冒充装了', async t => {
  const { systemApps, home } = await fakeApps(t, { bundleId: 'com.example.Other' });
  const foreign = await readSelectionAssistant({ home, systemApps, now: NOW, run: runner({ CFBundleIdentifier: 'com.example.Other' }, true) });
  assert.equal(foreign.state, 'missing');
  assert.equal(foreign.installed, false);
  const empty = join(home, 'nothing');
  const missing = await readSelectionAssistant({ home, systemApps: empty, now: NOW, run: runner(null, false) });
  assert.equal(missing.state, 'missing');
  assert.equal(missing.install, 'brew install --cask easydict');
  assert.equal((await readSelectionAssistant({ now: NOW })).state, 'unconfigured');
  assert.deepEqual(easydictPaths('/Users/x', '/A'), ['/A/Easydict.app', '/Users/x/Applications/Easydict.app']);
});

test('页面：三个场景只写怎么点，不教快捷键；权限给系统设置链接；装了才有「试一下」', () => {
  assert.deepEqual(STEPS.map(s => s.id), ['read', 'reply', 'shot']);
  assert.ok(STEPS.find(s => s.id === 'reply').how.some(h => h.includes('替换')));
  assert.ok(STEPS.find(s => s.id === 'shot').how.some(h => h.includes('截图翻译')));
  for (const p of PERMISSIONS) assert.match(p.href, /^x-apple\.systempreferences:com\.apple\.preference\.security\?Privacy_/);
  const installed = { at: '2026-12-18T04:00:00.000Z', state: 'installed', installed: true, version: '2.30.0', running: true,
    tryUrl: 'easydict://query?text=Hello%20world', install: 'brew install --cask easydict' };
  const html = renderToStaticMarkup(React.createElement(SelectionView, { read: { data: installed, error: '' } }));
  assert.match(html, /Easydict 2\.30\.0 · 正在运行/);
  assert.match(html, /href="easydict:\/\/query\?text=Hello%20world"/);
  assert.match(html, /试一下/);
  assert.doesNotMatch(html, /⌥|Option|快捷键划词|剪贴板翻译/);
  assert.match(html, /不用记快捷键/);
  // 接入后不再出现占位页的未立项、候选文案，也不出现定稿砍掉的解释改写。
  assert.doesNotMatch(html, /还没立项|候选参考|不代表选定|PopClip|解释、改写|尚未实施/);
  // 整页（含页头的标题、导语、阶段）同样不出现这些占位文案；服务端渲染不发请求，正文停在「正在读取」。
  const full = renderToStaticMarkup(React.createElement(SelectionAssistantPage));
  assert.match(full, /<h1[^>]*>AI 划词助手<\/h1>/);
  assert.match(full, /选中文字点一下就翻译，选不中的字截图翻译。/);
  assert.match(full, /正在读取 Easydict 状态/);
  assert.doesNotMatch(full, /还没立项|候选参考|不代表选定|PopClip|解释|改写|提问|尚未实施|剪贴板翻译|快捷键划词/);
  const missing = renderToStaticMarkup(React.createElement(SelectionView, { read: { data: { ...installed, state: 'missing', installed: false, version: null, running: null }, error: '' } }));
  assert.match(missing, /还没装 Easydict/);
  assert.match(missing, /brew install --cask easydict/);
  assert.doesNotMatch(missing, /试一下/);
  assert.doesNotMatch(missing, /还没立项|候选参考|不代表选定|PopClip|解释、改写|尚未实施|剪贴板翻译/);
  assert.equal(statusLine({ state: 'installed', installed: true, version: null, running: null }), 'Easydict（版本号读不到） · 运行状态读不到');
  assert.equal(statusLine({ state: 'installed', installed: true, version: '2.30.0', running: false }), 'Easydict 2.30.0 · 没在运行，划词前先打开它');
  assert.match(statusLine({ state: 'unconfigured', installed: false }), /没有配置/);
});

test('设置页「AI 接入」一行：数码世界不调用 AI，写明外部应用和它装没装', async () => {
  const state = { connections: {}, revision: 1 };
  const ai = await createAiAccess({ readState: async () => ({}), modelStatus: async () => ({}), modelHistory: async () => [],
    probes: { claude: async () => false, codex: async () => false, easydict: async () => true } }).status();
  const row = selfTestRows({ state, ai }).find(r => r.id === 'ai');
  assert.equal(row.label, 'AI 接入');
  assert.equal(row.mark, 'net');
  assert.equal(row.result, '数码世界不调用 AI · 外部：AI 划词助手 → Easydict（Easydict 已安装）');
  const absent = await createAiAccess({ readState: async () => ({}), modelStatus: async () => ({}), modelHistory: async () => [],
    probes: { claude: async () => false, codex: async () => false, easydict: async () => false } }).status();
  assert.equal(selfTestRows({ state, ai: absent }).find(r => r.id === 'ai').mark, 'idle');
  assert.equal(selfTestRows({ state, ai: null }).find(r => r.id === 'ai').mark, 'loading');
  assert.equal(selfTestRows({ state, ai: { error: '断了' } }).find(r => r.id === 'ai').mark, 'unknown');
  assert.equal(selfTestRows({ state }).some(r => r.id === 'ai'), false);
});

test('HTTP：GET /api/selection-assistant 测试服务默认不读本机，报「未配置」；不收写请求', async t => {
  const directory = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'selection-http-synthetic-')));
  const repository = await openRepository(directory);
  await repository.write(seed(), { initialize: true });
  await repository.close();
  const app = await startServer({ directory, port: 0, staticRoot: join(import.meta.dirname, '../dist'), discovery: { defaultRoots: () => [] } });
  t.after(async () => { await app.close(); await fs.rm(directory, { recursive: true, force: true }); });
  const session = await (await fetch(app.url + '/api/session', { headers: { 'x-workbench-client': '1' } })).json();
  const response = await fetch(app.url + '/api/selection-assistant', { headers: { 'x-workbench-token': session.token } });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.state, 'unconfigured');
  assert.equal(result.installed, false);
  const write = await fetch(app.url + '/api/selection-assistant', { method: 'POST', headers: { 'x-workbench-token': session.token, 'content-type': 'application/json' }, body: '{}' });
  assert.notEqual(write.status, 200);
});
