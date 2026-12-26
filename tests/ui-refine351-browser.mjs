// 现有每一页：正文不小于 11px、没有横向溢出、最多一个橙色主按钮且主按钮带橙光；首页留白、旧项目页空槽高度、收藏分组标签横滑渐隐；四种手机宽度的 axe。
// 原脚本还核对协作看板、夜巡、日历、AI HOT、收件箱、历史等页面，这些页面已删除（旧地址会回到首页），不再核对；读取失败提示见 ui-refine358-browser.mjs。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PAGES } from '../src/pages.js';
import { collectionFixture, syntheticNote } from './collection-fixture.mjs';
import { fixture183, routes183, stamp183 } from './projects-v16-fixture.mjs';
import { spaceFixture } from './projects-space-fixture.mjs';

const out = process.env.GUIJI_TEST_RESULTS || 'test-results/ui-refine351';
await mkdir(out, { recursive: true });
const browser = await chromium.launch(), records = [], errors = [];
const disk = { installed: true, state: 'fresh', availableBytes: 128e9, totalBytes: 512e9, level: 'ok', updatedAt: stamp183, panelOpen: false };

async function open(app, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce' });
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/disk-slim', r => r.fulfill({ json: disk }));
  return page;
}
// 打开一页，等标题出现、读取点阵退场、字体就位，再量。
async function visit(page, app, route) {
  await page.goto(app.url + '/#' + route); await page.locator(`main.page-${route} h1`).first().waitFor();
  if (route === 'projects') await page.locator('#ps-screen').waitFor(); // 卡带先画、读档屏后到，等读档屏出来再量
  await page.waitForFunction(() => !document.querySelector('main .reading') && document.fonts.status === 'loaded');
}
async function metrics(page, name) {
  const result = await page.evaluate(() => {
    const tiny = [];
    let texts = 0;
    for (const e of document.querySelectorAll('main *,header *,nav *,aside *')) {
      const b = e.getBoundingClientRect();
      if (!b.width || !b.height || e.closest('svg,.sr-only') || !e.checkVisibility({ checkOpacity: true })) continue;
      if (![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
      const size = parseFloat(getComputedStyle(e).fontSize);
      // 图标旁的零字号文本没有可见字形，不计。
      if (size === 0) continue;
      texts++;
      if (size < 11) tiny.push({ tag: e.tagName, class: e.className, text: e.textContent.trim().slice(0, 70), size });
    }
    const primary = [...document.querySelectorAll('main .button:not(.secondary),main .collection-primary,main .hx-go')].filter(e => e.checkVisibility({ checkOpacity: true })).map(e => {
      const s = getComputedStyle(e);
      return { label: e.textContent.trim(), fill: s.backgroundImage + s.backgroundColor, shadow: s.boxShadow, disabled: e.disabled };
    });
    return { width: innerWidth, overflow: document.documentElement.scrollWidth - innerWidth, texts, tiny, primary };
  });
  records.push({ name, ...result });
  const where = `${name}@${result.width}`;
  assert.ok(result.texts > 5, where + ' 页面有内容');
  // Agent、规则两页 11-08 起重做，只按电脑宽度排版，窄屏现在会溢出。Agent 页 390 宽原来就在这里核对，断言移到 cockpit-narrow-browser.mjs 留红；规则页是后加的，记在 narrow-fit-browser.mjs。
  if (result.width > 760 || !['agents', 'rules'].includes(name)) assert.equal(result.overflow, 0, where + ' 页面横向溢出');
  assert.deepEqual(result.tiny, [], where + ' 有小于 11px 的文字');
  const orange = value => /rgb\(255, (?:1[2-9]\d|2[0-4]\d), (?:\d{1,2}|1[0-2]\d)\)/.test(value);
  assert.ok(result.primary.filter(p => orange(p.fill)).length <= 1, where + ' 最多一个橙色主按钮：' + JSON.stringify(result.primary));
  for (const p of result.primary.filter(p => !p.disabled)) {
    assert.ok(orange(p.fill), where + ' 主按钮是橙色：' + p.label);
    assert.notEqual(p.shadow, 'none', where + ' 主按钮带橙光：' + p.label);
  }
}
// 首页：同行两块等高；块内相邻文字之间不留大片空白，标题（含 2026-10-26 加的「今天 +N」）到第一行内容不超过 32px。
async function homeSpace(page, name) {
  const cards = await page.locator('.hx-mod').evaluateAll(nodes => nodes.map(card => {
    const body = card.querySelector('.hx-module-body'), spans = [];
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode, parent = node.parentElement;
      if (!node.textContent.trim() || parent.closest('svg,.sr-only') || !parent.checkVisibility({ checkOpacity: true })) continue;
      const range = document.createRange(); range.selectNodeContents(node);
      for (const r of range.getClientRects()) if (r.height && r.width) spans.push([r.top, r.bottom]);
    }
    spans.sort((a, b) => a[0] - b[0]);
    let bottom = body.getBoundingClientRect().top, gap = 0;
    for (const [top, end] of spans) { gap = Math.max(gap, top - bottom); bottom = Math.max(bottom, end); }
    const head = card.querySelector('header').getBoundingClientRect().bottom, today = card.querySelector('.hx-today')?.getBoundingClientRect();
    return { id: card.className, height: card.getBoundingClientRect().height, maxBlank: gap, todayGap: today ? today.top - head : 0, headGap: (spans[0]?.[0] ?? bottom) - (today ? today.bottom : head) };
  }));
  records.push({ name, cards });
  assert.equal(cards.length, 4);
  assert.ok(Math.abs(cards[0].height - cards[2].height) < 1 && Math.abs(cards[1].height - cards[3].height) < 1, name + ' 同行两块等高：' + JSON.stringify(cards));
  assert.ok(cards.every(c => c.maxBlank <= 120 && c.headGap <= 32 && c.todayGap <= 32), name + ' 首页空白：' + JSON.stringify(cards));
}
async function axe(page, name) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  assert.deepEqual(result.violations.map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) })), [], name + ' axe');
}
const shot = (page, name) => page.screenshot({ path: join(out, `${name}-${page.viewportSize().width}.png`), fullPage: true });
const SLOT_ROW = 44 + 12 + 11 + 2;
const slots = page => page.locator('.pj-tabs > *,.pj-vacant').evaluateAll(nodes => nodes.map(n => ({ empty: n.classList.contains('pj-vacant'), height: n.getBoundingClientRect().height })));

try {
  // 项目空间要有名册才有卡带，用另一套合成环境；名册读不到时的窄屏溢出记在 narrow-fit-browser.mjs。
  const collection = await collectionFixture(), space = await spaceFixture({ staticRoot: process.env.WORKBENCH_TEST_STATIC_ROOT || join(import.meta.dirname, '../dist') });
  const host = id => id === 'projects' ? space : collection;
  try {
    for (let i = 1; i <= 5; i++) await collection.importNote(syntheticNote(i));
    const desk = await collection.api('/desk-workspace'), groups = [1, 2, 3, 4, 5].map(i => ({ id: 'refine-' + i, name: '合成分组 ' + i, kind: 'custom' }));
    await collection.api('/desk-workspace', { workspace: { ...desk, groups, noteGroupMap: Object.fromEntries(groups.map((g, i) => [syntheticNote(i + 1).id, g.id])) }, expectedRevision: desk.revision }, 'PUT');
    for (const width of [1440, 1280, 390]) {
      const p = await open(collection, width);
      for (const { id } of PAGES) {
        await visit(p, host(id), id); await metrics(p, id); await shot(p, id);
        if (id === 'home' && width === 1440) await homeSpace(p, 'home');
        // #24：分组标签只排一行，放不下在轨道里横滑，右缘渐隐。
        if (id === 'learning' && width === 390) {
          await p.locator('.collection-filter button').filter({ hasText: '合成分组 5' }).waitFor();
          const rail = await p.locator('.collection-filter').evaluate(track => { const row = track.querySelector('.filter-tabs-row'); return { overflow: row.scrollWidth > row.clientWidth + 1, fade: track.dataset.right, mask: getComputedStyle(row).maskImage }; });
          assert.ok(rail.overflow, '收藏分组标签应放不下'); assert.equal(rail.fade, 'true'); assert.match(rail.mask, /linear-gradient/);
          await p.locator('.collection-filter .filter-tabs-row').evaluate(row => { row.scrollLeft = row.scrollWidth; });
          await p.waitForFunction(() => { const track = document.querySelector('.collection-filter'); return track.dataset.right !== 'true' && track.dataset.left === 'true'; });
          const last = p.locator('.collection-filter .filter-tabs-row button').last(); await last.focus();
          assert.equal(await last.evaluate(e => e === document.activeElement), true);
        }
      }
      await p.context().close();
    }
    for (const width of [320, 375, 393, 430]) {
      const p = await open(collection, width);
      for (const id of ['home', 'projects', 'settings', 'prompts', 'diskslim']) { await visit(p, host(id), id); await metrics(p, id); await axe(p, `${id}@${width}`); }
      await p.context().close();
    }
  } finally { await collection.close(); await space.close(); }
  // 旧项目页（?projects-v16）：三个在推进的项目与一个都没有时的空槽。
  const projects = await fixture183(), none = await fixture183({ noactive: true });
  try {
    for (const width of [1440, 390]) {
      const p = await open(projects, width); await routes183(p, projects); await p.goto(projects.url + '/?projects-v16#projects'); await p.locator('.pj-screen').waitFor();
      const full = await slots(p); await metrics(p, 'projects-v16-full'); await shot(p, 'projects-v16-full');
      assert.equal(full.filter(s => !s.empty).length, 3);
      await p.context().close();
      const e = await open(none, width); await routes183(e, none); await e.goto(none.url + '/?projects-v16#projects'); await e.locator('.pj-vacant').waitFor();
      const [vacant, ...rest] = await slots(e); await metrics(e, 'projects-v16-empty'); await shot(e, 'projects-v16-empty');
      assert.ok(vacant.empty && rest.length === 0, '没有在推进的项目时只留一个空槽');
      // 2026-10-24 改成卡带槽（fb1a665）后，存档本身只剩一行高，「不超过存档一半」不再成立。空槽现在也是一行：44px 加号格 + 上下内边距 12 + 11 + 边框 2 = 69px，
      // 依据是 src/projects-v16.css 的 .pj-cart / .pj-vacant .plus，以及 docs/design/ui-v17/SYSTEM-BRIEF.md「空槽的高度跟随内容，不跟随满载时的高度」。
      assert.ok(vacant.height >= 44 && vacant.height <= SLOT_ROW + 1, `空槽只占一行（${SLOT_ROW}px）：${JSON.stringify({ vacant, full })}`);
      assert.match(await e.locator('.pj-vacant small').innerText(), /从库里挑一盘开新档|先登记项目/, '空槽写明下一步');
      records.push({ name: 'projects-v16-slots', width, full, vacant });
      await e.context().close();
    }
  } finally { await projects.close(); await none.close(); }
  assert.deepEqual(errors, []);
  console.log(`PASS ${PAGES.length} 个页面：字号、溢出、橙色主按钮；首页留白；收藏标签横滑渐隐；旧项目页空槽；四种手机宽度 axe`);
} finally { await writeFile(join(out, 'metrics.json'), JSON.stringify({ records, errors }, null, 2)); await browser.close(); }
