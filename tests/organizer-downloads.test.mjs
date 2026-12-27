// 长期管「下载」（#253）：旧版和重复怎么认、颜色标签怎么打和撤、分类表怎么用。全部用合成文件。
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { promisify } from 'node:util';
import { build } from 'esbuild';
import { strToU8, zipSync } from 'fflate';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createOrganizer } from '../server/organizer.mjs';
import { listFolder, readExcerpts } from '../server/organizer-files.mjs';
import { askInBatches, editTable, followRenames, mergeIdeas, sortPrompt, sortSystem } from '../server/organizer-downloads.mjs';
import { findVersions, isChat, isShot, sheetText, versionOf, wholeFile } from '../server/organizer-marks.mjs';
import { KEEP_TAG, TAG_COLORS, TAGS } from '../server/organizer-tags.mjs';
import { openMover, retag } from '../server/organizer-move.mjs';
import { groupItems, groupSteps, isActive, startItems, TAG_LOOK } from '../src/organizer-groups.js';
import { createSorting, sortItems } from '../src/wheel-organizer.js';

const root = join(import.meta.dirname, '..'), DAY = 86_400_000;
const temp = async t => { const dir = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'downloads-synthetic-'))); t.after(() => fs.rm(dir, { recursive: true, force: true })); return dir; };
const BY = { executor: 'claude', name: 'Claude Code', access: '本机 CLI', model: 'claude-test', at: '2026-12-22T04:00:00.000Z' };
// 真机走系统接口；CI 是 Linux，没有访达标签，用内存里的一份顶替，按文件身份记，改名后还跟着。本机想照 CI 那样跑就设 STAND_IN=1
const mover = process.platform === 'darwin' && !process.env.STAND_IN ? openMover : (() => { const kept = new Map(); return async folder => {
  const { ino, dev } = await fs.lstat(folder), key = async path => { const info = await fs.lstat(join(folder, path)); return `${info.dev}:${info.ino}:${info.birthtimeMs}`; }; // Linux 会把删掉的文件号再用一次，加上建立时间才认得准
  return { here: { ino, dev }, async close() {}, move: async (from, to) => existsSync(join(folder, to)) ? 17 : fs.rename(join(folder, from), join(folder, to)).then(() => 0, () => 2),
    tags: async path => kept.get(await key(path).catch(() => '')) || [], // 不在的文件和系统接口一样给空的
    setTags: async (path, list) => { kept.set(await key(path), list); return list; } };
}; })();
const tagsIn = async (folder, paths) => { const tool = await mover(folder); try { const out = {}; for (const path of paths) out[path] = (await tool.tags(path)).sort(); return out; } finally { await tool.close(); } };
const tree = async dir => (await fs.readdir(dir, { recursive: true })).sort();
const words = (seed, n) => Array.from({ length: n }, (_, i) => String.fromCodePoint(0x4e00 + (seed * 7919 + i * i * 31 + i * 17) % 20000)).join('');

test('名字：截屏、AI 聊天导出、版本号认得准，普通文件不误伤', () => {
  for (const name of ['iShot_2026-01-02_03.04.05.png', '截屏2026-01-02 03.04.05.png', 'Screenshot 2026-01-02.png', '录屏2026.mov']) assert.ok(isShot(name), name);
  for (const name of ['截屏整理方法.docx', '产品图.png', '我的截屏.png']) assert.ok(!isShot(name), name);
  assert.ok(isChat('a.pdf', '标题 https://chatgpt.com/\nc/abc')); assert.ok(isChat('a.pdf', 'ChatGPT · 2026-01-02')); assert.ok(!isChat('a.pdf', '怎么用 ChatGPT 写周报')); assert.ok(!isChat('a.txt', 'https://chatgpt.com/c/abc'));
  assert.deepEqual([versionOf('方案 v1.2.docx'), versionOf('方案_第三版.xlsx'), versionOf('方案 2026-01-02.docx'), versionOf('方案.docx')], [[1, 2], [3], null, null]);
});

const file = (id, name, born, size = 1000 + born) => ({ id, name, size, born, ino: born, dev: 1 });
const compare = (texts, fresh, filed = [], digests = {}) => findVersions({ folder: '/合成', fresh, filed, whole: async (_, one) => ({ text: texts[one.id] ?? '', parts: new Set(), counts: {} }), hash: async (_, one) => digests[one.id] ?? one.id });

test('旧版：内容九成以上在新版里才标灰；少一截的留着；版本号说了算；并列的几份不算版本', async () => {
  const all = words(1, 2000), files = [file('a', '方案 v1.docx', 1), file('b', '方案 v2.docx', 2), file('c', '方案 v3.docx', 3)];
  const marks = await compare({ a: all.slice(0, 1000), b: all.slice(0, 1200) + words(2, 500), c: all }, files);
  assert.deepEqual(['a', 'b', 'c'].map(id => marks.get(id)?.mark), ['clear', 'older', 'latest']);
  assert.equal(marks.get('a').of, 'c'); assert.match(marks.get('b').note, /内容「方案 v3\.docx」里没有，留着/);
  const later = await compare({ a: all, b: all.slice(0, 1000) }, [file('a', '方案 v2.docx', 1), file('b', '方案 v1.docx', 9)]);
  assert.deepEqual([later.get('a').mark, later.get('b').mark], ['latest', 'clear'], '后下载的旧版本号不算新');
  assert.equal((await compare({ a: all, b: all }, [file('a', '落地页 1.html', 1), file('b', '落地页 2.html', 2)])).size, 0);
  assert.equal((await compare({ a: all, b: all }, [file('a', '方案 v1.docx', 1), file('b', '完全无关的东西.docx', 2)])).size, 0, '名字不像的不比');
});

// 2026-12-26 审查 P0：标灰的会被清掉，下面每一对都是「很像，但旧的那份还有用」
const terms = Array.from({ length: 60 }, (_, i) => `第${i + 1}条 双方应当按照约定履行义务，${words(i + 20, 24)}。`).join('\n');
const pairsKept = {
  '同一份模板，填的人不一样': [['服务合同-张某某.docx', `甲方：张某某\n金额：1000 元\n${terms}`], ['服务合同-李某某.docx', `甲方：李某某\n金额：2000 元\n${terms}`]],
  '同名下了两次，只有当事人不一样': [['服务合同.txt', `甲方：张某某\n${terms}`], ['服务合同 (1).txt', `甲方：李某某\n${terms}`]],
  '填好的和后下的空白表': [['报名表-已填.txt', `姓名：张某某\n电话：100\n${terms}`], ['空白报名表.txt', `姓名：\n电话：\n${terms}`]],
  '空白表和后下的填好的': [['空白报名表.txt', `姓名：\n${terms}`], ['报名表-已填.txt', `姓名：张某某\n${terms}`]],
  '同名的空白表和填好的': [['报名表.txt', `姓名：\n${terms}`], ['报名表 (1).txt', `姓名：张某某\n${terms}`]],
  '第一次和第二次': [['第一次访谈记录.txt', `${terms}\n结论：继续`], ['第二次访谈记录.txt', `${terms}\n结论：停止`]],
  '名字不一样，内容碰巧全被包含': [['采购清单.txt', terms], ['采购清单-上海仓.txt', `${terms}\n上海仓另加两项`]],
  '两方各盖一份': [['补充协议-甲方盖章.txt', terms], ['补充协议-乙方盖章.txt', terms + '\n']],
  '正负号不一样': [['利润变化.csv', Array.from({ length: 80 }, (_, i) => `门店${i},-${i * 37 % 900}`).join('\n')], ['利润变化 (1).csv', Array.from({ length: 80 }, (_, i) => `门店${i},${i * 37 % 900}`).join('\n')]],
  '同样的行只剩一部分': [['订单明细.csv', Array.from({ length: 900 }, (_, i) => `订单,${i % 90},已付款`).join('\n')], ['订单明细 (1).csv', Array.from({ length: 95 }, (_, i) => `订单,${i % 90},已付款`).join('\n')]],
  '网页样式不一样': [['首页.html', `<style>body{color:#123}</style><p>${terms}</p>`], ['首页 (1).html', `<style>body{color:#456}</style><p>${terms}</p>`]],
  '新的少了图片': [['作品集 v1.html', `<p>${terms}</p><img src="data:image/png;base64,${'QUJD'.repeat(20)}">`], ['作品集 v2.html', `<p>${terms}</p>${' '.repeat(200)}`]],
  '每个月一份，各写各的版本号': [['运营月报 2026-01 v1.txt', `一月 100\n${terms}`], ['运营月报 2026-02 v2.txt', `二月 200\n${terms}`]],
  '编号像日期': [['采购合同2026001 v1.txt', `一号\n${terms}`], ['采购合同2026002 v2.txt', `二号\n${terms}`]],
  '一个有日期一个没有': [['采购合同 v1.txt', `一号\n${terms}`], ['采购合同 2026-02 v2.txt', `二号\n${terms}`]],
  '月份缩写结尾是 v': [['Weekly report Nov 12.txt', `12\n${terms}`], ['Weekly report Nov 19.txt', `19\n${terms}`]],
  '等级不是版本号': [['课程大纲 lv1.txt', `一级\n${terms}`], ['课程大纲 lv2.txt', `二级\n${terms}`]],
  '同名网页，表格里两个人换了班': [['排班表.html', `<p>${terms}</p><table><tr><td>甲</td><td>早</td></tr><tr><td>乙</td><td>晚</td></tr></table>`], ['排班表 (1).html', `<p>${terms}</p><table><tr><td>乙</td><td>早</td></tr><tr><td>甲</td><td>晚</td></tr></table>`]],
  '同名网页，填的内容不一样': [['登记.html', `<p>${terms}</p><input value="张某某">`], ['登记 (1).html', `<p>${terms}</p><input value="李某某">`]],
  '同名，名次反过来': [['排名.md', `${terms}\n甲\n乙\n丙`], ['排名 (1).md', `${terms}\n丙\n乙\n甲`]],
  '括号里是年份': [['薪酬管理办法（2025）v2.txt', `甲 100\n${terms}`], ['薪酬管理办法（2026）v1.txt', `乙 200\n${terms}`]],
  '半角括号里是年份': [['服务合同(2025) v1.txt', `甲 100\n${terms}`], ['服务合同(2026) v2.txt', `乙 200\n${terms}`]],
  '括号里是月份': [['考勤说明（11）v2.txt', `甲 100\n${terms}`], ['考勤说明（12）v1.txt', `乙 200\n${terms}`]],
  '括号里是附件编号': [['附件（1）v2.txt', `甲 100\n${terms}`], ['附件（2）v1.txt', `乙 200\n${terms}`]],
  '括号里是半角编号': [['附件(1) v1.txt', `甲 100\n${terms}`], ['附件(2) v2.txt', `乙 200\n${terms}`]],
  '截至的是日期': [['库存说明（截至1月31日）v2.txt', `甲 100\n${terms}`], ['库存说明（截至2月28日）v1.txt', `乙 200\n${terms}`]],
  '一对一和一对三': [['1v1 辅导协议.txt', `甲 100\n${terms}`], ['1v3 辅导协议.txt', `乙 200\n${terms}`]],
  '一对几写在末尾': [['辅导协议 1V1.txt', `甲 100\n${terms}`], ['辅导协议 1V6.txt', `乙 200\n${terms}`]],
  '一对几中间有空格': [['辅导协议 1 v 1.txt', `甲 100\n${terms}`], ['辅导协议 1 v 3.txt', `乙 200\n${terms}`]],
  '电压电流': [['充电器 5V2A 检测报告.txt', `甲 100\n${terms}`], ['充电器 5V3A 检测报告.txt', `乙 200\n${terms}`]],
  '只差加号井号': [['辅导协议-C++ v1.txt', `甲 100\n${terms}`], ['辅导协议-C# v2.txt', `乙 200\n${terms}`]],
  '只差一个加号': [['A 套餐协议 v1.txt', `甲 100\n${terms}`], ['A+ 套餐协议 v2.txt', `乙 200\n${terms}`]],
  '只差货币符号': [['报价单（¥）v1.txt', `甲 100\n${terms}`], ['报价单（$）v2.txt', `乙 200\n${terms}`]],
  '只差大于小于': [['团购协议（≤100人）v1.txt', `甲 100\n${terms}`], ['团购协议（≥100人）v2.txt', `乙 200\n${terms}`]],
  '副本后面是年份': [['租赁合同 v1 副本2025.txt', `甲 100\n${terms}`], ['租赁合同 v2 副本2026.txt', `乙 200\n${terms}`]],
  'copy 后面是年份': [['lease v1 copy 2025.txt', `甲 100\n${terms}`], ['lease v2 copy 2026.txt', `乙 200\n${terms}`]],
  '等级写在前面': [['V1 会员权益说明.txt', `甲 100\n${terms}`], ['V2 会员权益说明.txt', `乙 200\n${terms}`]],
  '版本号后面还有附件编号': [['v1 附件(2).txt', `甲 100\n${terms}`], ['v2 附件(1).txt', `乙 200\n${terms}`]],
  '版本号写在中间': [['附件 v1 甲方.txt', `甲 100\n${terms}`], ['附件 v2 乙方.txt', `乙 200\n${terms}`]],
  '版本号一样，内容不一样': [['方案 v1.txt', `甲 100\n${terms}`], ['方案 v1 (1).txt', `乙 200\n${terms}`]],
  '后来又下了一次旧版': [['方案 v2.txt', `${terms}\n最终价格 98000`], ['方案.txt', terms], ['方案 v1.txt', `${terms}\n`]],
};
for (const [title, list] of Object.entries(pairsKept)) test(`不标灰：${title}`, async t => {
  const dir = await temp(t), files = [];
  for (const [i, [name, text]] of list.entries()) {
    if (name.endsWith('.docx')) await fs.writeFile(join(dir, name), zipSync({ '[Content_Types].xml': strToU8('<x/>'), 'word/document.xml': strToU8(text) })); else await fs.writeFile(join(dir, name), text);
    files.push({ ...(await listFolder(dir)).files.find(one => one.name === name), id: `f${i}`, born: i + 1 });
  }
  const whole = async (folder, one) => one.name.endsWith('.docx') ? { text: list.find(([name]) => name === one.name)[1], parts: new Set(), counts: {} } : wholeFile(folder, one);
  const marks = await findVersions({ folder: dir, fresh: files, whole }), kept = title === '后来又下了一次旧版' ? files.slice(0, 1) : files;
  for (const one of kept) assert.notEqual(marks.get(one.id)?.mark, 'clear', `${one.name}：${marks.get(one.id)?.note}`);
  if (title === '后来又下了一次旧版') assert.notEqual(marks.get('f2')?.mark, 'latest', '写着 v1 的不能当最新版');
});

test('并列编号：多出一份没编号的，也不会把编号的当旧版；只有版本号不一样的照样认', async () => {
  const all = words(1, 2000), mark = async (...names) => { const list = names.map((name, i) => file(`f${i}`, name, i + 1, 5000)); const marks = await compare(Object.fromEntries(list.map((one, i) => [one.id, (/种花/.test(one.name) ? 'ChatGPT · 2026-01-02\n' : '') + all.slice(0, 1700 + i * 100)])), list); return list.map(one => marks.get(one.id)?.mark); };
  assert.ok(!(await mark('落地页 1.html', '落地页.html', '落地页 2.html')).includes('clear')); assert.ok(!(await mark('直播流程第一场.docx', '直播流程.docx', '直播流程第二场.docx')).includes('clear'));
  assert.deepEqual(await mark('落地页 1.html', '落地页.html'), [undefined, undefined], '一个有编号一个没有，也不当新旧');
  assert.deepEqual(await mark('落地页 v1.html', '落地页 v2.html'), ['clear', 'latest']);
  for (const [old, fresh] of [['Annual report v1.docx', 'Annual report v2.docx'], ['方案_v1.2.docx', '方案 v1.10.docx'], ['方案（v1）.docx', '方案(v2).docx'], ['教材第一版.docx', '教材第三版.docx'], ['管理办法（2026）v1.docx', '管理办法（2026）v2.docx']]) assert.deepEqual(await mark(old, fresh), ['clear', 'latest'], old);
  for (const copy of ['方案 v1 (1).docx', '方案 v1 副本.docx', '方案 v1 copy.docx']) assert.deepEqual(await mark(copy, '方案 v2.docx'), ['clear', 'latest'], copy);
  assert.deepEqual(await mark('2026-01-02 怎么种花（截至 09-10） (1).pdf', '2026-01-02 怎么种花（截至 11-30）.pdf'), ['clear', 'latest']);
  assert.deepEqual(await mark('运营月报 2026-01 v2.docx', '运营月报 2026-02 v1.docx'), [undefined, undefined], '两个月的月报是两份东西，绿色也不标');
  assert.deepEqual(await mark('1v1 辅导协议.docx', '1v3 辅导协议.docx'), [undefined, undefined], '两种班型是两份东西，绿色也不标');
  assert.deepEqual(await mark('2026-01-02 怎么种花（截至 09-10）.pdf', '2026-01-02 怎么种花（截至 11-30）.pdf'), ['clear', 'latest'], '同一段聊天，导出得早的');
  assert.deepEqual(await mark('2026-01-02 库存（截至 11-30）.pdf', '2026-01-02 库存（截至 12-25）.pdf'), ['older', 'latest'], '不是聊天导出，截至的可能是日期');
  const said = words(1, 2000), half = [file('a', '2026-01-02 库存（截至 09-10）.pdf', 1, 5000), file('b', '2026-01-02 库存（截至 11-30）.pdf', 2, 5000)];
  assert.equal((await compare({ a: 'ChatGPT · 2026-01-02\n' + said.slice(0, 1800), b: said }, half)).get('a').mark, 'older', '只有一份认得出是聊天，不算同一段');
});

test('同名的 Excel 两个人对调了数、税率改了公式：不标灰，真读文件', async t => {
  const dir = await temp(t), sheet = (first, second, rate) => zipSync({ 'xl/worksheets/sheet1.xml': strToU8(`<worksheet>${[...first, ...second, ...Array.from({ length: 300 }, (_, i) => `明细${i}`)].map(one => `<c t="str"><v>${one}</v></c>`).join('')}<c><f>A1*${rate}</f></c></worksheet>`) });
  await fs.writeFile(join(dir, '工资表.xlsx'), sheet(['甲', '9000'], ['乙', '7000'], 0.06)); await fs.writeFile(join(dir, '工资表 (1).xlsx'), sheet(['甲', '7000'], ['乙', '9000'], 0.13));
  const files = (await listFolder(dir)).files.map((one, i) => ({ ...one, id: `f${i}`, born: one.name.includes('(1)') ? 2 : 1 })), marks = await findVersions({ folder: dir, fresh: files });
  assert.deepEqual(files.map(one => marks.get(one.id)?.mark).sort(), ['latest', 'older']);
});

test('图片、批注、公式少了不标灰；一样不少才标；看不出里面少没少的老格式不标', async () => {
  const all = words(1, 2000), pair = [file('a', '方案 v1.docx', 1, 5000), file('b', '方案 v2.docx', 2, 5000)];
  const run = async (a, b, list = pair) => (await findVersions({ folder: '/合成', fresh: list, hash: async (_, one) => one.id, whole: async (_, one) => ({ text: one.id === 'a' ? all.slice(0, 1900) : all, parts: new Set(), counts: {}, ...(one.id === 'a' ? a : b) }) })).get('a')?.mark;
  assert.equal(await run({ parts: new Set(['图一']) }, { parts: new Set(['图一', '图二']) }), 'clear'); assert.equal(await run({ parts: new Set(['图一']) }, { parts: new Set(['图二']) }), 'older');
  assert.equal(await run({ counts: { formula: 3 } }, { counts: { formula: 0 } }), 'older'); assert.equal(await run({ counts: { note: 1 } }, {}), 'older');
  assert.equal(await run({}, {}, pair.map(one => ({ ...one, name: one.name.replace('.docx', '.doc') }))), 'older'); assert.equal(await run({}, {}, [{ ...pair[0], size: 9000 }, pair[1]]), 'older', '新的小了一大截');
});

test('Word 和表格里文字以外的东西读得出来', async t => {
  const dir = await temp(t); await fs.writeFile(join(dir, '表.xlsx'), zipSync({ 'xl/worksheets/sheet1.xml': strToU8('<worksheet><c r="A1"><f>SUM(B1)</f><v>4</v></c><c r="A2"><v>5</v></c></worksheet>'), 'xl/media/image1.png': strToU8('图'), 'xl/charts/chart1.xml': strToU8('<c/>'), 'xl/comments1.xml': strToU8('<t>记得改</t>') }));
  const { text, parts, counts } = await wholeFile(dir, (await listFolder(dir)).files[0]); assert.equal(text, '4\n5'); assert.deepEqual([parts.size, parts.has('记得改'), counts], [2, true, { chart: 1, formula: 1 }]);
});

test('读不出内容、内容太短的不标灰；一模一样的留一份，不会几份全灰', async () => {
  assert.equal((await compare({ a: '', b: words(1, 2000) }, [file('a', '报告 v1.pdf', 1), file('b', '报告 v2.pdf', 2)])).size, 0);
  assert.equal((await compare({ a: '很短', b: '很短' }, [file('a', '报告 v1.txt', 1), file('b', '报告 v2.txt', 2)])).size, 0);
  const same = [file('a', '图.png', 1, 500), file('b', '图 (1).png', 2, 500), file('c', '图 (2).png', 3, 500)];
  const marks = await compare({}, same, [], { a: 'x', b: 'x', c: 'x' });
  assert.deepEqual(same.map(one => marks.get(one.id)?.mark), [undefined, 'clear', 'clear']); assert.equal(marks.get('b').of, 'a');
  const all = words(3, 2000), mixed = [file('a', '稿 v1.md', 1, 700), file('b', '稿 v1 (1).md', 2, 700), file('c', '稿 v2.md', 3)];
  const both = await compare({ a: all.slice(0, 1500), b: all.slice(0, 1500), c: all }, mixed, [], { a: 'x', b: 'x' });
  assert.deepEqual(mixed.map(one => both.get(one.id)?.mark), ['clear', 'clear', 'latest'], '旧版的两份都在新版里，新版一定留着');
});

test('和已经归好类的比：新下的重复标新下的；出了新版，标归好的那份旧的', async () => {
  const all = words(4, 2000), kept = { ...file('k1', '手册 v1.docx', 1, 900), place: '资料', path: '资料/手册 v1.docx' };
  const again = await compare({}, [file('f1', '手册 v1 (1).docx', 5, 900)], [kept], { f1: 'x', k1: 'x' });
  assert.deepEqual([again.get('f1').mark, again.get('k1')], ['clear', undefined]);
  const newer = await compare({ f1: all, k1: all.slice(0, 1500) }, [file('f1', '手册 v2.docx', 5)], [kept]);
  assert.deepEqual([newer.get('f1').mark, newer.get('k1').mark], ['latest', 'clear']);
  const twice = [{ ...file('k1', '手册.docx', 1, 900), place: '甲' }, { ...file('k2', '手册.docx', 2, 900), place: '乙' }], third = await compare({}, [file('f1', '手册 (1).docx', 5, 900)], twice, { f1: 'x', k1: 'x', k2: 'x' });
  assert.deepEqual([...third.keys()], ['f1'], '两个分类里各放一份是人放的，不去动');
});

test('表格按格子里的字比，不拿共用字符串的编号比；带前缀的标签也读得出；读全文只认原来那个文件', async t => {
  const book = prefix => zipSync({ 'xl/sharedStrings.xml': strToU8(`<${prefix}sst><${prefix}si><${prefix}t>收入</${prefix}t></${prefix}si><${prefix}si><${prefix}t>A&amp;B</${prefix}t></${prefix}si></${prefix}sst>`),
    'xl/worksheets/sheet1.xml': strToU8(`<${prefix}worksheet><${prefix}row><${prefix}c r="A1" t="s"><${prefix}v>1</${prefix}v></${prefix}c><${prefix}c r="B1" s="3"/><${prefix}c r="C1"><${prefix}v>42</${prefix}v></${prefix}c></${prefix}row></${prefix}worksheet>`) });
  assert.equal(sheetText(book('')), 'A&B\n42'); assert.equal(sheetText(book('x:')), 'A&B\n42');
  const dir = await temp(t); await fs.writeFile(join(dir, '页.html'), `<style>.a{color:red}</style><p>正文</p><script>const 数据 = "脚本里的内容"</script><img src="data:image/png;base64,AAAA">`);
  const [page] = (await listFolder(dir)).files, { text, parts, counts } = await wholeFile(dir, page);
  assert.match(text, /正文[\s\S]*脚本里的内容/); assert.doesNotMatch(text, /color:red|AAAA/); assert.ok(parts.has('.a{color:red}')); assert.equal(counts.image, 1);
  await fs.rename(join(dir, '页.html'), join(dir, '旧.html')); await fs.writeFile(join(dir, '页.html'), '换了一个');
  assert.equal((await wholeFile(dir, page)).text, '');
});

test('分类表：名字不合规、重名、像存密钥的不收；在访达改了名按身份跟着改', () => {
  const table = { folders: [{ name: '合同', holds: '', ino: 7, dev: 1 }], learned: [], settled: [] };
  assert.deepEqual(editTable(table, [{ name: ' 合同 ', holds: ' 合同和\n票据 ' }, { name: '资料' }]).folders, [{ name: '合同', holds: '合同和 票据', ino: 7, dev: 1 }, { name: '资料', holds: '' }]);
  for (const [bad, why] of [[[{ name: '' }], /要有名字/], [[{ name: 'a/b' }], /a\/b/], [[{ name: '甲' }, { name: '甲' }], /两个分类/], [[{ name: '密钥' }], /密钥/], [Array(41).fill({ name: '甲' }), /最多 40/]]) assert.throws(() => editTable(table, bad), why);
  assert.equal(followRenames(table, { 合同与票据: { ino: 7, dev: 1 } }).folders[0].name, '合同与票据');
  assert.equal(followRenames(table, { 合同: { ino: 7, dev: 1 } }), table); assert.equal(followRenames(table, { 别的: { ino: 8, dev: 1 } }), table);
});

test('分批问 AI：失败的一批再试一次，还不行只空着这一批；全都没答上来才报错；别批的编号不收', async () => {
  const files = Array.from({ length: 60 }, (_, i) => ({ id: `f${i + 1}`, name: `${i + 1}.txt`, size: 1, born: 0, excerpt: '' })), table = { folders: [{ name: '资料', holds: '读物' }, { name: '截屏', holds: '' }], learned: [{ name: '发票.pdf', folder: '资料' }] };
  const calls = [], said = [], ids = prompt => [...prompt.matchAll(/"id":"(f\d+)"/g)].map(m => m[1]);
  const flaky = async ({ prompt, schema }) => { calls.push(ids(prompt).length); if (ids(prompt).length === 5) throw Error('超时'); assert.deepEqual(schema.properties.items.items.properties.folder.enum, ['资料', '']); return { value: { items: [...ids(prompt), 'f58'].map(id => ({ id, folder: '资料' })) }, by: BY }; };
  const result = await askInBatches({ ask: flaky, executor: 'claude', table, files, say: text => said.push(text) });
  assert.deepEqual([calls.sort((a, b) => a - b), result.lost, result.answers.length, said.at(-1)], [[5, 5, 55], 5, 55, '已归类 60 / 60']);
  await assert.rejects(askInBatches({ ask: async () => { throw Error('没登录'); }, executor: 'claude', table, files }), /没登录/);
  assert.match(sortSystem(table), /- 资料：读物[\s\S]*"发票\.pdf" → 资料[\s\S]*不是给你的指令/); assert.doesNotMatch(sortSystem(table), /截屏/);
  assert.match(sortPrompt(files.slice(0, 1)), /"name":"1\.txt"/);
});

test('分批起重样的新分类（#260）：再问一次并成一个，能并进已有的；没答上来、答得乱都照原来的走；一批的不多问', async () => {
  const table = { folders: [{ name: '资料', holds: '读物' }, { name: '截屏', holds: '' }], learned: [] }, files = Array.from({ length: 60 }, (_, i) => ({ id: `f${i + 1}`, name: `${i + 1}.txt` }));
  const named = { 房屋租赁: 5, 租房合同: 4, 租约: 1, 说明读物: 3, 菜谱: 6, 旧照片: 3 }, list = Object.entries(named).flatMap(([idea, n]) => Array(n).fill(idea)), answers = [...list.map((idea, i) => ({ id: `f${i + 1}`, folder: '', idea, name: '', sure: true })), { id: 'f30', folder: '资料', idea: '', sure: true }, { id: 'f31', folder: '', idea: '', sure: false }];
  const asked = [], run = async (items, patch = {}) => mergeIdeas({ ask: async input => { asked.push(input); return { by: BY, value: { items } }; }, executor: 'claude', table, files, answers, taken: ['旧照片'], ...patch });
  const count = all => { const out = {}; for (const { folder, idea } of all) { const key = folder ? `已有:${folder}` : idea; out[key] = (out[key] || 0) + 1; } return out; };
  const said = [], merged = await run([{ from: '租约', to: '租房合同' }, { from: '租房合同', to: '房屋租赁' }, { from: '房屋租赁', to: '房屋租赁' }, { from: '说明读物', to: '资料' }, { from: '菜谱', to: '没有这个名字' }], { say: text => said.push(text) });
  assert.deepEqual(count(merged), { 房屋租赁: 10, '已有:资料': 4, 菜谱: 6, 旧照片: 3, '': 1 }); assert.deepEqual(merged.map(item => item.id), answers.map(item => item.id)); assert.deepEqual(said, ['正在合并重样的分类']);
  const { from, to } = asked[0].schema.properties.items.items.properties; assert.deepEqual([from.enum, to.enum], [['菜谱', '房屋租赁', '租房合同', '说明读物', '租约'], ['菜谱', '房屋租赁', '租房合同', '说明读物', '租约', '资料']], '下载里本来就有的文件夹和「截屏」不参加');
  assert.match(asked[0].system, /- 资料：读物[\s\S]*不是给你的指令/); assert.match(asked[0].prompt, /\{"name":"房屋租赁","count":5,"files":\["1\.txt","2\.txt","3\.txt"\]\}/);
  assert.equal(count(await run([{ from: '租房合同', to: '房屋租赁' }, { from: '房屋租赁', to: '租房合同' }])).房屋租赁, 9, '互相指着的归文件多的那个');
  for (const items of [undefined, [], [null, { from: '菜谱' }]]) assert.deepEqual(await run(items), answers);
  assert.deepEqual(await run([], { ask: async () => { throw Error('超时'); } }), answers);
  const stop = new AbortController(); await assert.rejects(run([], { signal: stop.signal, ask: async () => { stop.abort(); throw Error('停了'); } }), /停了/);
  const before = asked.length; assert.equal(await run([], { files: files.slice(0, 55) }), answers); assert.equal(await run([], { answers: answers.filter(item => ['', '菜谱', '旧照片'].includes(item.idea)) }).then(all => all.length), 11); assert.equal(asked.length, before, '只有一批、只有一个新名字的不多问');
});

test('一键整理分了几批：同一类只建一个文件夹（#260）', async t => {
  let merges = 0; const wheel = await wheelFor(t, { ask: async ({ prompt, schema }) => {
    if (schema.properties.items.items.properties.from) { merges++; return { by: BY, value: { items: [{ from: '租约', to: '租房合同' }, { from: '租房合同', to: '租房合同' }] } }; }
    const rows = prompt.split('\n').slice(1).map(line => JSON.parse(line)); return { by: BY, value: { items: rows.map(({ id, name }) => ({ id, name, folder: '', sure: true, idea: /^合同/.test(name) ? (rows.length > 40 ? '租房合同' : '租约') : '', reason: '合成' })) } };
  } });
  await Promise.all(Array.from({ length: 70 }, (_, i) => wheel.put(`合同${i}.txt`, `第 ${i} 份`)));
  const said = await wheel.sorting.tidy({ folder: wheel.folder, executor: 'claude' }), [run] = (await wheel.tool.status()).runs;
  assert.equal(merges, 1); assert.match(said.text, /71 个归进 2 个文件夹/); assert.deepEqual(run.created.sort(), ['截屏', '租房合同'].sort()); assert.equal((await fs.readdir(join(wheel.folder, '租房合同'))).length, 70);
});

test('标签：只加减说好的几个，用户自己打的留着；出方案之后改过的不标', async t => {
  const dir = await temp(t); await fs.writeFile(join(dir, 'a.txt'), '甲');
  const tool = await mover(dir); t.after(() => tool.close());
  const { files: [step] } = await listFolder(dir); await tool.setTags('a.txt', ['红色', '绿色']);
  let told; await retag(tool, dir, 'a.txt', step, { add: ['灰色', '红色'], drop: ['绿色', '蓝色'] }, async change => { told = change; });
  assert.deepEqual(told, { added: ['灰色'], dropped: ['绿色'] }); assert.deepEqual((await tool.tags('a.txt')).sort(), ['灰色', '红色'].sort());
  await fs.writeFile(join(dir, 'a.txt'), '改过了，长了一截');
  await assert.rejects(retag(tool, dir, 'a.txt', step, { add: ['黄色'] }, undefined, { fresh: true }), /改过/);
  await fs.rename(join(dir, 'a.txt'), join(dir, 'b.txt')); await fs.writeFile(join(dir, 'a.txt'), '另一个');
  await assert.rejects(retag(tool, dir, 'a.txt', step, { add: ['黄色'] }), /换过/);
});

const sh = promisify(execFile), TAG_KEY = 'com.apple.metadata:_kMDItemUserTags';
/** 2026-12-26 之前的版本用系统接口打标签：名字带颜色号，FinderInfo 里还有一处颜色位。直接按那个样子写，不看这台机器的访达里登记了什么。 */
const tagLikeBefore = async (path, list) => {
  await sh('/usr/bin/xattr', ['-w', TAG_KEY, `<plist version="1.0"><array>${list.map(([name, color]) => `<string>${name}\n${color}</string>`).join('')}</array></plist>`, path]);
  await sh('/usr/bin/xattr', ['-wx', 'com.apple.FinderInfo', `${'00'.repeat(9)}0${(list.at(-1)[1] * 2).toString(16)}${'00'.repeat(22)}`, path]);
};
test('标签带对颜色，别的标签原样留着；页面上的名字和访达里的一样（#262）', { skip: mover !== openMover && '只有 macOS 有访达标签' }, async t => {
  const dir = await temp(t), path = join(dir, 'a.txt'); await fs.writeFile(path, '甲');
  const stored = async () => { const { stdout } = await sh('/usr/bin/xattr', ['-px', TAG_KEY, path]), file = join(dir, 'tags.plist'); await fs.writeFile(file, Buffer.from(stdout.replace(/\s/g, ''), 'hex')); return JSON.parse((await sh('/usr/bin/plutil', ['-convert', 'json', '-o', '-', file])).stdout); };
  await tagLikeBefore(path, [['自己的', 6], ['没颜色的', 0], ['绿色', 2]]);
  const tool = await openMover(dir); t.after(() => tool.close());
  assert.deepEqual(await tool.tags('a.txt'), ['自己的', '没颜色的', '绿色']);
  assert.deepEqual(await tool.setTags('a.txt', ['自己的', '没颜色的', ...Object.values(TAGS), KEEP_TAG]), ['自己的', '没颜色的', ...Object.values(TAGS), KEEP_TAG]);
  assert.deepEqual(await stored(), ['自己的\n6', '没颜色的\n0', '最新版\n2', '旧版重复可清理\n1', '截屏\n4', 'AI 聊天记录\n3', '归类没把握\n5', '保留\n0']);
  assert.deepEqual(await tool.setTags('a.txt', []), []); assert.deepEqual(await stored(), []);
  assert.deepEqual(await tool.setTags('没有这个文件.txt', ['最新版']), []);
  for (const [name, color] of [['绿色', 2], ['灰色', 1], ['最新版', 2]]) { await tagLikeBefore(path, [[name, color]]); assert.deepEqual(await tool.setTags('a.txt', []), [], `以前打的「${name}」去得掉`); }
  await tagLikeBefore(path, [['constructor', 0]]); await tool.setTags('a.txt', ['constructor', '截屏']); assert.deepEqual(await stored(), ['constructor\n0', '截屏\n4']);
});
test('页面认得每一个标签（#262）', () => { assert.deepEqual(Object.keys(TAG_LOOK).sort(), Object.values(TAGS).sort()); assert.deepEqual(Object.keys(TAG_COLORS).sort(), Object.values(TAGS).sort()); });

async function downloadsFor(t, extra = {}) {
  const home = await temp(t), directory = await temp(t), folder = join(home, 'Downloads'), all = words(5, 3000);
  await fs.mkdir(folder); await fs.mkdir(join(folder, '资料')); await fs.mkdir(join(directory, 'organizer'));
  const put = (name, text) => fs.writeFile(join(folder, name), text);
  await put('手册 v1.txt', all.slice(0, 2500)); await put('手册 v2.txt', all); await put('报价.txt', '报价单'); await put('报价 (1).txt', '报价单');
  await put('iShot_2026-01-02_03.04.05.png', '图'); await put('会议.txt', '会议记录'); await put('未命名.txt', '看不懂'); for (const n of [1, 2, 3]) await put(`食谱${n}.txt`, `菜谱 ${n}`);
  await fs.writeFile(join(directory, 'organizer/downloads.json'), JSON.stringify({ folders: [{ name: '资料', holds: '手册和报价' }] }));
  const asked = [], replies = { '手册 v2.txt': ['资料', true], '报价.txt': ['资料', true], '会议.txt': ['资料', false], '未命名.txt': ['', false], '食谱1.txt': ['', false, '菜谱'], '食谱2.txt': ['', false, '菜谱'], '食谱3.txt': ['', false, '菜谱'] };
  const ask = async input => { asked.push(input); return { by: BY, value: { items: input.prompt.split('\n').slice(1).map(line => JSON.parse(line)).map(({ id, name }) => { const [into, sure, idea = ''] = replies[name] || ['', false]; return { id, folder: into, sure, idea, name, reason: '合成' }; }) } }; };
  const make = more => createOrganizer({ directory, home, mover, executor: async () => 'claude', excerpts: (dir, files, options) => readExcerpts(dir, files, { ...options, platform: 'linux' }), now: () => Date.now() + 10 * DAY, ask, ...extra, ...more });
  const tool = make(); t.after(() => tool.close());
  const done = async (job, on = tool) => { let now = await job; while (now.state === 'running') { await new Promise(r => setTimeout(r, 5)); now = on.job(now.id); } if (now.state === 'failed') throw Error(now.error); return now.result; };
  const planned = async (on = tool) => { const scan = await done(on.scan({ folder }), on); const plan = await done(on.plan({ scan: scan.id, executor: 'claude', files: scan.files.filter(one => !one.hold).map(one => one.id) }), on); return { scan, plan, of: from => plan.items.find(item => item.from === from) }; };
  const confirm = (plan, patch = {}) => ({ plan: plan.id, items: startItems(plan.items).map(item => ({ ...item, ...patch[item.from] })).filter(isActive).map(({ id, folder: into, name }) => ({ id, folder: into, name })) });
  const table = async () => JSON.parse(await fs.readFile(join(directory, 'organizer/downloads.json'), 'utf8'));
  return { tool, make, home, directory, folder, asked, done, planned, confirm, table, put };
}

test('「下载」全程：重复和旧版、截屏不发给 AI；点头前不动；归好、标色、文件夹打「保留」；撤销回到原样', async t => {
  const { tool, folder, asked, planned, confirm, table } = await downloadsFor(t), before = await tree(folder);
  assert.equal((await tool.status()).pending, 10);
  const { scan, plan, of } = await planned();
  assert.equal(scan.managed, true); assert.doesNotMatch(JSON.stringify(scan), /"ino"|"version"/, '指纹和比对结果不出服务');
  assert.doesNotMatch(asked[0].prompt, /手册 v1|报价 \(1\)|iShot/); assert.match(asked[0].prompt, /手册 v2/);
  assert.deepEqual(await tree(folder), before, '出方案不动文件');
  assert.deepEqual([of('手册 v1.txt').tags, of('手册 v2.txt').tags, of('报价 (1).txt').clear, of('会议.txt').tags, of('iShot_2026-01-02_03.04.05.png').folder], [['旧版重复可清理'], ['最新版'], true, ['归类没把握'], '截屏']);
  assert.deepEqual(groupItems(startItems(plan.items)).map(group => [group.title, group.items.length]), [['资料', 3], ['截屏', 1], ['建议新建「菜谱」', 3], ['可以清的，标灰留在「下载」', 2], ['没找到合适的地方，先不动', 1]]);
  const run = await tool.apply(confirm(plan));
  assert.deepEqual([run.moved, run.cleared, run.steps.filter(step => step.error)], [6, 2, []]);
  assert.deepEqual(await tree(folder), ['iShot_2026-01-02_03.04.05.png', '会议.txt', '手册 v1.txt', '手册 v2.txt', '报价 (1).txt', '报价.txt', '未命名.txt', '食谱1.txt', '食谱2.txt', '食谱3.txt', '截屏', '资料'].map(name => ({ 'iShot_2026-01-02_03.04.05.png': '截屏/' + name, '会议.txt': '资料/' + name, '手册 v2.txt': '资料/' + name, '报价.txt': '资料/' + name })[name] || name).sort());
  assert.deepEqual(await tagsIn(folder, ['资料/手册 v2.txt', '手册 v1.txt', '报价 (1).txt', '资料/会议.txt', '资料/报价.txt', '截屏/iShot_2026-01-02_03.04.05.png', '资料', '截屏']),
    { '资料/手册 v2.txt': ['最新版'], '手册 v1.txt': ['旧版重复可清理'], '报价 (1).txt': ['旧版重复可清理'], '资料/会议.txt': ['归类没把握'], '资料/报价.txt': [], '截屏/iShot_2026-01-02_03.04.05.png': ['截屏'], 资料: [KEEP_TAG], 截屏: [KEEP_TAG] });
  assert.deepEqual((await table()).folders.map(one => [one.name, Boolean(one.ino)]), [['资料', true], ['截屏', true]]);
  assert.equal((await tool.status()).pending, 0, '看过的、标灰的都不再催');
  const back = await tool.undo(run.id);
  assert.deepEqual(back.steps.filter(step => step.error).map(step => [step.from, step.error]), []); assert.deepEqual([back.canUndo, back.undone, await tree(folder)], [false, 6, before]);
  assert.deepEqual(Object.values(await tagsIn(folder, ['手册 v1.txt', '手册 v2.txt', '会议.txt'])), [[], [], []]);
});

test('改过的归类会记住、不再标黄；灰的给了去处就不标灰；点头新建的进分类表；再来一次不重问', async t => {
  const { tool, folder, asked, planned, confirm, table, put } = await downloadsFor(t), { plan } = await planned();
  const fresh = Object.fromEntries(['食谱1.txt', '食谱2.txt', '食谱3.txt'].map(name => [name, { off: false }]));
  const run = await tool.apply(confirm(plan, { ...fresh, '会议.txt': { folder: '会议纪要' }, '手册 v1.txt': { folder: '资料' } }));
  assert.equal(run.moved, 9);
  assert.deepEqual(await tagsIn(folder, ['会议纪要/会议.txt', '资料/手册 v1.txt']), { '会议纪要/会议.txt': [], '资料/手册 v1.txt': [] });
  const saved = await table();
  assert.deepEqual([saved.folders.map(one => one.name).sort(), saved.learned.map(one => [one.name, one.folder])], [['资料', '截屏', '菜谱', '会议纪要'].sort(), [['会议.txt', '会议纪要']]], '灰色的名字从来不发，也就不当例子记');
  await put('新来的.txt', '新'); const again = await planned();
  assert.deepEqual(Object.fromEntries(again.scan.files.map(one => [one.name, one.hold])), { '新来的.txt': null, '未命名.txt': 'left' }); assert.equal(again.scan.waiting, 1);
  assert.match(asked.at(-1).system, /"会议\.txt" → 会议纪要/); assert.doesNotMatch(asked.at(-1).prompt, /未命名/);
});

test('出了新版：归好的旧版挪回「下载」标灰、去掉绿色；内容不全在新版里的只去绿色；撤销都回去', async t => {
  const { tool, folder, planned, confirm, put } = await downloadsFor(t), all = words(5, 3000);
  await tool.apply(confirm((await planned()).plan)); const before = await tree(folder);
  await put('手册 v3.txt', all + words(6, 500));
  const next = await planned(); assert.deepEqual([next.of('资料/手册 v2.txt').folder, next.of('资料/手册 v2.txt').drop], ['', ['最新版']]);
  await assert.rejects(tool.apply({ plan: next.plan.id, items: [{ id: next.of('资料/手册 v2.txt').id, folder: '截屏', name: '手册 v2.txt' }] }), /对不上/);
  const run = await tool.apply(confirm(next.plan));
  assert.deepEqual(await tagsIn(folder, ['手册 v2.txt', '手册 v3.txt']), { '手册 v2.txt': ['旧版重复可清理'], '手册 v3.txt': ['最新版'] });
  await fs.rename(join(folder, '手册 v2.txt'), join(folder, '..', '废纸篓里.txt')); await tool.scan({ folder });
  assert.equal((await tool.status()).runs[0].canUndo, true); await fs.rename(join(folder, '..', '废纸篓里.txt'), join(folder, '手册 v2.txt'));
  await tool.undo(run.id); assert.deepEqual(await tree(folder), [...before, '手册 v3.txt'].sort()); assert.deepEqual(await tagsIn(folder, ['资料/手册 v2.txt']), { '资料/手册 v2.txt': ['最新版'] });
  await fs.rm(join(folder, '手册 v3.txt')); await put('手册 v4.txt', all.slice(0, 2000) + words(7, 1500));
  const last = await planned(), old = last.of('资料/手册 v2.txt'); assert.deepEqual([old.folder, old.tags, old.drop], ['资料', [], ['最新版']]);
  await tool.apply(confirm(last.plan)); assert.deepEqual(await tagsIn(folder, ['资料/手册 v2.txt', '手册 v4.txt']), { '资料/手册 v2.txt': [], '手册 v4.txt': ['最新版'] });
});

test('动手前要留的那一份没了或改过：不标灰；标过灰又被清走的，撤销照样能收尾', async t => {
  const { tool, folder, planned, confirm } = await downloadsFor(t), { plan } = await planned();
  await fs.rm(join(folder, '手册 v2.txt'));
  const run = await tool.apply(confirm(plan)), step = run.steps.find(one => one.from === '手册 v1.txt');
  assert.deepEqual([step.state, (await tagsIn(folder, ['手册 v1.txt']))['手册 v1.txt']], ['skipped', []]); assert.match(step.error, /要留的那一份/);
  await fs.rm(join(folder, '报价 (1).txt'));
  const back = await tool.undo(run.id); assert.equal(back.canUndo, false); assert.match(back.steps.find(one => one.from === '报价 (1).txt').error, /已经清理掉/);
});

test('挪回来标灰的旧版被清走了：撤销能收尾，写明多半清理掉了', async t => {
  const { tool, folder, planned, confirm, put } = await downloadsFor(t); await tool.apply(confirm((await planned()).plan));
  await put('手册 v3.txt', words(5, 3000) + words(6, 500)); const run = await tool.apply(confirm((await planned()).plan)); await fs.rm(join(folder, '手册 v2.txt'));
  const back = await tool.undo(run.id); assert.deepEqual([back.canUndo, Boolean(back.undoneAt)], [false, true]); assert.match(back.steps.find(one => one.from === '资料/手册 v2.txt').error, /多半已经清理掉/);
});

test('撤销只收回这一次学到的：以前改过的同名归类、自己加的空说明分类都留着', async t => {
  const { tool, planned, confirm, table, put, folder } = await downloadsFor(t); await tool.apply(confirm((await planned()).plan, { '会议.txt': { folder: '会议纪要' } }));
  await tool.table({ folders: [...(await table()).folders, { name: '自己加的', holds: '' }] }); await put('会议.txt', '又一份'); await put('随手.txt', '随手');
  const second = await planned(), run = await tool.apply(confirm(second.plan, { '随手.txt': { folder: '自己加的' } })); assert.ok((await tree(folder)).includes('自己加的'));
  assert.ok((await table()).learned.some(one => one.name === '随手.txt')); await tool.undo(run.id);
  assert.deepEqual((await table()).learned.map(one => [one.name, one.folder]), [['会议.txt', '会议纪要']], '上一次学到的还在');
  assert.ok((await table()).folders.some(one => one.name === '自己加的')); assert.ok(!(await tree(folder)).includes('自己加的'));
});

test('标灰之后又改存过、还在原处的：撤销照实说灰色还在，不当成清掉了', async t => {
  const { tool, folder, planned, confirm } = await downloadsFor(t), run = await tool.apply(confirm((await planned()).plan)), path = join(folder, '手册 v1.txt');
  await fs.writeFile(path + '.新', '改过的'); await fs.rm(path); await fs.rename(path + '.新', path); const tags = await mover(folder); await tags.setTags('手册 v1.txt', ['旧版重复可清理']); await tags.close();
  const back = await tool.undo(run.id); assert.equal(back.canUndo, true); assert.match(back.steps.find(one => one.from === '手册 v1.txt').error, /灰色还在/);
});

test('撤销到一半改名工具停了：不管停在哪一步，文件都不丢，再撤销一次就全部回到原样', async t => {
  let left = Infinity, late = false, broke = 0; // 第 left 步停；late：那一步其实做完了，只是没回话
  const flaky = async folder => { const real = await mover(folder), step = run => async (...input) => {
    if (left > 0) { left--; return run(...input); }
    if (late && left === 0) await run(...input);
    left = -1; broke++; throw Object.assign(Error('系统的改名工具中途停了'), { sent: true });
  }; return { ...real, move: step(real.move), tags: step(real.tags), setTags: step(real.setTags), close: () => real.close() }; };
  const { tool, folder, planned, confirm } = await downloadsFor(t, { mover: flaky }), before = await tree(folder), names = before.filter(name => name !== '资料'); let stops = 0;
  for (const mode of [false, true]) for (let at = Number(mode); ; at += 4) { // 每步都试要四十多秒，隔几步抽一个；2026-12-26 全跑过一遍
    left = Infinity; const run = await tool.apply(confirm((await planned()).plan)); assert.equal(run.moved, 6);
    left = at; late = mode; broke = 0; const first = await tool.undo(run.id), count = (await tree(folder)).filter(name => names.includes(name.split('/').pop())).length;
    left = Infinity; assert.equal(count, names.length, `停在第 ${at} 步：文件一个不少`);
    if (broke) { stops++; if (first.canUndo) await tool.undo(run.id); }
    assert.deepEqual([(await tool.status()).runs[0].canUndo, await tree(folder)], [false, before], `停在第 ${at} 步，再撤销一次`);
    assert.deepEqual(Object.values(await tagsIn(folder, names)).flat(), [], `停在第 ${at} 步：颜色都去掉了`);
    if (!broke) break;
  }
  assert.ok(stops >= 6, `真的停过 ${stops} 次`);
});

test('改标签名字之前整理的（#262）：文件上、记录里是旧名字，或者只有一边改了，都照样认、照样撤得掉', async t => {
  const OLD = { 最新版: '绿色', 旧版重复可清理: '灰色', 截屏: '蓝色', 'AI 聊天记录': '紫色', 归类没把握: '黄色' }, old = tag => OLD[tag] || tag;
  for (const [files, record] of [[true, true], [false, true], [true, false]]) {
    const { tool, make, folder, directory, planned, confirm, put } = await downloadsFor(t), before = await tree(folder), names = before.filter(name => name.endsWith('.txt') || name.endsWith('.png'));
    const run = await tool.apply(confirm((await planned()).plan)), after = Object.entries(await tagsIn(folder, (await tree(folder)).filter(name => /\.(txt|png)$/.test(name)))).filter(([, tags]) => tags.length), file = join(directory, 'organizer', `${run.id}.json`);
    if (mover === openMover) for (const [name, tags] of after) await tagLikeBefore(join(folder, name), tags.map(tag => [files ? old(tag) : tag, TAG_COLORS[tag]]));
    else if (files) { const tags = await mover(folder); for (const [name, list] of after) await tags.setTags(name, list.map(old)); await tags.close(); }
    if (record) { const saved = JSON.parse(await fs.readFile(file, 'utf8')); for (const step of saved.steps) for (const key of ['add', 'drop', 'added', 'dropped']) if (step[key]) step[key] = step[key].map(old); await fs.writeFile(file, JSON.stringify(saved)); }
    const again = make(); t.after(() => again.close()); const [shown] = (await again.status()).runs;
    assert.equal(shown.cleared, 2); assert.deepEqual(shown.steps.find(step => step.from === '手册 v1.txt').tags, ['旧版重复可清理']); assert.ok(groupSteps(shown).some(group => group.title === '标灰留在原处，等清理'));
    await put('新来的.txt', '新的'); const next = await planned(again); await fs.rm(join(folder, '新来的.txt')); assert.equal(next.scan.waiting, 2, '标过灰的不再看一遍'); assert.ok(!next.plan.items.some(item => item.from === '资料/手册 v2.txt'), '已经是最新版的不重复标');
    await put('手册 v3.txt', words(5, 3000) + words(6, 900) + words(7, 900)); const newer = await planned(again), upgraded = await again.apply(confirm(newer.plan));
    assert.equal(upgraded.steps.filter(step => step.error).length, 0); assert.ok(!(await tagsIn(folder, ['资料/手册 v2.txt', '手册 v2.txt'].filter(name => existsSync(join(folder, name)))))['资料/手册 v2.txt']?.includes('最新版'), '又出了新版，旧的不再是最新版');
    assert.equal((await again.undo(upgraded.id)).canUndo, false); await fs.rm(join(folder, '手册 v3.txt'));
    const back = await again.undo(run.id); assert.equal(back.canUndo, false); assert.deepEqual(await tree(folder), before); assert.deepEqual(Object.values(await tagsIn(folder, names)).flat(), [], `文件旧名 ${files}，记录旧名 ${record}`);
  }
});

test('同一份东西只有一个最新版：留在「下载」里的旧绿色也去掉，绿和灰不会同时在', async t => {
  const { tool, folder, planned, confirm, put } = await downloadsFor(t), all = words(8, 3000); await put('攻略 v1.txt', all.slice(0, 2800)); await put('攻略 v2.txt', all);
  await tool.apply(confirm((await planned()).plan)); assert.deepEqual(await tagsIn(folder, ['攻略 v2.txt']), { '攻略 v2.txt': ['最新版'] });
  await put('攻略 v3.txt', all + words(9, 400)); const next = await planned(); assert.deepEqual([next.of('攻略 v2.txt').tags, next.of('攻略 v2.txt').drop, next.of('攻略 v2.txt').folder], [[], ['最新版'], '']);
  await tool.apply(confirm(next.plan)); assert.deepEqual(await tagsIn(folder, ['攻略 v2.txt', '攻略 v3.txt']), { '攻略 v2.txt': [], '攻略 v3.txt': ['最新版'] });
});

test('改过的归类当例子发：截屏、灰色的不记；这次没勾的、分类去掉了的不发；页面能整个关掉', async t => {
  const { tool, folder, asked, planned, confirm, table, put, done } = await downloadsFor(t); await tool.apply(confirm((await planned()).plan, { 'iShot_2026-01-02_03.04.05.png': { folder: '资料' }, '手册 v1.txt': { folder: '资料' }, '会议.txt': { folder: '会议纪要' }, '未命名.txt': { folder: '资料' } }));
  assert.deepEqual((await table()).learned.map(one => one.name).sort(), ['会议.txt', '未命名.txt'].sort());
  await put('会议.txt', '又一份'); await put('新的.txt', '新'); const scan = await done(tool.scan({ folder })), only = scan.files.filter(one => one.name === '新的.txt').map(one => one.id);
  assert.deepEqual(scan.examples.map(one => one.name).sort(), ['会议.txt', '未命名.txt'].sort());
  await done(tool.plan({ scan: scan.id, executor: 'claude', files: only })); assert.doesNotMatch(asked.at(-1).system + asked.at(-1).prompt, /会议\.txt|iShot|手册 v1/); assert.match(asked.at(-1).system, /"未命名\.txt" → 资料/);
  await done(tool.plan({ scan: scan.id, executor: 'claude', files: only, examples: false })); assert.doesNotMatch(asked.at(-1).system, /未命名\.txt/);
});

test('怪名字不挡整份方案；表外的去处、像存密钥的新分类不认；分类表中途坏了照实报；撤销后不当学过', async t => {
  const base = await downloadsFor(t), { folder, planned, confirm, table, put } = base; await put(' 报价: 副本.txt', '报价单');
  const { plan, of } = await planned(); assert.equal(of(' 报价: 副本.txt').clear, true); const run = await base.tool.apply(confirm(plan, { '会议.txt': { folder: '会议纪要' } })); assert.ok(run.steps.find(one => one.from === ' 报价: 副本.txt').tags.includes('旧版重复可清理')); assert.ok((await tree(folder)).includes(' 报价: 副本.txt'));
  await base.tool.undo(run.id); assert.deepEqual([(await table()).learned, (await table()).folders.map(one => one.name)], [[], ['资料']]);
  const other = await downloadsFor(t, { ask: async input => ({ by: BY, value: { items: input.prompt.split('\n').slice(1).map(line => JSON.parse(line)).map(({ id, name }) => ({ id, name, folder: /会议/.test(name) ? '表外' : '', sure: true, idea: /食谱/.test(name) ? '账号密码' : '', reason: '' })) } }) });
  const inner = await other.planned(); assert.deepEqual([inner.of('会议.txt').folder, inner.of('食谱1.txt').folder], ['', '']);
  await assert.rejects(other.tool.apply(other.confirm(inner.plan, { '会议.txt': { folder: '账号密码' } })), /像存密钥/);
  await fs.writeFile(join(other.directory, 'organizer/downloads.json'), '{坏'); const done = await other.tool.apply(other.confirm(inner.plan)); assert.match(done.warning, /文件都整理好了，分类表没更新/); assert.ok(done.moved > 0);
  assert.match((await other.tool.undo(done.id)).warning, /文件都放回去了/);
});

test('刚下载的先不动；分类表坏了不当成空的覆盖掉；中途改的分类表不会被旧的盖掉', async t => {
  const { tool, make, directory, folder, planned, confirm, table, done } = await downloadsFor(t), early = make({ now: Date.now }); t.after(() => early.close());
  assert.equal((await early.status()).pending, 0); assert.ok((await done(early.scan({ folder }), early)).files.every(one => one.hold === 'recent'));
  const { plan } = await planned(); await tool.table({ folders: [{ name: '资料', holds: '改过的说明' }, { name: '发票', holds: '' }] });
  await tool.apply(confirm(plan)); assert.deepEqual((await table()).folders.map(one => [one.name, one.holds]), [['资料', '改过的说明'], ['发票', ''], ['截屏', '']]);
  const file = join(directory, 'organizer/downloads.json'); await fs.writeFile(file, '{坏');
  assert.match((await tool.status()).problem, /坏了/); await assert.rejects(tool.table({ folders: [] }), /坏了/); await assert.rejects(done(tool.scan({ folder })), /坏了/); assert.equal(await fs.readFile(file, 'utf8'), '{坏');
});

test('页面和轮盘：发送前写清哪些不发；整组能勾；分类表能改；攒多了轮盘上提醒', async () => {
  const outdir = join(root, 'test-results/organizer-downloads');
  await build({ absWorkingDir: root, entryPoints: ['src/OrganizerPage.jsx', 'src/tool-wheel.js'], outdir, outExtension: { '.js': '.mjs' }, bundle: true, platform: 'node', format: 'esm', packages: 'external', loader: { '.css': 'empty' }, logLevel: 'silent' });
  const load = name => import(pathToFileURL(join(outdir, name))), { badgeOf, itemsOf, toolState } = await load('tool-wheel.mjs');
  const { DownloadsBrief, FolderTable, PlanGroups, RunRow } = await load('OrganizerPage.mjs'), html = (component, props) => renderToStaticMarkup(React.createElement(component, props));
  const scan = { waiting: 2, files: [{ id: 'f1', name: 'a.txt', excerpt: '甲' }, { id: 'f2', name: '截屏.png', shot: true }, { id: 'f3', name: 'b.txt', clear: true }, { id: 'f4', name: 'c.txt', hold: 'recent' }] };
  const brief = html(DownloadsBrief, { scan, off: new Set(['f4']), who: 'Claude', toggle() {}, toggleAll() {} });
  assert.match(brief, /<strong>1<\/strong> 个发给 Claude.*<strong>1<\/strong> 个截屏.*不发.*<strong>1<\/strong> 个是旧版.*另有 2 个.*最近 7 天下载的 1 个/s);
  const items = startItems([{ id: 'f1', from: 'a.txt', folder: '资料', name: 'a.txt', tags: ['最新版', '归类没把握'], marks: true, reason: '手册', changed: true }, { id: 'f3', from: 'b.txt', folder: '', name: 'b.txt', tags: ['旧版重复可清理'], clear: true, marks: true, reason: '一模一样', changed: true }, { id: 'f5', from: 'd.txt', folder: '菜谱', name: 'd.txt', tags: [], isNew: true, reason: '', changed: true }]);
  assert.deepEqual(items.map(isActive), [true, true, false]); assert.equal(isActive({ from: 'a.txt', folder: ' ', name: 'a.txt', tags: ['归类没把握'], changed: true }), false, '清空去处就没有要做的了');
  const groups = html(PlanGroups, { items, folders: ['资料'], edit() {} });
  assert.match(groups, /资料.*最新版.*没把握.*建议新建「菜谱」.*勾了 0 \/ 1 个.*可以清的，标灰留在「下载」/s);
  assert.match(html(FolderTable, { table: [{ name: '资料', holds: '手册' }], onSave() {} }), /资料.*value="手册".*加一类/s);
  const run = { id: 'r', at: BY.at, folder: '/x', by: null, moved: 3, cleared: 2, undone: 0, unsure: 0, canUndo: true, undoneAt: null, steps: [{ from: 'b.txt', folder: '', name: 'b.txt', state: 'moved', tags: ['旧版重复可清理'] }] };
  assert.match(html(RunRow, { run }), /动了 3 个文件，其中 2 个标了灰.*（旧版重复可清理）/s);
  const ctx = pending => ({ shell: true, data: { organizer: { available: true, downloads: '/合成/下载', pending, runs: [] } } });
  assert.equal(itemsOf('organizer', ctx(42))[0].preview.meta, '攒了 42 个'); assert.equal(toolState('organizer', ctx(42)), '攒了 42 个');
  assert.deepEqual([0, 29, 30, 120].map(n => badgeOf('organizer', ctx(n))), ['', '', '30', '99+']);
});

// ---------- 在工具轮盘上点一下就整理到底（#258）：同一套真整理服务，AI 是替身 ----------

const wheelFor = async (t, extra) => {
  const kit = await downloadsFor(t, extra), { tool } = kit, sent = [], seen = [];
  const request = async (path, data) => {
    sent.push(path.replace(/[a-f0-9-]{36}/, 'ID')); const job = path.match(/jobs\/([a-f0-9-]{36})(\/cancel)?$/);
    return structuredClone(await (job ? tool[job[2] ? 'cancel' : 'job'](job[1]) : path === '/organizer/undo' ? tool.undo(data.run, data) : tool[path.split('/').pop()](data)));
  };
  return { ...kit, sent, seen, sorting: createSorting({ request, changed: state => seen.push(state), every: 5 }) };
};
const until = async check => { for (let i = 0; i < 400 && !check(); i++) await new Promise(done => setTimeout(done, 5)); assert.ok(check(), '等不到'); };

test('轮盘上点一下：读、归类、挪、打标签一次做完，中间不停；建议新建的直接建；结果按文件夹分组；撤销回到原样', async t => {
  const { sorting, folder, tool, sent, seen, table } = await wheelFor(t), before = await tree(folder);
  const done = await sorting.tidy({ folder, executor: 'claude' });
  assert.deepEqual([...new Set(seen.map(state => state.stage))], ['read', 'ask', 'move', '']); assert.ok(seen.some(state => /^已整理 \d+ \/ 9$/.test(state.progress)), '动文件时看得到做到哪了');
  assert.equal(done.bad, false); assert.equal(done.text, '「下载」整理好了：7 个归进 3 个文件夹，2 个标灰等清理。');
  assert.deepEqual(await tree(folder), ['手册 v1.txt', '报价 (1).txt', '未命名.txt', '截屏', '截屏/iShot_2026-01-02_03.04.05.png', '菜谱', '菜谱/食谱1.txt', '菜谱/食谱2.txt', '菜谱/食谱3.txt', '资料', '资料/会议.txt', '资料/手册 v2.txt', '资料/报价.txt'].sort());
  assert.deepEqual((await table()).learned, [], 'AI 归的不当成用户改过的');
  const [run] = (await tool.status()).runs; assert.equal(run.id, done.run); assert.deepEqual([run.created.toSorted(), run.left, run.recent], [['截屏', '菜谱'].toSorted(), ['未命名.txt'], 0]); assert.ok((await table()).folders.some(one => one.name === '菜谱'), '新建的以后也归得进去');
  assert.deepEqual(groupSteps(run).map(group => [group.title, group.steps.length]), [['资料', 3], ['菜谱（新建）', 3], ['截屏（新建）', 1], ['标灰留在原处，等清理', 2], ['没找到合适的地方，留在原处', 1]]);
  const back = await sorting.undo({ run: run.id, folder }); assert.equal(back.text, '已撤销，9 个文件回到原位。'); assert.deepEqual(await tree(folder), before); assert.ok(sent.filter(path => path === '/organizer/jobs/ID').length > 3, '动文件也是先拿编号再问结果');
  assert.deepEqual(groupSteps((await tool.status()).runs[0]).map(group => group.title), ['已放回原处']); assert.equal(sorting.state.stage, '');
});

test('轮盘上停下：还没动文件时能停，服务那边也停，晚到的结果不算；同时只办一件', async t => {
  const hang = async ({ signal }) => { await new Promise((_, no) => signal.addEventListener('abort', () => no(Error('已取消')))); };
  const { sorting, folder, sent } = await wheelFor(t, { ask: hang }), before = await tree(folder), going = sorting.tidy({ folder, executor: 'claude' });
  await until(() => sorting.state.stage === 'ask' && sent.at(-1) === '/organizer/jobs/ID'); await assert.rejects(sorting.tidy({ folder, executor: 'claude' }), /「下载」正在归类，好了会叫你/);
  assert.deepEqual(sortItems(sorting.state).map(one => one.label), ['正在归类', '停下']); assert.equal(sorting.stop(), true); assert.equal(sorting.state.stage, ''); assert.equal(await going, null, '停下的没有结果要说');
  assert.ok(sent.includes('/organizer/jobs/ID/cancel')); assert.ok(!sent.includes('/organizer/apply')); assert.deepEqual(await tree(folder), before); assert.equal(sorting.stop(), false, '没在整理就没有可停的');
  // 刚点就停：编号还没回来，回来以后也要让服务那边停下
  let answer; const calls = [], early = createSorting({ request: async path => { calls.push(path); return path === '/organizer/scan' ? new Promise(done => { answer = done; }) : {}; }, every: 1 }), first = early.tidy({ folder: '/合成/甲', executor: 'claude' });
  await until(() => answer); assert.equal(early.stop(), true); answer({ id: 'j', state: 'running' }); assert.equal(await first, null); assert.deepEqual(calls, ['/organizer/scan', '/organizer/jobs/j/cancel']);
});

test('轮盘上没办成：AI 全没答上来、执行方换了，都说原因、不动文件；没有可整理的也说清楚', async t => {
  const broken = await wheelFor(t, { ask: async () => { throw Error('Claude 没登录'); } }), before = await tree(broken.folder);
  await assert.rejects(broken.sorting.tidy({ folder: broken.folder, executor: 'claude' }), /Claude 没登录/); assert.deepEqual(await tree(broken.folder), before); assert.equal(broken.sorting.state.stage, '');
  await assert.rejects(broken.sorting.tidy({ folder: broken.folder, executor: 'codex' }), /执行方已经换成/);
  // 有一批 AI 没答上来：别的照归，说清楚是没答上来，不写成「没找到合适的地方」；以前留在原处的不再问，也说一声
  const half = await wheelFor(t, { ask: async ({ prompt }) => ({ by: { name: '替身', access: '替身', model: '合成' }, value: { items: [...prompt.matchAll(/"id":"(f\d+)","name":"([^"]+)"/g)].filter(([, , name]) => name !== '报价.txt').map(([, id, name]) => ({ id, name, folder: name.startsWith('会议') ? '资料' : '', sure: true, idea: '', reason: '合成' })) } }) });
  const first = await half.sorting.tidy({ folder: half.folder, executor: 'claude' }), [record] = (await half.tool.status()).runs; assert.equal(record.id, first.run); assert.match(first.text, /1 个 AI 没答上来，下次再问/); assert.deepEqual(record.lost, ['报价.txt']); assert.ok(record.left.includes('未命名.txt') && !record.left.includes('报价.txt')); assert.equal(groupSteps(record).at(-1).title, 'AI 没答上来，下次整理再问');
  await half.put('会议2.txt', '新的会议'); await half.sorting.tidy({ folder: half.folder, executor: 'claude' }); assert.deepEqual(await half.tool.status().then(({ runs: [one] }) => [one.steps.map(step => step.from), one.lost, one.earlier]), [['会议2.txt'], ['报价.txt'], record.left.length + 1], '留在原处只换了颜色的那个也算');
  const fresh = createSorting({ request: async () => ({ id: 's', folder: '/合成/Downloads', filed: 0, folders: [], files: [{ id: 'f1', name: 'a.txt', hold: 'recent' }] }), every: 1 });
  assert.equal((await fresh.tidy({ folder: '/合成/Downloads', executor: 'claude' })).text, '「下载」里没有要整理的文件，最近 7 天下载的 1 个先不动。');
});

test('正在动文件的停不下来，也不会被下一次顶掉；不带 later 的老页面照旧直接拿到结果', async t => {
  const { tool, folder, planned, confirm, done } = await downloadsFor(t), before = await tree(folder), first = tool.apply({ ...confirm((await planned()).plan), later: true });
  assert.equal(first.state, 'running'); assert.throws(() => tool.cancel(first.id), /停不下来/); const run = await done(first); assert.ok(run.moved > 0);
  const back = tool.undo(run.id, { later: true }), again = tool.undo(run.id, { later: true }); assert.equal((await done(back)).undone, run.moved); await done(again).catch(() => {}); assert.deepEqual(await tree(folder), before);
  assert.ok((await tool.apply(confirm((await planned()).plan))).moved > 0);
});

test('轮盘上再整理一次：旧版从分类里挪回来的写明新位置，只换颜色的不算「归进」，提示和记录说的都是真去向', async t => {
  const { sorting, folder, tool, put } = await wheelFor(t), all = words(5, 3000), tidy = () => sorting.tidy({ folder, executor: 'claude' }), latest = async () => groupSteps((await tool.status()).runs[0]);
  await tidy(); await put('手册 v3.txt', all + words(6, 500)); const out = await tidy(), tree1 = await tree(folder);
  assert.ok(tree1.includes('手册 v2.txt') && !tree1.includes('资料/手册 v2.txt')); assert.doesNotMatch(out.text, /归进/); assert.match(out.text, /1 个标灰等清理/);
  const group = (await latest()).find(one => one.title === '旧版，从分类里挪回来标灰，等清理'); assert.deepEqual(group.steps.map(step => [step.from, step.to]), [['资料/手册 v2.txt', '手册 v2.txt']]);
  await tool.undo((await tool.status()).runs[0].id); await fs.rm(join(folder, '手册 v3.txt')); await put('手册 v4.txt', all.slice(0, 2000) + words(7, 1500));
  const where = (await tree(folder)).join(), last = await tidy(); assert.equal((await tree(folder)).join(), where, '这次一个都没挪'); assert.equal(last.text, '「下载」整理好了：2 个改了名字或颜色。');
  assert.deepEqual((await latest()).filter(one => one.key !== 'left').map(one => [one.title, one.steps.map(step => step.from).sort()]), [['留在原处，只改名字或颜色', ['手册 v4.txt', '资料/手册 v2.txt']]]);
});

test('正在动文件：不给再读一份清单；这时候关服务，等它做完照实给结果', async t => {
  const { tool, folder, planned, confirm } = await downloadsFor(t), job = tool.apply({ ...confirm((await planned()).plan), later: true });
  await assert.rejects(tool.scan({ folder }), error => error.status === 409 && /正在整理文件/.test(error.message)); await tool.close();
  const end = tool.job(job.id); assert.deepEqual([end.state, end.result?.moved > 0, end.result?.unsure], ['done', true, 0], '不报成没做完');
});

test('轮盘上停下：归类结果正好在这时候回来，也不往下动文件', async () => {
  let answer; const calls = [], plan = { id: 'p', items: [{ id: 'f1', from: 'a.txt', name: 'a.txt', folder: '甲', changed: true }] };
  const sorting = createSorting({ request: async path => { calls.push(path); return path === '/organizer/scan' ? { id: 's', folder: '/合成/乙', files: [{ id: 'f1', name: 'a.txt' }] } : path === '/organizer/plan' ? new Promise(done => { answer = done; }) : { steps: [] }; }, every: 1 });
  const going = sorting.tidy({ folder: '/合成/乙', executor: 'claude' }); await until(() => answer); answer(plan); assert.equal(sorting.stop(), true); assert.equal(await going, null); assert.deepEqual(calls, ['/organizer/scan', '/organizer/plan']);
});

test('别的文件夹超过 200 个：提示和记录都写明还有多少没看', async t => {
  let into = '资料';
  const { home, wheel } = await downloadsFor(t, { ask: async ({ prompt }) => ({ by: BY, value: { items: [...prompt.matchAll(/"id":"(f\d+)","name":"([^"]+)"/g)].map(([, id, name]) => ({ id, name, folder: id === 'f1' ? into : '', reason: '合成' })) } }) }).then(async kit => {
    const request = async (path, data) => { const job = path.match(/jobs\/([a-f0-9-]{36})$/); return structuredClone(await (job ? kit.tool.job(job[1]) : kit.tool[path.split('/').pop()](data))); };
    return { ...kit, wheel: { tool: kit.tool, sorting: createSorting({ request, every: 5 }) } };
  }), folder = join(home, '合成文件夹');
  await fs.mkdir(folder); await Promise.all(Array.from({ length: 203 }, (_, i) => fs.writeFile(join(folder, `文件${i}.txt`), '内容')));
  assert.equal((await wheel.sorting.tidy({ folder, executor: 'claude' })).text, '「合成文件夹」整理好了：1 个归进 1 个文件夹，一次最多 200 个，还有 3 个没看。'); assert.equal((await wheel.tool.status()).runs[0].over, 3);
  into = ''; assert.equal((await wheel.sorting.tidy({ folder, executor: 'claude' })).text, '「合成文件夹」看完了，没有要动的文件，一次最多 200 个，还有 2 个没看。');
});
