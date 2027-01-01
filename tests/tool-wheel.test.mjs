// #232 工具轮盘：形状和落点、键盘走法、每个工具的第二圈、点下去做的事（对真实服务的现有接口跑一遍，隔离数据目录）、渲染结果；外壳源码做静态核对，坐标换算等判定的单测在 Swift 那边。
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
import { NAV, page } from '../src/pages.js';
import { makeAsset, seed } from '../src/store.js';
import { createTransfer } from '../src/clipboard-transfer.js';
import { GET_ONLY, createRunner, hasPlugin } from '../src/wheel-actions.js';
import { takeHandoff } from '../src/handoff.js';

const root = join(import.meta.dirname, '..');
const out = join(root, 'test-results/tool-wheel'); await fs.mkdir(out, { recursive: true });
const bundle = entry => build({ absWorkingDir: root, entryPoints: [`src/${entry}`], outfile: join(out, entry.replace(/\.jsx?$/, '.mjs')), bundle: true, platform: 'node', format: 'esm', packages: 'external', loader: { '.css': 'empty', '.png': 'dataurl' }, logLevel: 'silent' });
await Promise.all([bundle('tool-wheel.js'), bundle('ToolWheel.jsx')]);
const W = await import(pathToFileURL(join(out, 'tool-wheel.mjs'))), { Card, WheelView } = await import(pathToFileURL(join(out, 'ToolWheel.mjs')));
const { SIZE, CLOSED, SPAN, aimsAtFan, badgeOf, barOf, blockPath, clipLabel, dialPath, dragTo, fanOf, itemAt, itemsOf, norm, placeCard, placeWheel, point, reduce, ringAt, ringOf, ringText, sharpSize, shotOf, stepsOf, toolState, textSpan, topPrompts, wheelKey, wheelTools, zoneAt } = W;

const at = minutes => new Date(Date.UTC(2026, 11, 23, 4, minutes)).toISOString();
const prompt = (title, content, extra = {}) => ({ ...makeAsset({ type: 'Prompt', title, content }), ...extra });
const PROMPTS = [prompt('合成甲', '甲的正文'), prompt('合成乙', '乙的正文', { pinned: true }), prompt('合成丙', '丙的正文'), prompt('已删除', 'x', { deletedAt: at(1) }), prompt('已归档', 'x', { archived: true })];
const DESIGN = makeAsset({ type: 'Design', title: '合成站点', content: '# DESIGN.md', source: '设计灵感采集：https://www.example.com/a', design: { kind: 'prompt' } });
const DATA = {
  workspace: { revision: 1, notes: [{ id: 'n1', at: at(1), text: '旧的一条' }, { id: 'n2', at: at(9), text: '新的一条\n第二行' }, { id: 'n3', at: at(5), text: '   ' }, { id: 'n4', at: at(10), text: '归档的一条', archivedAt: at(11) }], assets: [...PROMPTS, DESIGN],
    assetActivity: [{ assetId: PROMPTS[2].id, action: 'copy-prompt', kind: 'use', at: at(8) }] },
  collection: { notes: [{ id: 'c1', title: '合成收藏', sourceUrl: 'https://example.com/1', savedAt: at(1), content: '摘要' }, { id: 'c2', title: '归档的', sourceUrl: 'https://example.com/2', savedAt: at(3) }], archived: { c2: at(4) } },
  disk: { installed: true, state: 'fresh', availableBytes: 52e9, totalBytes: 500e9, level: 'low', pickedBytes: 13e9, cleanLink: true },
  organizer: { available: true, downloads: '/合成/下载', executor: 'claude', runs: [{ id: 'r1', at: at(3), folder: '/合成/下载', canUndo: true, moved: 3, unsure: 1, cleared: 1, left: ['c.pdf', 'd.pdf'], steps: [{ from: 'a.pdf', folder: '文档', name: '甲.pdf', state: 'moved' }, { from: 'b.pdf', folder: '', name: 'b.pdf', state: 'skipped' }] }] },
  clips: { items: [{ id: 1, kind: 'text', title: '合成文字', at: Date.UTC(2026, 11, 23), appName: '示例应用' }, { id: 2, kind: 'file', title: '/合成/报告 终稿.pdf', at: 1 }], status: { access: 'allowed', paused: false, total: 40, accessibility: true } },
  overlay: { max: 6, items: [], screenRecording: true }, native: { enabled: true, accessibility: true },
  ai: { defaultExecutor: { value: 'claude', label: 'Claude Code', options: ['claude', 'codex'] }, executors: [{ id: 'claude', name: 'Claude Code' }, { id: 'codex', name: 'Codex' }] },
};
const ctx = (data = {}, extra = {}) => ({ data: { ...DATA, ...data }, errors: {}, shell: true, app: 'ChatGPT', canPaste: true, acts: true, ...extra });
const find = (tool, id, context = ctx()) => { const item = itemsOf(tool, context).find(one => one.id === id || one.id.startsWith(id)); assert.ok(item, `${tool} 里没有 ${id}`); return item; };

// ---------- 全部工具都在，每个都有下一步 ----------

test('第一圈就是侧栏的全部工具，顺序一致；每个都有第二圈，除了提示词最多四条', () => {
  const ids = NAV.flatMap(group => group.items), tools = wheelTools();
  assert.deepEqual(tools.map(tool => tool.id), ids); assert.equal(ids.length, 10);
  for (const tool of tools) {
    assert.equal(tool.name, page(tool.id).title); assert.ok([...tool.label].length <= 5, `${tool.label} 在圆盘上放不下`);
    const items = itemsOf(tool.id, ctx());
    assert.ok(items.length > 0, `${tool.name} 没有下一步`);
    assert.ok(items.length <= (tool.id === 'prompts' ? 8 : 4), `${tool.name} 有 ${items.length} 条`);
    assert.equal(new Set(items.map(item => item.id)).size, items.length, `${tool.name} 有重复的条目`);
    for (const item of items) { assert.ok(item.label && item.hint, `${tool.name} 的 ${item.id} 没写清名字或点了会怎样`); assert.ok(item.run, `${item.id} 点了没反应`); }
  }
  assert.deepEqual(wheelTools([{ items: ['notes', 'home'] }]).map(tool => tool.label), ['随手记', '世界总览'], '侧栏以后加了新工具会自动多一格');
  assert.deepEqual(itemsOf('home', ctx()), [], '没写第二圈的只有「打开」，不报错');
});

test('提示词：最近常用的八条，铺成半圈；点了只贴进去、记一次使用；没权限时说明是复制', () => {
  const list = topPrompts(DATA.workspace, Date.parse(at(9)));
  assert.deepEqual(list.map(one => one.version.title), ['合成乙', '合成丙', '合成甲'], '置顶在前，再是用过的；删掉和归档的不列');
  const used = find('prompts', `prompt-${PROMPTS[2].id}`);
  assert.deepEqual(used.run, { type: 'paste', text: '丙的正文', use: { assetId: PROMPTS[2].id, versionId: PROMPTS[2].versions[0].id, action: 'copy-prompt' } });
  assert.equal(used.preview.meta, '用过 1 次'); assert.equal(used.hint, '点一下贴进 ChatGPT，不会替你发送');
  assert.match(find('prompts', used.id, ctx({}, { app: '备忘录' })).hint, /^点一下贴进备忘录/); assert.match(find('prompts', used.id, ctx({}, { canPaste: false })).hint, /^点一下复制/);
  assert.equal(itemsOf('prompts', ctx({ workspace: { ...DATA.workspace, assets: [] } }))[0].run.page, 'prompts', '一条提示词都没有时给个去处');
  // 最近 30 天用得多的在前，早先用得再多也让位
  const many = Array.from({ length: 12 }, (_, i) => prompt(`第 ${i} 条`, `正文 ${i}`)), use = (i, day) => ({ assetId: many[i].id, action: 'copy-prompt', kind: 'use', at: new Date(Date.UTC(2026, 11, day)).toISOString() });
  const state = { assets: many, assetActivity: [use(3, 20), use(3, 21), use(7, 22), ...Array.from({ length: 5 }, () => use(9, -40))] };
  assert.deepEqual(topPrompts(state, Date.UTC(2026, 11, 24)).slice(0, 3).map(one => one.version.title), ['第 3 条', '第 7 条', '第 9 条']);
  const eight = itemsOf('prompts', ctx({ workspace: state })); assert.equal(eight.length, 8); assert.equal(fanOf(8, 0).half * 2, 180);
});

test('要看眼前窗口的动作：浏览器里、旧外壳、没授权时各说各的，不摆点了没用的', () => {
  const ids = (tool, extra) => itemsOf(tool, ctx({}, extra)).map(item => item.id);
  assert.deepEqual(ids('notes'), ['note-slip', 'note-text']); assert.deepEqual(ids('learning'), ['keep-direct', 'keep-get']); assert.deepEqual(ids('inspiration'), ['design-collect']); assert.deepEqual(ids('selection'), ['text-translate', 'text-replace']);
  for (const tool of ['notes', 'learning', 'inspiration', 'selection']) { assert.deepEqual(ids(tool, { shell: false }), ['shell-only']); assert.deepEqual(ids(tool, { acts: false }), ['shell-old']); }
  for (const tool of ['learning', 'inspiration', 'selection']) assert.deepEqual(ids(tool, { canPaste: false }), ['need-access']);
  assert.deepEqual(ids('notes', { canPaste: false }), ['note-slip', 'need-access'], '便签条不用授权');
  assert.deepEqual(find('selection', 'need-access', ctx({}, { canPaste: false })).run, { type: 'native', action: 'requestAccessibility', leave: true });
  for (const id of ['keep-direct', 'keep-get']) assert.equal(find('learning', id).peek, true, '收之前先让人看清是哪一页');
});

test('飞书在前台、一键收录开着：个人收藏只给「收下飞书内容」，别处照旧（#265）', async () => {
  for (const extra of [{ feishu: true }, { feishu: true, canPaste: false }]) assert.deepEqual(itemsOf('learning', ctx({}, extra)).map(item => item.id), ['keep-feishu']);
  assert.deepEqual(itemsOf('learning', ctx({}, { feishu: false })).map(item => item.id), ['keep-direct', 'keep-get']);
  for (const tool of ['notes', 'inspiration', 'selection', 'overlay']) assert.deepEqual(itemsOf(tool, ctx({}, { feishu: true })), itemsOf(tool, ctx()), '别的格不变');
  const calls = [], run = createRunner({ shell: true, wheel: async (...args) => { calls.push(args); return { ok: true }; } });
  assert.deepEqual(await run(find('learning', 'keep-feishu', ctx({}, { feishu: true })).run), { gone: true }); assert.deepEqual(calls, [['feishu']]);
  const broken = createRunner({ shell: true, wheel: async () => { throw Error('一键收录没在运行，先打开它。'); } });
  assert.deepEqual(await broken({ type: 'feishu' }), { bad: '一键收录没在运行，先打开它。' });
});

test('磁盘：认得直接清的才给立即清理，写明能清多少；旧版照旧打开面板；没装就说明', () => {
  assert.deepEqual(find('diskslim', 'disk-clean').run, { type: 'disk', clean: true }); assert.equal(find('diskslim', 'disk-clean').preview.meta, '现在能清 13.0 GB');
  const disk = patch => ctx({ disk: { ...DATA.disk, ...patch } });
  assert.equal(find('diskslim', 'disk-clean', disk({ pickedBytes: null })).preview.meta, '先扫一遍再清');
  assert.deepEqual(find('diskslim', 'disk-open', disk({ cleanLink: false })).run, { type: 'disk' }); assert.equal(itemsOf('diskslim', ctx({}, { acts: false }))[0].id, 'disk-open');
  assert.equal(itemsOf('diskslim', disk({ installed: false }))[0].run, undefined);
});

test('剪贴板：默认摆最近五条，能一直翻到最早；没权限时换成去授权；文件和网址只写要紧的那段', () => {
  const many = Array.from({ length: 9 }, (_, i) => ({ id: i + 1, kind: 'text', title: `第 ${i + 1} 条`, at: 1 }));
  const all = itemsOf('clipboard', ctx({ clips: { ...DATA.clips, items: many } })), shown = (from, total) => ringOf('clipboard', all, from, total);
  assert.equal(all.length, 9); assert.deepEqual(shown(0).items.map(item => item.label), ['第 1 条', '第 2 条', '第 3 条', '第 4 条', '第 5 条']);
  assert.deepEqual(shown(4).items.map(item => item.label), ['第 5 条', '第 6 条', '第 7 条', '第 8 条', '第 9 条']);
  assert.equal(shown(99).from, 4, '翻过头停在最后一屏'); assert.equal(shown(-3).from, 0); assert.equal(shown(0).last, 4);
  assert.equal(ringText(shown(0, 40)), '', '没翻时表圈照旧写读数'); assert.equal(ringText(shown(4, 40)), '第 5–9 条，共 40 条'); assert.equal(shown(0, 3).total, 9, '条数读数旧了，以读进来的为准');
  assert.deepEqual([ringOf('clipboard', all.slice(0, 5), 3).last, ringOf('clipboard', all.slice(0, 5), 3).from], [0, 0], '不足一屏不翻');
  assert.equal(ringOf('prompts', all, 2).items.length, 9, '别的工具一次摆完'); assert.equal(ringOf('prompts', all, 2).last, 0);
  const status = patch => ctx({ clips: { ...DATA.clips, status: { ...DATA.clips.status, ...patch } } });
  assert.equal(find('clipboard', 'clip-access', status({ access: 'denied' })).run.leave, true);
  assert.match(itemsOf('clipboard', ctx({ clips: { items: [], status: { ...DATA.clips.status, paused: true } } }))[0].hint, /去「设置」那一格打开/);
  assert.equal(toolState('clipboard', status({ paused: true })), '已暂停记录'); assert.equal(badgeOf('clipboard', status({ paused: true })), '停');
  assert.equal(clipLabel({ kind: 'file', title: '/合成/报告 终稿.pdf' }), '报告 终稿.pdf'); assert.equal(clipLabel({ kind: 'file', title: '/a/甲.png /b/乙.png' }), '甲.png 等 2 个');
  assert.equal(clipLabel({ kind: 'link', title: 'https://www.example.com/x' }), 'example.com/x'); assert.equal(clipLabel({ kind: 'image', title: '' }), '图片');
});

test('撤销整理要再点一次；只列真的动过的文件；没有可撤销的就不出现', () => {
  const undo = find('organizer', 'org-undo');
  assert.equal(undo.confirm, '再点一次撤销'); assert.equal(undo.hint, '把 4 个文件放回原位'); assert.equal(undo.preview.text, 'a.pdf → 文档 / 甲.pdf');
  assert.deepEqual(itemsOf('organizer', ctx({ organizer: { available: true, runs: [] } })).map(item => item.id), ['org-downloads', 'org-finder']);
  assert.deepEqual(find('organizer', 'org-downloads').run, { type: 'tidy', folder: '/合成/下载', executor: 'claude' }); assert.deepEqual(find('organizer', 'org-finder').run, { type: 'tidy', executor: 'claude' }); assert.deepEqual(undo.run, { type: 'undo', run: 'r1', folder: '/合成/下载' });
  for (const id of ['org-downloads', 'org-finder']) { const item = find('organizer', id); assert.equal(item.confirm, undefined, '点一下就整理，不再问（#258）'); assert.match(item.preview.text, /发给 Claude.*密钥类文件不发.*可以整个撤销/, '点之前写明发给谁、发什么'); }
  const seen = peek => renderToStaticMarkup(React.createElement(Card, { item: find('organizer', 'org-finder'), peek })); // 点之前先写明是哪个文件夹：文件名一发出去就收不回来
  assert.match(seen(null), /正在认访达的文件夹/); assert.match(seen({ folder: '/合成/资料' }), /\/合成\/资料.*发给 Claude/s); assert.match(seen({ reason: '先在访达里打开要整理的文件夹' }), /先在访达里打开/);
  const result = find('organizer', 'org-result'); assert.deepEqual(result.run, { type: 'page', page: 'organizer', detail: { run: 'r1' } }); assert.equal(result.preview.text, '文档 1 个\n标灰等清理 1 个\n没动 2 个');
  for (const stage of ['read', 'ask', 'move', 'back']) { const busy = ctx({}, { sort: { stage, name: '「下载」', progress: '已归类 5 / 9' } }), items = itemsOf('organizer', busy); assert.deepEqual(items.map(one => one.id), stage === 'read' || stage === 'ask' ? ['sort-wait', 'sort-stop'] : ['sort-wait']); assert.equal(items[0].hint, '「下载」已归类 5 / 9'); assert.equal(items[0].run, undefined); assert.equal(toolState('organizer', busy), items[0].label); }
  assert.equal(itemsOf('organizer', ctx({ organizer: { available: false, runs: [] } }))[0].run, undefined);
  const older = ctx({ organizer: { available: true, runs: [{ ...DATA.organizer.runs[0], id: 'r2', at: at(8), canUndo: false }, DATA.organizer.runs[0]] } });
  assert.deepEqual(itemsOf('organizer', older).map(item => item.id), ['org-downloads', 'org-finder'], '最近一次撤完了，不指向更早那次'); assert.equal(toolState('organizer', older), '');
});

test('悬浮窗和三个开关：按现在的状态给反方向的动作；到上限就说明，不让白点', () => {
  assert.ok(!itemsOf('overlay', ctx()).some(item => item.id === 'overlay-closeAll'));
  const full = ctx({ overlay: { max: 2, items: [{}, {}], screenRecording: true } });
  for (const id of ['overlay-pin', 'overlay-pickRegion']) { assert.equal(find('overlay', id, full).run, undefined); assert.match(find('overlay', id, full).hint, /最多同时开 2 个/); }
  assert.deepEqual(find('overlay', 'overlay-pin').run, { type: 'pin' }); assert.equal(find('overlay', 'overlay-pickWindow', ctx({}, { acts: false })).run.action, 'pickWindow', '旧外壳还是从系统列表里选');
  assert.equal(find('overlay', 'overlay-closeAll', full).run.action, 'closeAll'); assert.equal(badgeOf('overlay', full), '2');
  const flips = (data, extra) => itemsOf('settings', ctx(data, extra));
  assert.deepEqual(flips().map(item => item.label), ['AI · Claude Code', '划词 · 开着', '剪贴板 · 在记']); assert.deepEqual(flips({}, { shell: false }).map(item => item.id), ['set-ai']);
  assert.deepEqual(find('settings', 'set-ai').run, { type: 'executor', value: 'codex', done: '已换成 Codex' });
  assert.equal(find('settings', 'set-selection').run.action, 'disable'); assert.equal(find('settings', 'set-selection', ctx({ native: { enabled: false, accessibility: true } })).run.action, 'enable');
  assert.equal(find('settings', 'set-clips').run.action, 'pause'); assert.equal(find('settings', 'set-clips', ctx({ clips: { items: [], status: { paused: true } } })).run.action, 'resume');
  assert.equal(badgeOf('diskslim', ctx()), '!'); assert.equal(badgeOf('diskslim', ctx({ disk: { ...DATA.disk, level: 'ok' } })), ''); assert.equal(toolState('diskslim', ctx()), '可用 52.0 GB');
  const reading = state => toolState('diskslim', ctx({ disk: { ...DATA.disk, state } }));
  assert.deepEqual(['stale', 'missing', 'unreadable'].map(reading), ['读数过期了', '还没有读数', '还没有读数'], '过期的读数不当成现在的'); assert.equal(toolState('diskslim', ctx({ disk: { installed: false, state: 'missing', availableBytes: null } })), '');
});

test('还没读到就说正在读取，没读成给重试；不在桌面应用里就说明，不假装能用', () => {
  const empty = { data: {}, errors: {}, shell: true, app: '', canPaste: true, acts: true };
  for (const [tool, source] of [['prompts', 'workspace'], ['diskslim', 'disk'], ['clipboard', 'clips'], ['settings', 'ai']]) {
    assert.ok(itemsOf(tool, empty).some(item => item.id === `wait-${source}`), tool);
    const failed = itemsOf(tool, { ...empty, errors: { [source]: '服务没有回应' } }).find(item => item.id === `retry-${source}`);
    assert.deepEqual(failed.run, { type: 'reload', source }); assert.equal(failed.hint, '服务没有回应');
    assert.equal(toolState(tool, empty), '');
  }
  for (const tool of ['clipboard', 'overlay', 'selection']) assert.equal(itemsOf(tool, ctx({}, { shell: false }))[0].label, '要用桌面应用');
});

// ---------- 形状和落点 ----------

test('落点：圆心、十个工具、第二圈和外面都分得清', () => {
  const zone = (r, a, fan) => { const p = point(r, a); return zoneAt(p.x, p.y, { count: 10, fan }); };
  assert.deepEqual(zone(20, 90), { zone: 'center' });
  for (let i = 0; i < 10; i++) for (const off of [-17, 0, 17]) assert.deepEqual(zone(SIZE.icon, i * 36 + off), { zone: 'tool', index: i }, `${i} ${off}`);
  assert.deepEqual(zone(SIZE.fan, 0), { zone: 'outside' }, '没展开时表盘外面就是外面');
  for (const axis of [0, 36, 72, 108, 144, 180, 216, 252, 288, 324]) for (const count of [1, 2, 4, 6, 8]) {
    const fan = fanOf(count, axis);
    fan.angles.forEach((a, i) => { const p = itemAt(a); assert.deepEqual(zoneAt(p.x, p.y, { count: 10, fan }), { zone: 'item', index: i }, `${axis} ${count} ${i}`); });
    assert.deepEqual(zone(SIZE.fan, axis + 180, fan), { zone: 'outside' }); assert.deepEqual(zone(SIZE.fanOuter + 3, axis, fan), { zone: 'outside' });
  }
  assert.equal(fanOf(0, 0), null);
});

test('第二圈照着读的方向排：上下两边从左到右，左右两边从上到下', () => {
  const place = axis => fanOf(6, axis).angles.map(a => point(SIZE.fan, a));
  for (const axis of [0, 36, 144, 180, 216, 324]) { const spots = place(axis); assert.ok(spots[0].x < spots[5].x, `${axis} 第一条在左边`); }
  for (const axis of [72, 108, 252, 288]) { const spots = place(axis); assert.ok(spots[0].y < spots[5].y, `${axis} 第一条在上边`); }
});

test('第二圈的字不碰到隔壁，也不出内外沿', () => {
  // 名字最宽六个字（72px）；一行时图标加字高 42，两行时高 57
  for (let tool = 0; tool < 10; tool++) for (let count = 1; count <= 8; count++) {
    const spots = fanOf(count, tool * 36).angles.map(itemAt);
    for (let i = 1; i < spots.length; i++) assert.ok(Math.abs(spots[i].x - spots[i - 1].x) >= 72 || Math.abs(spots[i].y - spots[i - 1].y) >= 57, `${tool}/${count}/${i}`);
    for (const p of spots) for (const [h, spare] of [[42, 0], [57, 4]]) { // 两行都写满时，行高里的空白可以探出内沿一点
      const x = Math.abs(p.x), y = Math.abs(p.y), far = Math.hypot(x + 36, y + h / 2), near = Math.hypot(Math.max(0, x - 36), Math.max(0, y - h / 2));
      assert.ok(far <= SIZE.fanOuter && near >= SIZE.fanIn - spare, `第 ${tool} 个工具 ${count} 条，高 ${h}：内 ${near.toFixed(1)} 外 ${far.toFixed(1)}`);
    }
  }
});

test('能翻的那一圈：名字不碰外沿的滚动条，也不碰隔壁', () => {
  const spots = fanOf(SPAN, wheelTools().findIndex(tool => tool.id === 'clipboard') * 36).angles.map(ringAt); // 名字收到五个字（62px）
  for (let i = 1; i < spots.length; i++) assert.ok(Math.abs(spots[i].x - spots[i - 1].x) >= 62 || Math.abs(spots[i].y - spots[i - 1].y) >= 57, String(i));
  for (const p of spots) { const x = Math.abs(p.x), y = Math.abs(p.y), far = Math.hypot(x + 31, y + 28.5), near = Math.hypot(Math.max(0, x - 31), Math.max(0, y - 28.5)); assert.ok(far <= SIZE.fanOuter - 4 && near >= SIZE.fanIn - 4, `内 ${near.toFixed(1)} 外 ${far.toFixed(1)}`); }
});

test('按住不放的回车不算：一次按键过不了「再点一次」（#256）', () => {
  const at = { tool: 6, item: 0 }, more = { tools: 10, items: 3 };
  assert.deepEqual(wheelKey({ key: 'Enter' }, at, more), { type: 'run' }); assert.deepEqual(wheelKey({ key: 'Enter', repeat: true }, at, more), { type: 'held' }, '要拦下来，不能落到有焦点的按钮上');
  assert.deepEqual(wheelKey({ key: 'ArrowRight', repeat: true }, at, more), { type: 'item', index: 1, by: 'key' }, '方向键按住照样走');
});

test('靠边靠角：圆盘和第二圈都不出屏；详情卡换边', () => {
  const area = { left: 0, top: 30, right: 1920, bottom: 1015 }, reach = SIZE.fanOuter;
  for (const x of [0, 5, 960, 1919]) for (const y of [0, 31, 540, 1079]) {
    const spot = placeWheel({ x, y }, area);
    assert.ok(spot.x - reach >= area.left && spot.x + reach <= area.right && spot.y - reach >= area.top && spot.y + reach <= area.bottom, `${x},${y}`);
    const card = placeCard(spot, area);
    assert.ok(spot.x + card.x >= area.left && spot.x + card.x + SIZE.card <= area.right, `${x},${y} 卡片出屏`);
    assert.ok(card.x >= reach || card.x + SIZE.card <= -reach, `${x},${y} 卡片压住圆盘`);
  }
  assert.deepEqual(placeWheel({ x: 700, y: 480 }, area), { x: 700, y: 480 }, '不靠边就在鼠标正中');
  assert.equal(placeCard({ x: 1700, y: 500 }, area).side, 'left');
  assert.deepEqual(placeWheel({ x: 10, y: 10 }, { left: 0, top: 0, right: 400, bottom: 300 }), { x: 200, y: 150 }, '屏幕太小就居中');
});

// 只有头的 PNG：尺寸从头里读，不解码
const png = (w, h) => { const head = Buffer.alloc(33); head.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]); head.writeUInt32BE(13, 8); head.write('IHDR', 12); head.writeUInt32BE(w, 16); head.writeUInt32BE(h, 20); return `data:image/png;base64,${head.toString('base64')}`; };

test('图片的详情卡（#247）：横图摆宽，竖图和小图照旧；换不换边不变，不出屏也不压圆盘', () => {
  assert.deepEqual(shotOf(png(240, 60)), { w: 384, h: 96, small: false, card: 420 });
  assert.equal(shotOf(png(240, 200)).card, 420); assert.equal(shotOf(png(240, 240)).card, 356, '方图按高 320 摆'); assert.equal(shotOf(png(110, 240)).card, SIZE.card, '竖图摆宽了也不会更大');
  assert.deepEqual(shotOf(png(64, 40)), { w: 64, h: 40, small: true, card: SIZE.card }); assert.deepEqual([shotOf(png(110, 240)).w, shotOf(png(110, 240)).h], [147, 320]); assert.equal(shotOf(png(240, 1)).h, 2);
  // 清楚的那张一格像素对一格：差一两像素以它为准；高分屏按倍率折算；原图没这么大的留在占好的位置里
  const size = shotOf(png(240, 66)); assert.deepEqual([size.w, size.h], [384, 106]); assert.deepEqual(sharpSize(size, png(384, 107), 1), { w: 384, h: 107 }); assert.deepEqual(sharpSize(size, png(768, 212), 2), { w: 384, h: 106 });
  assert.deepEqual(sharpSize(size, png(300, 83), 1), { w: 384, h: 106 }); assert.deepEqual(sharpSize(size, '不是图', 1), { w: 384, h: 106 });
  for (const bad of [undefined, '', 'data:image/png;base64,AA==', 'https://example.com/a.png', png(0, 40)]) assert.equal(shotOf(bad), null);
  const area = { left: 0, top: 30, right: 1920, bottom: 1015 };
  for (const right of [900, 1280, 1440, 1920]) for (let x = 0; x <= right; x += 20) {
    const zone = { ...area, right }, spot = placeWheel({ x, y: 500 }, zone), usual = placeCard(spot, zone), wide = placeCard(spot, zone, 420), from = spot.x + wide.x;
    assert.equal(wide.side, usual.side, `${right}/${x} 换边了`); assert.ok(wide.width >= SIZE.card && wide.width <= 420); assert.equal(usual.width, SIZE.card);
    if (right < 900 + 1) continue; // 太窄的屏平常也压着圆盘
    assert.ok(from >= 0 && from + wide.width <= right, `${right}/${x} 出屏`);
    if (usual.x >= SIZE.fanOuter || usual.x + SIZE.card <= -SIZE.fanOuter) assert.ok(wide.x >= SIZE.fanOuter || wide.x + wide.width <= -SIZE.fanOuter, `${right}/${x} 压住圆盘`);
  }
  assert.equal(placeCard({ x: 700, y: 500 }, area, 420).width, 420); assert.equal(placeCard({ x: 700, y: 500 }, { ...area, right: 1360 }, 420).width, 350, '旁边不够就窄一点');
});

test('从图标斜着划向第二圈的边上，路过旁边的工具不切换；沿着圈走就照常切换', () => {
  const fan = fanOf(6, 72), from = point(SIZE.icon, 72), aim = point(SIZE.fan, fan.angles[0]);
  const on = t => ({ x: from.x + (aim.x - from.x) * t, y: from.y + (aim.y - from.y) * t });
  let crossed = 0;
  for (let t = 0.1; t < 1; t += 0.05) {
    const p = on(t), hit = zoneAt(p.x, p.y, { count: 10, fan });
    if (hit.zone === 'tool' && hit.index !== 2) { crossed++; assert.ok(aimsAtFan(on(t - 0.1), p, fan), `${t.toFixed(2)} 该先不切换`); }
  }
  assert.ok(crossed > 0, '这条路确实会路过别的工具');
  assert.equal(aimsAtFan(point(SIZE.icon, 72), point(SIZE.icon, 92), fan), false, '沿着圈走');
  assert.equal(aimsAtFan(point(SIZE.icon, 72), point(60, 60), fan), false, '往圆心走');
  assert.equal(aimsAtFan(from, from, fan), false, '没动'); assert.equal(aimsAtFan(from, aim, null), false);
});

test('外形：表盘是镂空的一圈加四块凸耳；按键和第二圈的角收得拢；表圈上的字越长，让开的刻度越多', () => {
  const numbers = d => [...d.matchAll(/-?\d+(?:\.\d+)?/g)].map(Number), dial = dialPath();
  assert.equal(dial.match(/M/g).length, 2, '外圈一圈、圆心一圈'); assert.equal(dial.match(/L/g).length, 8, '四块凸耳，每块两条斜边'); assert.match(dial, new RegExp(`A${SIZE.lug} ${SIZE.lug} `)); assert.ok(numbers(dial).every(Number.isFinite));
  for (const [from, to] of [[-16.6, 16.6], [0, 28], [-75, 75]]) { const d = blockPath(SIZE.fanIn, SIZE.fanOuter, from, to, 11); assert.equal(d.match(/A11 11 /g).length, 4); assert.ok(numbers(d).every(Number.isFinite)); assert.ok(d.endsWith('Z')); }
  assert.equal(textSpan('开着'), 18); assert.ok(textSpan('AI 用 Claude Code') > textSpan('5 条提示词')); assert.ok(textSpan('AI 用 Claude Code') < 27);
});

// ---------- 走法 ----------

test('状态：换工具收起条目；换条目收回再点一次；滚轮和键盘选中的不被圆心抹掉', () => {
  let s = reduce(CLOSED, { type: 'open' });
  s = reduce(s, { type: 'tool', index: 2 }); s = reduce(s, { type: 'item', index: 3 }); s = reduce(s, { type: 'arm', id: 'x' });
  assert.equal(s.armed, 'x'); assert.equal(reduce(s, { type: 'item', index: 4 }).armed, ''); assert.equal(reduce(s, { type: 'item', index: 3 }).armed, 'x', '鼠标在同一条上动一下不算换');
  assert.equal(reduce(s, { type: 'tool', index: 4 }).item, -1);
  assert.equal(reduce(reduce(s, { type: 'tool', index: 4 }), { type: 'center' }).tool, -1);
  assert.equal(reduce(reduce(s, { type: 'tool', index: 4, by: 'scroll' }), { type: 'center' }).tool, 4, '滚轮选中的，鼠标还在圆心也留着');
  assert.equal(reduce(s, { type: 'close' }).open, false);
  const deep = reduce(s, { type: 'turn', from: 7 }); assert.deepEqual([deep.from, deep.item, deep.armed], [7, 3, ''], '翻页时指着的格子不动，收回「再点一次」');
  assert.equal(reduce(deep, { type: 'item', index: 1 }).from, 7); assert.equal(reduce(deep, { type: 'tool', index: 2 }).from, 7, '回到同一个图标不算换');
  assert.equal(reduce(deep, { type: 'tool', index: 4 }).from, 0, '换工具从头摆起'); assert.equal(reduce(deep, { type: 'open' }).from, 0); assert.equal(reduce(deep, { type: 'center' }).from, 0);
});

test('键盘：左右和 Tab 转，下进第二圈，上退回，回车执行，Esc 收起；输入法组字时不抢', () => {
  const key = (name, state = {}, extra = {}) => wheelKey({ key: name, ...extra }, { ...CLOSED, open: true, ...state }, { tools: 10, items: 4 });
  const turn = (name, item, from) => wheelKey({ key: name }, { ...CLOSED, open: true, tool: 5, item }, { tools: 10, items: SPAN, ring: { items: Array(SPAN).fill({}), from, last: 8 } });
  assert.deepEqual(turn('ArrowRight', 4, 3), { type: 'turn', from: 4, by: 'key' }, '走到头接着往前翻'); assert.deepEqual(turn('ArrowLeft', 0, 3), { type: 'turn', from: 2, by: 'key' });
  assert.deepEqual([turn('ArrowRight', 4, 8).from, turn('ArrowLeft', 0, 0).from], [8, 0], '到底停住，不绕回去'); assert.equal(turn('ArrowRight', 2, 3).index, 3);
  assert.deepEqual(key('ArrowRight'), { type: 'tool', index: 0, by: 'key' }); assert.deepEqual(key('ArrowLeft'), { type: 'tool', index: 9, by: 'key' });
  assert.deepEqual(key('Tab', { tool: 9 }), { type: 'tool', index: 0, by: 'key' }); assert.deepEqual(key('Tab', { tool: 0 }, { shiftKey: true }), { type: 'tool', index: 9, by: 'key' });
  assert.deepEqual(key('ArrowDown', { tool: 3 }), { type: 'item', index: 0, by: 'key' }); assert.deepEqual(key('ArrowRight', { tool: 3, item: 3 }), { type: 'item', index: 0, by: 'key' });
  assert.deepEqual(key('ArrowUp', { tool: 3, item: 2 }), { type: 'tool', index: 3, by: 'key' }); assert.equal(key('ArrowUp', { tool: 3 }), null);
  assert.deepEqual(key('Enter', { tool: 3 }), { type: 'run' });
  assert.equal(key(' ', { tool: 3 }), null, '空格不执行：轮盘刚弹出来时手上可能还在打字');
  assert.deepEqual(key('Escape'), { type: 'leave' });
  assert.equal(key('Enter', { tool: 1 }, { isComposing: true }), null); assert.equal(key('Escape', {}, { keyCode: 229 }), null); assert.equal(key('Enter', { tool: 1 }, { metaKey: true }), null);
});

// ---------- 点下去做的事 ----------

function shellRunner({ replies = {}, request = async () => ({}), collectDesign, sorting, transfer = async () => ({ message: '已存到随手记' }) } = {}) {
  const log = [], on = name => async (action, detail) => { log.push([name, action, detail]); const reply = replies[action] ?? { ok: true }; if (reply instanceof Error) throw reply; return reply; };
  const run = createRunner({ shell: true, wheel: on('wheel'), clipboard: on('clipboard'), overlay: on('overlay'), native: on('native'), transfer: async (...x) => { log.push(['transfer', ...x]); return transfer(...x); }, collectDesign, sorting,
    request: async (path, data) => { log.push(['request', path, data]); return request(path, data); } });
  return { run, log };
}

test('贴回：成了才记使用；没权限只复制时轮盘留着说明；没放进剪贴板如实说', async () => {
  const use = { assetId: 'a', versionId: 'v', action: 'copy-prompt' }, request = async path => (path === '/workspace' ? { revision: 7 } : {});
  const good = shellRunner({ replies: { paste: { ok: true, pasted: true } }, request });
  assert.deepEqual(await good.run({ type: 'paste', text: '正文', use }), { gone: true }); await new Promise(setImmediate);
  assert.deepEqual(good.log[0], ['wheel', 'paste', { text: '正文' }]); const sent = good.log.at(-1);
  assert.equal(sent[1], '/asset-activity'); assert.equal(sent[2].kind, 'use'); assert.equal(sent[2].expectedRevision, 7); assert.match(sent[2].id, /^[0-9a-f-]{36}$/);
  const only = await shellRunner({ replies: { paste: { ok: true, pasted: false } }, request }).run({ type: 'paste', text: '正文', use });
  assert.match(only.ok, /已复制.*⌘V/); assert.ok(only.close > 1000);
  const failed = shellRunner({ replies: { paste: { ok: false } }, request });
  assert.match((await failed.run({ type: 'paste', text: '正文', use })).bad, /没放进剪贴板/); assert.ok(!failed.log.some(one => one[0] === 'request'), '没贴成就不记使用');
  const broken = shellRunner({ replies: { paste: { ok: true, pasted: true } }, request: async () => { throw Error('连接中断'); } });
  assert.deepEqual(await broken.run({ type: 'paste', text: '正文', use }), { gone: true }, '记不上不影响已经贴回去的');
});

test('使用记录：别处刚改过工作区，重读修订号再记一次；还不行就算了', async () => {
  let revision = 1; const tried = [];
  const { run } = shellRunner({ replies: { paste: { ok: true, pasted: true } }, request: async (path, data) => {
    if (path === '/workspace') return { revision: revision++ };
    tried.push([data.id, data.expectedRevision]); if (tried.length === 1) throw Object.assign(Error('冲突'), { revisionConflict: true }); return {};
  } });
  await run({ type: 'paste', text: 'x', use: { assetId: 'a', versionId: 'v', action: 'copy-prompt' } }); await new Promise(setImmediate); // 贴完不等它，记在后面
  assert.deepEqual(tried.map(one => one[1]), [1, 2]); assert.equal(tried[0][0], tried[1][0], '同一条记录，不会记两次');
});

const PAGE = { url: 'https://www.example.com/a?b=1', title: '合成网页' }, NOTE = { url: 'https://www.xiaohongshu.com/explore/1', title: '合成笔记' };

test('采集当前网页：先认出网址，再收起轮盘去采，采完存好才报；不是网页就直说', async () => {
  const seen = [], good = shellRunner({ replies: { page: PAGE }, collectDesign: async url => { seen.push(url); return '合成站点'; } });
  const { aside, work } = await good.run({ type: 'collect' });
  assert.match(aside, /example\.com，大约 20 秒/); assert.deepEqual(seen, [], '轮盘收起之前不开始'); assert.match(await work(), /合成站点/); assert.deepEqual(seen, [PAGE.url]);
  assert.equal((await shellRunner({ replies: { page: Error('前面这个窗口不是网页。') } }).run({ type: 'collect' })).bad, '前面这个窗口不是网页。');
  await assert.rejects((await shellRunner({ replies: { page: PAGE }, collectDesign: async () => { throw Error('这一页要登录'); } }).run({ type: 'collect' })).work(), /要登录/);
});

test('收藏：小红书、抖音按插件的按钮，按钮上写什么就报什么；别的网页存标题和链接，Get 收不了就说明', async () => {
  assert.ok(hasPlugin(NOTE.url) && hasPlugin('https://www.douyin.com/video/1')); for (const url of [PAGE.url, 'https://www.xiaohongshu.com.evil.test/', 'http://www.douyin.com/', '', undefined]) assert.equal(hasPlugin(url), false, String(url));
  const said = async (text, mode = 'direct') => { const one = shellRunner({ replies: { page: NOTE, press: { text } } }), { work } = await one.run({ type: 'keep', mode }); assert.ok(!one.log.some(x => x[1] === 'press'), '先收起再按'); try { return await work(); } finally { assert.deepEqual(one.log.at(-1), ['wheel', 'press', { mode }]); } };
  assert.equal(await said('已收藏'), '已收藏'); assert.equal(await said('已交给 Get 笔记', 'get'), '已交给 Get 笔记'); assert.match(await said('正在读取原笔记'), /还在收藏/);
  await assert.rejects(said('请先登录小红书'), /请先登录小红书/); await assert.rejects(said(''), /右下角/);
  const plain = shellRunner({ replies: { page: PAGE }, transfer: async () => ({ message: '已存到个人收藏' }) });
  assert.deepEqual(await plain.run({ type: 'keep', mode: 'direct' }), { ok: '已存到个人收藏', close: 900, refresh: ['collection'] }); assert.deepEqual(plain.log.at(-1), ['transfer', 'collection', PAGE.url, PAGE.title]);
  assert.equal((await plain.run({ type: 'keep', mode: 'get' })).bad, GET_ONLY);
});

test('选中的字：轮盘收起后才读得到；翻译、便签条、钉窗口交给外壳', async () => {
  const text = shellRunner({ replies: { text: { text: '第一行\n第二行' } } }), { aside, work } = await text.run({ type: 'text' });
  assert.equal(aside, ''); assert.deepEqual(text.log, []); assert.equal(await work(), '已存进随手记：第一行'); assert.deepEqual(text.log, [['wheel', 'text', undefined], ['transfer', 'note', '第一行\n第二行']]);
  for (const [run, sent] of [[{ type: 'slip' }, ['wheel', 'slip', undefined]], [{ type: 'translate', replace: true }, ['wheel', 'translate', { replace: true }]], [{ type: 'pin' }, ['wheel', 'pin', undefined]], [{ type: 'disk', clean: true }, ['wheel', 'diskslim', { clean: true }]], [{ type: 'disk' }, ['wheel', 'diskslim', {}]]]) {
    const one = shellRunner(); assert.deepEqual(await one.run(run), { gone: true }); assert.deepEqual(one.log, [sent]);
  }
});

test('文件整理：先收起轮盘再开始，中间不问；访达那格先认出是哪个文件夹；停下照实说（#258）', async () => {
  const did = [], sorting = { tidy: async input => { did.push(['tidy', input]); return { text: '整理好了', run: 'r' }; }, undo: async input => { did.push(['undo', input]); return { text: '已撤销' }; }, stop: () => sorting.can };
  const one = shellRunner({ sorting, replies: { finder: { folder: '/合成/资料' } } }), first = await one.run({ type: 'tidy', folder: '/合成/Downloads', executor: 'claude' });
  assert.equal(first.aside, '开始整理「下载」，好了叫你'); assert.deepEqual([did, one.log], [[], []], '轮盘收起之前不开始'); assert.deepEqual(await first.work(), { text: '整理好了', run: 'r' }); assert.deepEqual(did.pop(), ['tidy', { folder: '/合成/Downloads', executor: 'claude' }]);
  assert.equal(first.stay, true, '走开了提示也留着'); const finder = await one.run({ type: 'tidy', executor: 'codex' }); assert.equal(finder.aside, '开始整理「资料」，好了叫你'); await finder.work(); assert.deepEqual(did.pop(), ['tidy', { folder: '/合成/资料', executor: 'codex' }]);
  assert.match((await shellRunner({ sorting, replies: { finder: Error('访达没有打开的窗口') } }).run({ type: 'tidy' })).bad, /访达没有打开/);
  const back = await one.run({ type: 'undo', run: 'r', folder: '/合成/Downloads' }); assert.equal(back.aside, '正在把「下载」放回原样，好了叫你'); await back.work(); assert.deepEqual(did.pop(), ['undo', { run: 'r', folder: '/合成/Downloads' }]);
  sorting.can = true; assert.deepEqual(await one.run({ type: 'stop' }), { ok: '停下了，文件没动过' }); sorting.can = false; assert.match((await one.run({ type: 'stop' })).bad, /停不下来。做完可以撤销/);
});

test('要离开轮盘的动作先收起再做；开关类留在盘上并重读状态', async () => {
  const pick = shellRunner(); assert.deepEqual(await pick.run({ type: 'overlay', action: 'pickRegion', leave: true }), { gone: true });
  assert.deepEqual(pick.log.map(one => one.slice(0, 2)), [['wheel', 'close'], ['overlay', 'pickRegion']]);
  const toggle = shellRunner(); assert.deepEqual(await toggle.run({ type: 'native', action: 'disable', done: '划词翻译已关' }), { ok: '划词翻译已关', refresh: ['native'] }); assert.equal(toggle.log.length, 1);
  const swap = shellRunner(); await swap.run({ type: 'executor', value: 'codex', done: '已换成 Codex' }); assert.deepEqual(swap.log, [['request', '/ai-settings', { executor: 'codex' }]]);
});

test('真实接口：贴提示词记上一次使用，存选中的字、收藏网页各多一条，换执行方存得住', async t => {
  const directory = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'wheel-synthetic-')));
  const state = seed(), mine = prompt('合成提示词', '正文'); state.assets = [mine]; state.notes = [];
  const repository = await openRepository(directory); await repository.write(state, { initialize: true }); await repository.close();
  const app = await startServer({ directory, port: 0, staticRoot: join(root, 'dist'), discovery: { defaultRoots: () => [] } });
  t.after(async () => { await app.close(); await fs.rm(directory, { recursive: true, force: true }); });
  const { token } = await (await fetch(app.url + '/api/session', { headers: { 'x-workbench-client': '1' } })).json();
  const request = async (path, data, method = data === undefined ? 'GET' : 'POST') => {
    const r = await fetch(app.url + '/api' + path, { method, headers: { 'x-workbench-token': token, 'content-type': 'application/json' }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
    const body = await r.json(); if (!r.ok) throw Object.assign(Error(body.error), body); return body;
  };
  const run = createRunner({ shell: true, wheel: async action => ({ page: { url: 'https://example.com/合成', title: '合成网页' }, text: { text: '从轮盘记的' } }[action] || { ok: true, pasted: true }), request, transfer: createTransfer({ request, writeState: s => request('/workspace', { state: s }, 'PUT') }) });
  const load = async () => ({ data: { workspace: await request('/workspace'), collection: await request('/collection/notes'), ai: await request('/ai-access'), organizer: await request('/organizer'), disk: await request('/disk-slim') }, errors: {}, shell: true, app: 'x', canPaste: true, acts: true });
  const before = await load(), pick = itemsOf('prompts', before)[0];
  assert.equal(pick.preview.meta, '还没用过'); assert.deepEqual(await run(pick.run), { gone: true });
  for (let i = 0; i < 100 && !(await request('/workspace')).assetActivity?.length; i++) await new Promise(done => setTimeout(done, 20)); // 贴完不等它，记在后面
  assert.match(await (await run({ type: 'text' })).work(), /从轮盘记的/); assert.match((await run({ type: 'keep', mode: 'direct' })).ok, /已存到个人收藏/);
  const swap = itemsOf('settings', before)[0]; assert.match((await run(swap.run)).ok, /已换成/);
  const after = await load();
  assert.equal(itemsOf('prompts', after)[0].preview.meta, '用过 1 次'); assert.equal(after.data.workspace.assetActivity.at(-1).action, 'copy-prompt');
  assert.ok(after.data.workspace.notes.some(note => note.text === '从轮盘记的')); const kept = after.data.collection.notes[0]; assert.equal(kept.sourceUrl, new URL('https://example.com/合成').href); assert.equal(kept.title, '合成网页');
  assert.equal(after.data.ai.defaultExecutor.value, swap.run.value); assert.notEqual(itemsOf('settings', after)[0].run.value, swap.run.value, '换完给的是换回去');
  for (const tool of ['organizer', 'diskslim']) assert.ok(itemsOf(tool, after).length > 0, `${tool} 认得真实接口的返回`);
});

// ---------- 渲染 ----------

const FRAME = { seq: 1, x: 700, y: 480, area: { left: 0, top: 30, right: 1920, bottom: 1015 } };
const render = (patch = {}, context = ctx()) => {
  const tools = wheelTools(), view = { ...CLOSED, open: true, ...patch }, tool = tools[view.tool], ring = ringOf(tool?.id, tool ? itemsOf(tool.id, context) : [], view.from, context.data.clips?.status?.total), { items } = ring;
  return renderToStaticMarkup(React.createElement(WheelView, { frame: FRAME, view, tools, ctx: context, ring, fan: tool ? fanOf(items.length, view.tool * 36) : null,
    card: items[view.item] ? React.createElement(Card, { item: items[view.item], armed: view.armed === items[view.item].id }) : null }));
};

test('渲染：十个入口都有全名；读数刻在表圈上，点了会怎样写在详情卡上；选中的报给读屏', () => {
  const idle = render();
  for (const tool of wheelTools()) assert.match(idle, new RegExp(`aria-label="${tool.name}[^"]*"`), tool.name);
  assert.match(idle, /role="menu" aria-label="工具轮盘"/); assert.match(idle, />DIGITAL WORLD</); assert.doesNotMatch(idle, /tw-items|tw-card/);
  assert.match(idle, /磁盘清理，磁盘空间紧张，可用 [\d.]+ GB/); assert.match(idle, /aria-label="随手记，4 条便签"/, '表圈上的读数读屏也读得到');
  const notes = render({ tool: 0 }); assert.match(notes, /aria-activedescendant="tw-tool-notes"/); assert.match(notes, /<textPath[^>]*>4 条便签</); assert.match(notes, /aria-label="随手记：下一步"/); assert.match(render({ tool: 6 }, ctx({ organizer: null })), /<textPath[^>]*>AI 文件整理器</, '没有读数时写全名');
  const item = render({ tool: 2, item: 1 }); assert.match(item, /aria-activedescendant="tw-item-1"/); assert.match(item, /tw-card-foot.*点一下贴进 ChatGPT/);
  const armed = render({ tool: 6, item: 3, armed: 'org-undo' }); assert.equal(armed.match(/再点一次撤销/g).length, 2, '详情卡和格子上都说'); assert.match(armed, /tw-thumb is-on is-armed/);
  assert.match(render({ tool: 0, notice: { tone: 'ok', text: '已存到随手记' } }), /role="status"[^>]*>.*已存到随手记/);
  assert.match(render({ tool: 5 }, ctx({ clips: { ...DATA.clips, items: [{ id: 3, kind: 'text', title: '<img src=x onerror=alert(1)>', at: 1 }] } })), /&lt;img src=x/, '复制来的内容只当文字');
});

test('渲染：图片先摆小图占好位置，清楚的来了换上；旧版外壳照原来的样子（#247）', () => {
  const clips = (thumb, previews) => ctx({ clips: { ...DATA.clips, status: { ...DATA.clips.status, previews }, items: [{ id: 9, kind: 'image', title: '', thumb, at: 1 }] } });
  const fresh = render({ tool: 5, item: 0 }, clips(png(240, 60), true)); assert.match(fresh, /tw-card-image is-shot" style="width:384px;aspect-ratio:384 \/ 96"/); assert.match(fresh, /tw-card is-right[^>]*width:420px/);
  const old = render({ tool: 5, item: 0 }, clips(png(240, 60), undefined)); assert.match(old, /class="tw-card-image" src=/); assert.match(old, /tw-card is-right[^>]*width:300px/);
  assert.match(render({ tool: 5, item: 0 }, clips(png(64, 40), true)), /tw-card-image is-small" src=/);
  assert.match(render({ tool: 5, item: 0, notice: { tone: 'ok', text: '好了' } }, clips(png(240, 60), true)), /tw-card is-right[^>]*width:300px/, '说结果的卡片不加宽');
  const item = itemsOf('clipboard', clips(png(240, 60), true))[0], sharp = renderToStaticMarkup(React.createElement(Card, { item, sharp: 'data:image/png;base64,SHARP' }));
  assert.match(sharp, /is-shot is-sharp"[^>]*src="data:image\/png;base64,SHARP"/); assert.equal(item.preview.shot, 9); assert.equal(itemsOf('clipboard', ctx())[0].preview.shot, null);
});

test('外圈翻历史：滚得快翻得多，拖着走跟手，滚动条从头走到尾', () => {
  assert.deepEqual([24, 40, 60, 130, 900].map(stepsOf), [1, 1, 2, 3, SPAN]); assert.deepEqual([-24, -900].map(stepsOf), [-1, -SPAN]);
  for (const axis of [180, 0, 90, 270]) {
    const fan = fanOf(SPAN, axis), from = 6, start = { angle: fan.angles[3], from };
    assert.equal(dragTo(start, fan.angles[1], fan), 8, `${axis} 度：拖向靠前的位置，后面更早的跟上来`); assert.equal(dragTo(start, fan.angles[4], fan), 5); assert.equal(dragTo(start, fan.angles[3] + 5, fan), 6, '没拖够半格不动');
    const at = (from, total) => barOf({ items: Array(SPAN), from, total }, fan), edge = ({ angle, size, half }, side) => Math.abs(angle - fan.axis + side * fan.turn * (size / 2 - half)); // 滑块那一头离轨道端点几度
    for (const total of [6, 40, 500]) { const head = at(0, total), tail = at(total - SPAN, total); assert.ok(edge(head, -1) < 1e-9 && edge(tail, 1) < 1e-9, `${axis} 度共 ${total} 条：两头都到底`); assert.ok(head.size >= 9 && head.size < 2 * head.half); }
  }
  const many = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, kind: 'text', title: `第 ${i + 1} 份`, at: 1 })), html = (from, items = many) => render({ tool: 5, from }, ctx({ clips: { ...DATA.clips, items } }));
  assert.match(html(0), /tw-bar-at/); assert.match(html(0), /<textPath[^>]*>记着 40 条</); assert.match(html(5), /<textPath[^>]*>第 6–10 条，共 40 条</); assert.match(html(5), /aria-label="[^"]*剪贴板[^"]*：第 6–10 条，共 40 条"/);
  assert.match(html(5), /第 6 份/); assert.doesNotMatch(html(5), /第 5 份|第 11 份/); assert.doesNotMatch(html(0, many.slice(0, 5)), /tw-bar/, '翻不动就不画滚动条'); assert.doesNotMatch(render({ tool: 2 }), /tw-bar/);
});

test('颜色够深：玻璃最暗的地方，字不低于 4.5:1，图标不低于 3:1', async () => {
  const css = await fs.readFile(join(root, 'src/tokens.css'), 'utf8'), lum = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const dark = lum('#d0d4dc') + 0.05; // 真机上纯黑背景时，玻璃上放字的地方量到的底色
  const hexOf = name => { const hex = css.match(new RegExp(`${name}: (#[0-9a-f]{6});`))?.[1]; assert.ok(hex, `缺 ${name}`); return hex; }, ink = hexOf('--tw-ink');
  const mix = (hex, part) => '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * part + parseInt(ink.slice(i, i + 2), 16) * (1 - part)).toString(16).padStart(2, '0')).join('');
  const clear = (hex, least, name) => assert.ok(dark / (lum(hex) + 0.05) >= least, `${name} ${hex} 在玻璃上看不清`), sheet = await fs.readFile(join(root, 'src/tool-wheel.css'), 'utf8');
  for (const name of ['--tw-ink', '--tw-ink-2', '--tw-idle']) clear(hexOf(name), 4.5, name);
  const parts = [...sheet.matchAll(/color-mix\(in srgb, var\(--tw-to\) (\d+)%, var\(--tw-ink\)\)/g)].map(m => m[1] / 100); assert.equal(parts.length, 2, '表圈读数和详情卡底行');
  for (const { id } of wheelTools()) { const deep = hexOf(`--tw-${id}-2`); clear(deep, 3, `${id} 的图标`); for (const part of parts) clear(mix(deep, part), 4.5, `${id} 的字`); }
  for (const { id } of wheelTools()) assert.match(css, new RegExp(`--tw-${id}: #[0-9a-f]{6};`));
});

// ---------- 交给页面、外壳 ----------

test('交给页面的事：只有那一页能取，只取一次，过期作废', () => {
  const view = { dwHandoff: { page: 'inspiration', detail: { url: 'https://example.com' }, at: 1000 } };
  assert.equal(takeHandoff('organizer', view, 1001), null); assert.ok(view.dwHandoff, '别的页面不碰');
  assert.deepEqual(takeHandoff('inspiration', view, 1001), { url: 'https://example.com' }); assert.equal(takeHandoff('inspiration', view, 1002), null);
  view.dwHandoff = { page: 'inspiration', detail: {}, at: 1000 }; assert.equal(takeHandoff('inspiration', view, 9000), null);
});

test('外壳源码：快捷键独占登记且能关；只认本站主页面；贴回前核对原应用；页面卡住会收起；密码类内容不读', async () => {
  const swift = name => fs.readFile(join(root, 'desktop/app-shell/Sources', name), 'utf8');
  const [wheel, history, main, resident] = await Promise.all(['DigitalWorld/WheelPanel.swift', 'DigitalWorld/ClipboardHistoryController.swift', 'DigitalWorld/main.swift', 'DigitalWorld/Resident.swift'].map(swift));
  assert.match(wheel, /config\.preferences\.inactiveSchedulingPolicy = \.none/, '收起后网页不被冻住，办完了才叫得出来（#256）');
  assert.match(wheel, /RegisterEventHotKey\(UInt32\(kVK_Tab\), UInt32\(optionKey\).*kEventHotKeyExclusive/); assert.match(wheel, /wheelHotKeyOff/);
  assert.doesNotMatch(wheel, /addGlobalMonitorForEvents|URLSession/, '不联网，不另开监听'); assert.equal(wheel.split('CGEvent.tapCreate').length, 2);
  assert.match(wheel, /let types: \[CGEventType\] = \[\.otherMouseDown, \.otherMouseDragged, \.otherMouseUp\]\n/, '只盯左右键以外的鼠标键，不看键盘和左右键'); assert.match(wheel, /guard AXIsProcessTrusted\(\) else \{ state = \.untrusted; return \}/); assert.match(wheel, /wheelButtonOff/); assert.match(wheel, /if wantsButton, !button\.live \|\|/, '监听被系统停掉后会重新接上');
  assert.match(resident, /wheel\.askAccess = /); assert.match(resident, /func trustChanged\(\) \{\n\s*wheel\.trustChanged\(\)/, '授权变了，滚轮键跟着接上或撤掉');
  assert.match(wheel, /guard clipboard\.trusted\(message\)/); assert.match(wheel, /\.nonactivatingPanel/); assert.match(wheel, /ignoresMouseEvents = false/);
  assert.match(wheel, /frontmostApplication\?\.processIdentifier == pid else \{ return \}\n\s*KeyPost\.pasteToFrontmost\(\)/);
  assert.match(wheel, /self\.seq == mine, !self\.drawn else/, '一直没画好就收掉'); assert.match(wheel, /case "pasteClip":\n\s*guard opened else/, '收起以后不再贴');
  assert.match(wheel, /withTimeInterval: 1, repeats: false/); assert.match(wheel, /func windowDidResignKey\(_ notification: Notification\) \{ close\(\) \}/);
  assert.ok(history.indexOf('== .excludedApp { secret = count }') < history.indexOf('guard access.records else { return }'), '没授权时也先认来源'); assert.match(history, /if \[\.marked, \.excludedApp\]\.contains\(skip\(false\)\) \{ secret = count \}/); assert.match(history, /WheelRules\.withheld\(secret: marked \|\| secret == board\.changeCount/);
  assert.match(history, /"previews": true/, '告诉网页给得了清楚的图，少了这句网页会悄悄退回小图'); assert.match(history, /case "image":[^\n]*\n\s*guard let data = read\(\{ try \$0\.contents\(id: id\) \}\)\.flatMap\(ClipRules\.image\)[^\n]*\n\s*let most = ClipImage\.wanted\(body\["most"\]\)\n\s*DispatchQueue\.global[^\n]*\n\s*let image = ClipImage\.shrink\(data, most: most\)/, '从原图按要的大小缩，在后台做');
  assert.match(main, /callAsyncJavaScript\(script, arguments: \["page": page, "detail": detail \?\? NSNull\(\)\]/, '内容按参数传，不拼进脚本');
  assert.match(wheel, /"glass": true, "tips": true, "still": !WheelGlass\.slides,/, '告诉网页垫了玻璃，旧系统的不会滑'); assert.match(wheel, /case "glass":\n\s*guard opened, body\["seq"\] as\? Int == seq else/, '上一次打开的玻璃形状不要'); assert.equal(wheel.split('glass.clear()').length, 4, '打开、收起、只出提示时都先清掉');
  assert.match(wheel, /feishu = point == nil && front\?\.bundleIdentifier == FrontRules\.feishu && FrontApp\.collector\(\) != nil/, '飞书在前台、收录应用开着才给那一格；从菜单点开时位置是屏幕正中，不给'); assert.match(wheel, /"feishu": feishu,/); assert.match(wheel, /guard opened, feishu else/, '收起以后、不在飞书时不发'); assert.match(wheel, /guard let pointed else[^\n]*\n\s*let url = WheelRules\.capture\(at: mouse,[^\n]*row: pointed\)[^\n]*\n\s*quiet\.activates = false/, '用呼出时的位置，不抢前台');
  assert.match(wheel, /"acts": true/, '网页据此给「眼前窗口」那几格'); assert.match(wheel, /guard !opened else \{ return replyHandler\(\["shown": false\], nil\) \}/, '又打开了就不盖提示');
  for (const [name, hook] of [['grab', 'selection.grab'], ['translate', 'selection.translate'], ['pin', 'overlay.pin'], ['slip', 'slip.open']]) assert.match(resident, new RegExp(`wheel\\.${name} = [^\\n]*${hook.replace('.', '\\.')}`), `${name} 接上了`);
  assert.match(resident, /wheel\.menuItems\(\)\.forEach\(menu\.addItem\)/); assert.match(main, /wheelMenu\.delegate = wheel\n/, '图标被刘海挡住时，主菜单里也够得着');
});

test('应用名夹在句子里：西文前后空一格，中文不空', () => {
  const hint = app => itemsOf('overlay', { shell: true, acts: true, canPaste: true, app, data: { overlay: { max: 6, screenRecording: true, items: [] } } })[0].hint;
  assert.equal(hint('备忘录'), '把备忘录的窗口一直放在最上层'); assert.equal(hint('Google Chrome'), '把 Google Chrome 的窗口一直放在最上层'); assert.equal(hint(''), '把眼前的窗口一直放在最上层');
});

test('外壳源码：看眼前窗口的几件事在后台做；按收藏按钮前等它接上动作，用完还原；便签条只认本站、不激活应用；网页不能替用户点直接清', async () => {
  const swift = name => fs.readFile(join(root, 'desktop/app-shell/Sources', name), 'utf8');
  const [front, slip, main, overlay, panel, content] = await Promise.all([...['DigitalWorld/FrontApp.swift', 'DigitalWorld/SlipPanel.swift', 'DigitalWorld/main.swift', 'DigitalWorld/OverlayController.swift', 'DigitalWorld/ResultPanel.swift'].map(swift), fs.readFile(join(root, 'browser-extension/collection/content.js'), 'utf8')]);
  assert.match(front, /queue\.async \{/); assert.match(front, /AXUIElementSetMessagingTimeout\(app, 1\)/); assert.doesNotMatch(front, /URLSession|\.write\(|CGEvent/, '不联网、不存盘、不发按键');
  assert.match(front, /pid != ProcessInfo\.processInfo\.processIdentifier/, '不拿辅助功能问自己，会卡死');
  assert.match(front, /if let button, actions\(button\)\.contains\(kAXPressAction\) \{ break \}/); assert.match(front, /defer \{ if !was \{ _ = AXUIElementSetAttributeValue\(app, enhanced as CFString, kCFBooleanFalse\) \} \}/);
  const id = content.match(/BUTTON_ID = '([^']+)'/)[1]; assert.ok(front.includes(`"${id}-get" : "${id}"`), '和插件里的按钮编号一致'); assert.match(content, /if\(!event\.isTrusted\)return;/, '插件照旧只认真人点击');
  assert.match(content, /\$\{button\.dataset\.actionLabel\}：\$\{label\}/, '进度写在冒号后面，外壳照这个读');
  assert.match(slip, /guard trusted\(message\)/); assert.match(slip, /\.nonactivatingPanel/); assert.match(slip, /guard url\.host == home\.host, url\.port == home\.port else/); assert.match(slip, /URLQueryItem\(name: "noteId", value: "new"\)/);
  assert.equal(main.split('NSWorkspace.shared.open(').length, 2, '外部链接只从一处交出去'); assert.match(main, /if FrontRules\.mayOpen\(url\) \{ NSWorkspace\.shared\.open\(url\) \}/);
  assert.match(overlay, /func pin\(pid: Int32\?\) \{\n\s*guard room\(\) else \{ return \}/); assert.match(overlay, /CGPreflightScreenCaptureAccess\(\), let id = [^\n]*else \{ return pickWindow\(\) \}/, '没权限就退回系统选择器');
  assert.match(panel, /if replaceWhenDone \{ self\.replaceNow\(id\) \}/); assert.equal(panel.split('book.takeReplaceable').length, 2, '自动替换和点「替换」是同一条路');
});
