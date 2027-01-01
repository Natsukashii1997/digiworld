// 轮盘第一圈、各格读数和提示的现有行为。这里直接引用 src/tool-wheel.js（图和样式、.jsx 在加载时处理），
// 不像 tool-wheel.test.mjs 那样先打包，改这个文件时一眼看得出有哪些测试管着它。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';

registerHooks({
  load(url, context, next) {
    if (/\.(css|png|jpe?g|svg|webp|woff2?)$/.test(url)) return { format: 'module', source: 'export default "";', shortCircuit: true };
    if (url.endsWith('.jsx')) return { format: 'module', source: transformSync(readFileSync(fileURLToPath(url), 'utf8'), { loader: 'jsx', format: 'esm' }).code, shortCircuit: true };
    return next(url, context);
  },
});
const { SOURCES, badgeOf, itemsOf, toolState, wheelTools } = await import('../src/tool-wheel.js');
const { NAV } = await import('../src/pages.js');

const ctx = (data = {}, extra = {}) => ({ data, errors: {}, shell: true, app: '', canPaste: true, acts: true, ...extra });
const ids = items => items.map(item => item.id);

test('第一圈：侧栏有几个工具就有几格，顺序一致', () => {
  const nav = NAV.flatMap(group => group.items);
  assert.deepEqual(ids(wheelTools()), nav); assert.equal(nav.length, 10); assert.equal(nav.at(-1), 'settings');
});

test('设置那一格：AI、划词、剪贴板三个开关，读数写 AI 用谁', () => {
  const data = { ai: { defaultExecutor: { value: 'claude', label: 'Claude', options: ['claude', 'codex'] }, executors: [{ id: 'codex', name: 'Codex' }] }, native: { enabled: true }, clips: { status: { paused: false } } };
  assert.deepEqual(ids(itemsOf('settings', ctx(data))), ['set-ai', 'set-selection', 'set-clips']); assert.equal(toolState('settings', ctx(data)), 'AI 用 Claude'); assert.deepEqual(SOURCES.settings, ['ai', 'native', 'clips']);
});

test('个人收藏：平时两种网页收藏；飞书在前台、一键收录开着时换成收下飞书内容', () => {
  assert.deepEqual(ids(itemsOf('learning', ctx())), ['keep-direct', 'keep-get']); assert.deepEqual(ids(itemsOf('learning', ctx({}, { feishu: true }))), ['keep-feishu']);
});

test('剪贴板停了：图标带「停」，没有记录时说去哪打开', () => {
  const data = { clips: { items: [], status: { paused: true, access: 'allowed', total: 0 } } };
  assert.equal(badgeOf('clipboard', ctx(data)), '停'); assert.match(itemsOf('clipboard', ctx(data))[0].hint, /现在暂停着/);
});

test('读数：没读到就空着，不猜', () => {
  for (const id of ['notes', 'learning', 'prompts', 'diskslim', 'inspiration', 'clipboard', 'organizer', 'overlay', 'selection']) assert.equal(toolState(id, ctx()), '', id);
});
