// #195 超级剪贴板：小窗、页面用合成数据渲染；转存对真实服务的现有接口跑一遍（隔离数据目录）；外壳源码做静态核对，判定与存储的单测在 Swift 那边。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { openRepository } from '../server/repository.mjs';
import { startServer } from '../server/http.mjs';
import { seed } from '../src/store.js';
import { cleanText, createTransfer, firstLine, targetsOf } from '../src/clipboard-transfer.js';
import { accessProblem, askClipboard, rowTitle } from '../src/clipboard-native.js';

const root = join(import.meta.dirname, '..');
const out = join(root, 'test-results/clipboard'); await fs.mkdir(out, { recursive: true });
await build({ absWorkingDir: root, entryPoints: ['src/ClipboardHistory.jsx'], outfile: join(out, 'ClipboardHistory.mjs'), bundle: true, platform: 'node', format: 'esm', packages: 'external', loader: { '.css': 'empty' }, logLevel: 'silent' });
const { ClipboardView, ClipRow, popupKey, transferItem } = await import(pathToFileURL(join(out, 'ClipboardHistory.mjs')));

const STATUS = { shell: true, paused: false, access: 'allowed', accessibility: true, total: 3, pinned: 1, maxItems: 500, maxDays: 30, excluded: [{ id: 'com.apple.Passwords', name: '密码' }] };
const ITEM = { id: 1, kind: 'text', title: '合成文字', at: Date.now(), copies: 1, pinned: false, app: 'com.example.app', appName: '示例应用' };
const view = (clip = {}, props = {}) => renderToStaticMarkup(React.createElement(ClipboardView, { shell: true, busy: false, onTransfer() {}, onMore() {},
  clip: { items: [ITEM], found: 1, status: STATUS, loading: false, error: '', query: '', note: null, act() {}, setNote() {}, setQuery() {}, ...clip }, ...props }));
const row = item => renderToStaticMarkup(React.createElement(ClipRow, { item: { ...ITEM, ...item }, useLabel: '粘贴' }));

test('页面：记录状态、保留规则、排除应用、历史如实显示；不提快捷键和待定；网页里打开说明要用桌面应用', () => {
  const html = view();
  assert.match(html, /正在记录，共 3 条，其中固定 1 条。保留最近 30 天、最多 500 条/);
  assert.match(html, /密码<button[^>]*aria-label="恢复记录密码"/);
  assert.match(html, /合成文字/); assert.match(html, /文字 · 示例应用 · 刚刚/, '外壳给的是毫秒时间戳');
  assert.match(html, /历史只存在这台电脑上，不进完整备份/);
  assert.match(html, /点菜单栏上的剪贴板图标/);
  assert.doesNotMatch(html, /快捷键|待定|还没立项/);
  const web = view({ status: null }, { shell: false });
  assert.match(web, /用桌面应用打开这一页/); assert.doesNotMatch(web, /清空历史/);
});

test('记不了的时候说清楚：暂停、系统没给读剪贴板、没有辅助功能、存储出错', () => {
  assert.match(view({ status: { ...STATUS, paused: true } }), /已暂停记录，现在复制的内容不会留下。.*继续记录/);
  for (const access of ['ask', 'denied']) {
    const html = view({ status: { ...STATUS, access } });
    assert.match(html, /没在记录/); assert.match(html, /去系统设置打开/);
  }
  assert.equal(accessProblem({ access: 'allowed' }), null);
  assert.equal(accessProblem({ access: 'untested' }), null);
  assert.match(view({ status: { ...STATUS, accessibility: false } }), /只会复制，要自己按 ⌘V/);
  assert.match(view({ error: '剪贴板历史打不开' }), /role="alert">剪贴板历史打不开/);
  assert.match(view({ items: [], found: 0, query: '没有' }), /没有搜到/);
  assert.match(view({ items: [], found: 0 }), /还没有记录/);
});

test('转存入口：文字给随手记和提示词，链接多一个收藏，图片和文件都不给', () => {
  assert.deepEqual(targetsOf({ kind: 'text' }), ['note', 'prompt']);
  assert.deepEqual(targetsOf({ kind: 'link' }), ['note', 'prompt', 'collection']);
  assert.deepEqual(targetsOf({ kind: 'image' }), []); assert.deepEqual(targetsOf({ kind: 'file' }), []);
  assert.match(row({ kind: 'link' }), /存个人收藏/); assert.doesNotMatch(row({}), /存个人收藏/);
  assert.doesNotMatch(row({ kind: 'image', title: '', thumb: 'data:image/png;base64,AA==' }), /存随手记/);
  assert.equal(rowTitle({ kind: 'image', title: '' }), '图片');
});

test('小窗按键：上下选、回车贴、Esc 关；输入法组字时的回车不贴', () => {
  const at = { index: 0, count: 2 };
  assert.deepEqual(popupKey({ key: 'ArrowDown' }, at), { type: 'move', index: 1 });
  assert.deepEqual(popupKey({ key: 'ArrowDown' }, { index: 1, count: 2 }), { type: 'move', index: 1 });
  assert.deepEqual(popupKey({ key: 'ArrowUp' }, at), { type: 'move', index: 0 });
  assert.deepEqual(popupKey({ key: 'Enter' }, at), { type: 'use', index: 0 });
  assert.equal(popupKey({ key: 'Enter' }, { index: 0, count: 0 }), null);
  assert.deepEqual(popupKey({ key: 'Escape' }, at), { type: 'close' });
  assert.equal(popupKey({ key: 'Enter', isComposing: true }, at), null);
  assert.equal(popupKey({ key: 'Enter', keyCode: 229 }, at), null);
  assert.equal(popupKey({ key: 'a' }, at), null);
});

test('消息通道：网页里没有外壳返回 null；桌面应用里原样交给外壳', async t => {
  assert.equal(await askClipboard('list'), null);
  const sent = [];
  globalThis.window = { webkit: { messageHandlers: { dwClipboard: { postMessage: async m => { sent.push(m); return { ok: true }; } } } } };
  t.after(() => { delete globalThis.window; });
  await askClipboard('pin', { id: 3 });
  assert.deepEqual(sent, [{ action: 'pin', id: 3 }]);
});

test('转存前读完整文字；读不到就报错，不存空内容', async () => {
  const moved = [];
  await transferItem({ id: 9 }, 'note', { ask: async (a, d) => { assert.deepEqual([a, d], ['text', { id: 9 }]); return { text: '完整内容' }; }, move: async (...x) => { moved.push(x); return { message: 'ok' }; } });
  assert.deepEqual(moved, [['note', '完整内容']]);
  await assert.rejects(transferItem({ id: 9 }, 'note', { ask: async () => ({ text: '' }), move: async () => assert.fail() }), /读不到这条的文字/);
});

test('转存走真实接口：随手记、提示词、收藏各多一条，内容不丢、别的数据不动', async t => {
  const directory = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'clipboard-synthetic-')));
  const repository = await openRepository(directory); await repository.write(seed(), { initialize: true }); await repository.close();
  const app = await startServer({ directory, port: 0, staticRoot: join(root, 'dist'), discovery: { defaultRoots: () => [] } });
  t.after(async () => { await app.close(); await fs.rm(directory, { recursive: true, force: true }); });
  const { token } = await (await fetch(app.url + '/api/session', { headers: { 'x-workbench-client': '1' } })).json();
  const request = async (path, data, method = data === undefined ? 'GET' : 'POST') => {
    const r = await fetch(app.url + '/api' + path, { method, headers: { 'x-workbench-token': token, 'content-type': 'application/json' }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
    const body = await r.json(); if (!r.ok) throw Object.assign(Error(body.error), body); return body;
  };
  const before = await request('/workspace');
  const move = createTransfer({ request, writeState: state => request('/workspace', { state }, 'PUT') });
  await move('note', '第一行\r\n第二行\u0007');
  const made = await move('prompt', '\n请把这段改写\n第二行');
  const url = 'https://example.com/a?b=1';
  assert.match((await move('collection', ` ${url}\n`)).message, /已存到个人收藏/);
  assert.match((await move('collection', url)).message, /已经收藏过/);
  const after = await request('/workspace');
  assert.equal(after.notes.length, before.notes.length + 1); assert.equal(after.notes[0].text, '第一行\n第二行');
  assert.equal(after.assets.length, before.assets.length + 1);
  assert.equal(after.assets[0].type, 'Prompt'); assert.equal(after.assets[0].versions[0].title, '请把这段改写'); assert.equal(after.assets[0].versions[0].content, '\n请把这段改写\n第二行');
  assert.equal(made.workspace.assets[0].id, after.assets[0].id);
  assert.deepEqual(after.assets.slice(1), before.assets, '原有资产不动');
  assert.equal((await request('/collection/notes')).notes.filter(n => n.sourceUrl === url).length, 1);
});

test('转存：太长、空白、不是链接都拦下；连接中断后重试沿用同一编号，不会存两份', async () => {
  const sent = []; let broken = true;
  const move = createTransfer({ writeState: async s => s, request: async (path, data) => {
    if (path.startsWith('/notes/')) { sent.push(data.id); if (broken) throw Error('连接中断'); return {}; }
    assert.fail(path);
  } });
  await assert.rejects(move('note', 'x'.repeat(20001)), /20001 字.*最多 20000 字/);
  await assert.rejects(move('note', ' \n'), /没有可以转存的文字/); await assert.rejects(move('prompt', ' '), /没有可以转存的文字/);
  await assert.rejects(move('collection', 'javascript:alert(1)'), /只有链接/); await assert.rejects(move('collection', '看 https://example.com'), /只有链接/);
  await assert.rejects(move('note', '同一条'), /连接中断/); broken = false;
  await move('note', '同一条'); await move('note', '同一条');
  assert.equal(sent[0], sent[1], '重试同一编号'); assert.notEqual(sent[1], sent[2], '存成之后再存是新的一条');
  assert.equal(firstLine('\n  标题 \n正文'), '标题'); assert.equal([...firstLine('长'.repeat(100))].length, 61);
  assert.equal(cleanText('a\r\nb\rc\td'), 'a\nb\nc\td');
});

test('外壳源码：不联网、没有快捷键；先看类型再读内容；只认本站主页面；借用的变化跳过；第三方声明齐全', async () => {
  const swift = name => fs.readFile(join(root, 'desktop/app-shell', name), 'utf8');
  const [history, panel, core, store, main, result, notices] = await Promise.all(['Sources/DigitalWorld/ClipboardHistoryController.swift', 'Sources/DigitalWorld/ClipboardPanel.swift',
    'Sources/DigitalWorldCore/ClipboardHistory.swift', 'Sources/DigitalWorldCore/ClipboardStore.swift', 'Sources/DigitalWorld/main.swift', 'Sources/DigitalWorld/ResultPanel.swift', 'THIRD_PARTY_NOTICES.md'].map(swift));
  const all = [history, panel, core, store].join('\n');
  assert.doesNotMatch(all, /URLSession|NSURLConnection|import Network/);
  assert.doesNotMatch(all, /RegisterEventHotKey|addGlobalMonitorForEvents|CGEvent\.tapCreate/, '不要快捷键（常浩 12-21）');
  assert.doesNotMatch(core + store, /import AppKit/);
  assert.ok(history.indexOf('ClipRules.skip(types: types') < history.indexOf('item.data(forType:'), '判过标记和应用才读内容');
  assert.match(history, /guard trusted\(message\)/);
  assert.match(history, /message\.frameInfo\.isMainFrame && origin\.protocol == home\.scheme && origin\.host == home\.host/);
  assert.match(history, /borrow\.claim\(on: count\)/);
  assert.equal(result.match(/beforeBorrow\(\)\n/g).length, 2, '两种借用前都先查一次');
  assert.match(main, /result\.beforeBorrow = \{ \[weak self\] in self\?\.clipboard\.poll\(\) \}/);
  assert.match(history, /prepareForNewContents\(with: \.currentHostOnly\)/);
  assert.match(panel, /frontmostApplication\?\.processIdentifier == pid else \{ return \}\n\s*KeyPost\.pasteToFrontmost\(\)/);
  for (const source of [history, panel, core]) assert.match(source, /Maccy/);
  assert.match(notices, /4f63376/); assert.match(notices, /Copyright \(c\) 2025 Alex Rodionov/); assert.match(notices, /THE SOFTWARE IS PROVIDED "AS IS"/);
});

test('数据登记两处一致：设置页清单和 docs/AI接入.md 都写只存本机、不调用 AI', async () => {
  for (const file of ['server/ai-access.mjs', 'docs/AI接入.md']) assert.match(await fs.readFile(join(root, file), 'utf8'), /超级剪贴板.{0,40}读系统剪贴板，历史只存在本机外壳自己的库.{0,120}不调用 AI、不联网/, file);
});
