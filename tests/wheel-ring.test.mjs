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
const { badgeOf, itemsOf, toolState, wheelTools } = await import('../src/tool-wheel.js');
const { NAV } = await import('../src/pages.js');

const ctx = (data = {}, extra = {}) => ({ data, errors: {}, shell: true, app: '', canPaste: true, acts: true, ...extra });
const ids = items => items.map(item => item.id);

test('第一圈：侧栏有几个工具就有几格，顺序一致，只有「设置」换成「Lark」', () => {
  const nav = NAV.flatMap(group => group.items), tools = wheelTools();
  assert.deepEqual(ids(tools), [...nav.slice(0, -1), 'feishu']); assert.equal(nav.length, 10); assert.equal(nav.at(-1), 'settings'); assert.equal(tools.at(-1).label, 'Lark');
});

test('Lark：没有第二圈，点第一圈就办；读数照实写能不能收', () => {
  assert.deepEqual(wheelTools().at(-1).run, { type: 'feishu' }); assert.deepEqual(itemsOf('feishu', ctx({}, { feishu: true })), []); assert.deepEqual(itemsOf('settings', ctx()), []);
  assert.deepEqual([ctx({}, { feishu: true }), ctx(), ctx({}, { feishu: true, canPaste: false })].map(one => toolState('feishu', one)), ['点一下就收下', '先指着飞书里的内容', '还没授权辅助功能']);
});

test('个人收藏：不管前台是不是飞书，都是两种网页收藏', () => {
  for (const feishu of [false, true]) assert.deepEqual(ids(itemsOf('learning', ctx({}, { feishu }))), ['keep-direct', 'keep-get']);
});

test('剪贴板停了：图标带「停」，没有记录时说去哪打开', () => {
  const data = { clips: { items: [], status: { paused: true, access: 'allowed', total: 0 } } };
  assert.equal(badgeOf('clipboard', ctx(data)), '停'); assert.match(itemsOf('clipboard', ctx(data))[0].hint, /现在暂停着，点「剪贴板」那一格去打开/);
});

test('读数：没读到就空着，不猜', () => {
  for (const id of ['notes', 'learning', 'prompts', 'diskslim', 'inspiration', 'clipboard', 'organizer', 'overlay', 'selection']) assert.equal(toolState(id, ctx()), '', id);
});
