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
const { SelectionView, SelectionAssistantPage, statusLine, STEPS, PERMISSIONS, CLICK_ONLY } = await import(pathToFileURL(join(out, 'SelectionAssistant.mjs')));
await build({ absWorkingDir: join(import.meta.dirname, '..'), entryPoints: ['src/AiAccessPanel.jsx'], outfile: join(out, 'AiAccessPanel.mjs'),
  bundle: true, platform: 'node', format: 'esm', packages: 'external', loader: { '.css': 'empty' }, logLevel: 'silent' });
const { AiAccessPanel } = await import(pathToFileURL(join(out, 'AiAccessPanel.mjs')));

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
});

test('身份核实不了不算装了：空包报未知、不给试一下；系统目录残留空包时继续找个人目录的正版；没权限报未知', async t => {
  const { systemApps, home, info } = await fakeApps(t);
  // 只有一个空包（Info.plist 读不了）：未知，不跑 pgrep。
  const calls = [];
  const spy = async (cmd, args) => { calls.push(cmd); return runner(null, true)(cmd, args); };
  const empty = await readSelectionAssistant({ home, systemApps, now: NOW, run: spy });
  assert.equal(empty.state, 'unknown');
  assert.equal(empty.installed, null);
  assert.equal(empty.path, join(systemApps, 'Easydict.app'));
  assert.deepEqual(calls, ['/usr/bin/plutil']);
  assert.match(statusLine(empty), /无法核实/);
  const html = renderToStaticMarkup(React.createElement(SelectionView, { read: { data: empty, error: '' } }));
  assert.doesNotMatch(html, /试一下/);
  assert.match(html, /brew install --cask easydict/);
  // 系统目录是空包，个人目录装着正版：认个人目录那份，版本照读。
  const userApp = join(home, 'Applications/Easydict.app');
  await fs.mkdir(join(userApp, 'Contents'), { recursive: true });
  const byPath = async (cmd, args) => cmd.endsWith('plutil')
    ? (args.at(-1).startsWith(userApp) ? { stdout: JSON.stringify(info) } : Promise.reject(Object.assign(new Error('plutil'), { code: 1 })))
    : { stdout: '1\n' };
  const found = await readSelectionAssistant({ home, systemApps, now: NOW, run: byPath });
  assert.equal(found.state, 'installed');
  assert.equal(found.path, userApp);
  assert.equal(found.version, '2.30.0');
  // 目录没有读权限（stat 报 EACCES）：未知，不冒充没装。
  const locked = join(home, 'locked'); await fs.mkdir(join(locked, 'Easydict.app'), { recursive: true });
  await fs.chmod(locked, 0o000);
  let denied;
  try { denied = await readSelectionAssistant({ home: join(home, 'nobody'), systemApps: locked, now: NOW, run: runner(info, true) }); }
  finally { await fs.chmod(locked, 0o755); }
  assert.equal(denied.state, 'unknown');
  assert.equal(denied.installed, null);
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
  // 替换按钮按上游 2.28.1 实际样子写：识别到输入框才出现，紧挨链接图标右边（右侧还可能有 Markdown 切换、Anki），不写「最后一个」。
  const reply = STEPS.find(s => s.id === 'reply').how;
  assert.equal(reply[0], '在输入框里选中自己写的中文');
  assert.ok(reply.some(h => h.includes('在想用的译文下方，点链接图标右边的方框右箭头')));
  assert.ok(!STEPS.some(s => s.how.some(h => h.includes('最后一个'))));
  assert.deepEqual(CLICK_ONLY, ['关掉「启用主窗口」', '打开「点击划词查询图标时才查询（需隐藏主窗口）」']);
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
  // 点一下才查要两项设置同时成立（上游 PopButtonWindow：hideMainWindow && clickQuery）。
  assert.match(html, /关掉「启用主窗口」，再打开「点击划词查询图标时才查询（需隐藏主窗口）」/);
  assert.match(html, /只开后一项不够/);
  assert.match(html, /Easydict 识别到当前是输入框，才会显示替换图标/);
  assert.doesNotMatch(html, /最后一个/);
  assert.match(html, /title="使用译文替换"/);
  // 三张示意图：浮出图标、使用译文替换按钮、菜单栏截图翻译。
  for (const label of ['选中文字后旁边浮出小图标', '译文下方链接图标右边的使用译文替换图标', '菜单栏 Easydict 图标里的截图翻译']) assert.match(html, new RegExp(`aria-label="示意：${label}"`));
  // 外发说明不做无条件的本机承诺。
  assert.match(html, /有道回退/);
  assert.match(html, /打开离线选项并下好语言包/);
  assert.match(html, /最近 10 张诊断截图/);
  assert.doesNotMatch(html, /截图识字在本机完成；|Apple 翻译在本机离线，/);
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

test('设置页「AI 接入」一行：数码世界不调用 AI，写明外部应用和它装没装；装了不亮外部访问的 ●', async () => {
  const state = { connections: {}, revision: 1 };
  const ai = await createAiAccess({ readState: async () => ({}), modelStatus: async () => ({}), modelHistory: async () => [],
    probes: { claude: async () => false, codex: async () => false, easydict: async () => true } }).status();
  const row = selfTestRows({ state, ai }).find(r => r.id === 'ai');
  assert.equal(row.label, 'AI 接入');
  assert.equal(row.mark, 'ok');
  assert.equal(row.result, '数码世界不调用 AI · 外部：AI 划词助手 → Easydict（Easydict 已安装） · 是否外发看它选的服务');
  const absent = await createAiAccess({ readState: async () => ({}), modelStatus: async () => ({}), modelHistory: async () => [],
    probes: { claude: async () => false, codex: async () => false, easydict: async () => false } }).status();
  assert.equal(selfTestRows({ state, ai: absent }).find(r => r.id === 'ai').mark, 'idle');
  const unsure = await createAiAccess({ readState: async () => ({}), modelStatus: async () => ({}), modelHistory: async () => [],
    probes: { claude: async () => false, codex: async () => false, easydict: async () => null } }).status();
  assert.equal(selfTestRows({ state, ai: unsure }).find(r => r.id === 'ai').mark, 'unknown');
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
  assert.equal(result.installed, null, '没配置就是不知道，不冒充没装');
  const write = await fetch(app.url + '/api/selection-assistant', { method: 'POST', headers: { 'x-workbench-token': session.token, 'content-type': 'application/json' }, body: '{}' });
  assert.notEqual(write.status, 200);
  // 同一测试服务的「AI 接入」也不读本机：划词助手一项是「安装状态未知」，不回退到宿主机目录。
  const ai = await (await fetch(app.url + '/api/ai-access', { headers: { 'x-workbench-token': session.token } })).json();
  const selection = ai.features.find(f => f.id === 'selection');
  assert.equal(selection.installed, null);
  assert.equal(selection.state, '安装状态未知');
});

test('HTTP：配置了 selection 时两个接口用同一个探测、说法一致，只跑 plutil 和 pgrep', async t => {
  const { systemApps, home, info } = await fakeApps(t);
  const calls = [];
  const run = async (cmd, args) => { calls.push(cmd); return runner(info, true)(cmd, args); };
  const directory = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'selection-http2-synthetic-')));
  const repository = await openRepository(directory);
  await repository.write(seed(), { initialize: true });
  await repository.close();
  const app = await startServer({ directory, port: 0, staticRoot: join(import.meta.dirname, '../dist'),
    discovery: { defaultRoots: () => [], selection: { home, systemApps, run }, aiAccessProbes: { claude: async () => false, codex: async () => false } } });
  t.after(async () => { await app.close(); await fs.rm(directory, { recursive: true, force: true }); });
  const session = await (await fetch(app.url + '/api/session', { headers: { 'x-workbench-client': '1' } })).json();
  const headers = { 'x-workbench-token': session.token };
  const page = await (await fetch(app.url + '/api/selection-assistant', { headers })).json();
  const ai = await (await fetch(app.url + '/api/ai-access', { headers })).json();
  assert.equal(page.installed, true);
  assert.equal(ai.features.find(f => f.id === 'selection').installed, true);
  assert.deepEqual([...new Set(calls)].sort(), ['/usr/bin/pgrep', '/usr/bin/plutil']);
});

test('AI 接入三处一致：清单、AGENTS.md、设置抽屉都写明切换位置和外发要点；抽屉读失败给原因和重试', async () => {
  const ai = await createAiAccess({ readState: async () => ({}), modelStatus: async () => ({}), modelHistory: async () => [],
    probes: { claude: async () => false, codex: async () => false, easydict: async () => true } }).status();
  const feature = ai.features.find(f => f.id === 'selection');
  const agents = await fs.readFile(join(import.meta.dirname, '../AGENTS.md'), 'utf8');
  const row = agents.split('\n').find(line => line.startsWith('| AI 划词助手'));
  const panel = renderToStaticMarkup(React.createElement(AiAccessPanel, { ai, onRetry() {}, onOpen() {} }));
  const facts = ['Easydict「设置 → 服务」', '有道回退', '最近 10 张诊断截图', '使用译文替换', 'macOS 15+'];
  for (const fact of facts) {
    assert.ok(Object.values(feature).join(' ').includes(fact), `清单缺 ${fact}`);
    assert.ok(row.includes(fact), `AGENTS.md 缺 ${fact}`);
    assert.ok(panel.includes(fact), `抽屉缺 ${fact}`);
  }
  for (const label of ['谁来做', '在哪切换', '怎么接', '读什么', '写到哪', '留痕']) assert.match(panel, new RegExp(`<dt>${label}</dt>`));
  assert.match(panel, /另有 5 项功能已下线/);
  const failed = renderToStaticMarkup(React.createElement(AiAccessPanel, { ai: { error: '连接断了' }, onRetry() {} }));
  assert.match(failed, /AI 接入登记读取失败：连接断了/);
  assert.match(failed, /重新读取/);
  assert.match(renderToStaticMarkup(React.createElement(AiAccessPanel, { ai: null })), /正在读取 AI 接入登记/);
});
