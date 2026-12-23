// 读取失败提示：首页收藏与磁盘、磁盘清理页、项目空间（含 ?projects-v16 旧页）共用同一套说法。
// 核对：不照搬接口的「操作结果未确认」；留着旧内容时才说「下面是上次内容」；1440 宽不超过两行；首页没有大片空白；axe；点「重试」后恢复。
// 原脚本还核对首页日历与待办、收件箱、协作看板和夜巡空槽，这些界面已删除，不再核对。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixture183, routes183, stamp183 } from './projects-v16-fixture.mjs';
import { syntheticNote } from './collection-fixture.mjs';

const out = process.env.GUIJI_TEST_RESULTS || 'test-results/ui-refine358';
await mkdir(out, { recursive: true });
const browser = await chromium.launch(), records = [], errors = [];
const readError = '本地服务连接中断。操作结果未确认，请保留当前内容，重新连接后核对。';
const disk = { installed:true, state:'fresh', availableBytes:128e9, totalBytes:512e9, level:'ok', updatedAt:stamp183, panelOpen:false };
const space = { at:stamp183, items:[], totals:{ projects:0, issues:0, skillCalls:0 }, roster:{ state:'ok' } };
const sources = {
  collection: ['**/api/collection/notes', { notes:[1,2,3].map(i => syntheticNote(i)), revision:1, lastImportedAt:stamp183 }],
  disk: ['**/api/disk-slim', disk],
  space: ['**/api/projects-space**', space],
};
const focus = page => page.evaluate(() => window.dispatchEvent(new Event('focus')));

async function open(app, width) {
  const context = await browser.newContext({ viewport:{ width, height:900 }, timezoneId:'Asia/Shanghai', reducedMotion:'reduce' });
  const page = await context.newPage(), failed = new Set(); page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  await routes183(page, app);
  for (const [name, [url, json]] of Object.entries(sources))
    await page.route(url, r => failed.has(name) ? r.fulfill({ status:503, json:{ error:readError } }) : r.fulfill({ json }));
  for (const name of ['inspect', 'activity'])
    await page.route('**/api/project-status/' + name, r => failed.has(name) ? r.fulfill({ status:503, json:{ error:readError } }) : r.fallback());
  return { page, failed };
}

async function errorState(page, name, selector, retained) {
  const alerts = page.locator(selector + ' .source-read-error');
  await alerts.first().waitFor();
  const width = page.viewportSize().width;
  const state = await alerts.evaluateAll(nodes => nodes.map(e => {
    const range = document.createRange(); range.selectNodeContents(e.querySelector('span'));
    return { text:e.innerText, lines:new Set([...range.getClientRects()].filter(r => r.width && r.height).map(r => Math.round(r.top))).size };
  }));
  assert.equal(state.length, 1, `${name}@${width} 同一来源只提示一次`);
  const [{ text, lines }] = state;
  assert.ok(!/操作结果未确认|请保留当前内容|。。/.test(text), `${name}@${width} 读取失败不用写入失败的说法：${text}`);
  assert.equal(text.includes('下面是上次内容'), retained, `${name}@${width} 只有留着旧内容才说「上次内容」：${text}`);
  if (width === 1440) assert.ok(lines <= 2, `${name} 提示不超过两行`);
  // 用 axe 的全部规则，不只 WCAG A/AA。只放行两处标题跳级，别的都算失败：机架的 h4 原来就放行（合成数据变了，从第三个机架变成第一个）；存档标题 h3 是 fb1a665 去掉「在推进」那个 h2 后新出现的，在 projects-heading-browser.mjs 留红。
  const HEADINGS = selector === '.projects-v16' ? ['h3', '.pj-rack:nth-child(1) > h4'] : [];
  const axe = await new AxeBuilder({ page }).include(selector).analyze();
  const found = axe.violations.map(v => ({ id:v.id, nodes:v.nodes.map(n => n.target.join(' ')).filter(t => v.id !== 'heading-order' || !HEADINGS.includes(t)) }));
  assert.deepEqual(found.filter(v => v.nodes.length), [], `${name}@${width} axe`);
  records.push({ name, width, text, lines });
  await page.screenshot({ path:join(out, `${name}-${width}.png`), fullPage:true });
}

// 首页一块里相邻文字之间的最大空白，以及标题（含「今天 +N」）到第一行内容的距离。
async function homeBlank(page, name) {
  const cards = await page.locator('.hx-mod').evaluateAll(nodes => nodes.map(card => {
    const body = card.querySelector('.hx-module-body'), spans = [];
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode, parent = node.parentElement;
      if (!node.textContent.trim() || parent.closest('svg,.sr-only') || !parent.checkVisibility({ checkOpacity:true })) continue;
      const range = document.createRange(); range.selectNodeContents(node);
      for (const r of range.getClientRects()) if (r.width && r.height) spans.push([r.top, r.bottom]);
    }
    spans.sort((a, b) => a[0] - b[0]);
    let bottom = body.getBoundingClientRect().top, gap = 0;
    for (const [top, end] of spans) { gap = Math.max(gap, top - bottom); bottom = Math.max(bottom, end); }
    const head = (card.querySelector('.hx-today') || card.querySelector('header')).getBoundingClientRect().bottom;
    return { id:card.className, maxBlank:gap, headGap:(spans[0]?.[0] ?? bottom) - head };
  }));
  records.push({ name, cards });
  assert.ok(cards.length === 4 && cards.every(c => c.maxBlank <= 120 && c.headGap <= 32), `${name} 首页空白：${JSON.stringify(cards)}`);
}
async function retry(page, selector) {
  await page.locator(selector + ' .source-read-error').getByRole('button', { name:'重试', exact:true }).click();
  await page.locator(selector + ' .source-read-error').waitFor({ state:'detached' });
}

const app = await fixture183();
try {
  for (const width of [1440, 390]) {
    const { page, failed } = await open(app, width);
    // 首页：两块来源从一开始就读不到，再到读到过又失败。
    for (const retained of [false, true]) {
      if (retained) { failed.add('collection'); failed.add('disk'); await focus(page); }
      else { failed.add('collection'); failed.add('disk'); await page.goto(app.url + '/#home'); }
      for (const [name, selector, content, count] of [['收藏','.hx-mod-b','.hx-pick',3],['磁盘','.hx-mod-d','.dk-line',1]]) {
        await errorState(page, `home-${name}-${retained ? 'retained' : 'initial'}`, selector, retained);
        assert.equal(await page.locator(selector + ' ' + content).count(), retained ? count : 0, `${name} 旧内容${retained ? '仍在' : '不存在时不冒充'}`);
      }
      if (width === 1440) await homeBlank(page, `home-${retained ? 'retained' : 'initial'}`);
      failed.clear();
      for (const [selector, content, count] of [['.hx-mod-b','.hx-pick',3],['.hx-mod-d','.dk-line',1]]) {
        await retry(page, selector);
        await page.locator(selector + ' ' + content).first().waitFor();
        assert.equal(await page.locator(selector + ' ' + content).count(), count, '重试后内容恢复');
      }
    }
    // 磁盘清理页。
    await page.goto(app.url + '/#diskslim'); await page.locator('.dk-big').waitFor();
    failed.add('disk'); await page.getByRole('button', { name:'重新读取', exact:true }).click();
    await errorState(page, 'diskslim-retained', '.dk-card', true);
    assert.equal(await page.locator('.dk-big').count(), 1);
    failed.clear(); await retry(page, '.dk-card');
    // 项目空间整页隐藏，直接输入地址仍能打开。
    await page.goto(app.url + '/#projects'); await page.locator('.projects-space').getByRole('button', { name:'刷新', exact:true }).waitFor();
    await page.waitForFunction(() => !document.querySelector('.projects-space .ibtn[aria-label="刷新"]').disabled);
    failed.add('space'); await page.locator('.projects-space').getByRole('button', { name:'刷新', exact:true }).click();
    await errorState(page, 'projects-retained', '.projects-space', true);
    failed.clear(); await retry(page, '.projects-space');
    // 旧项目页：状态读取失败保留存档；读不到 CURRENT 时，本机活动失败不能说「下面是上次内容」。
    await page.goto(app.url + '/?projects-v16#projects'); await page.locator('.pj-screen').waitFor();
    const refresh = page.locator('.projects-v16').getByRole('button', { name:'刷新', exact:true });
    failed.add('inspect'); await refresh.click();
    await errorState(page, 'projects-v16-retained', '.projects-v16', true);
    assert.equal(await page.locator('.pj-screen').count(), 1);
    failed.clear(); await retry(page, '.projects-v16');
    await page.route('**/api/project-status/inspect', r => r.fulfill({ json:{ at:new Date().toISOString(), items:app.data.items.map(item => ({ ...item, current:{ state:'absent' } })) } }));
    await refresh.click(); await page.locator('.pj-screen').getByText('文件不存在', { exact:true }).first().waitFor();
    failed.add('activity'); await refresh.click();
    await errorState(page, 'projects-v16-activity-hidden', '.projects-v16', false);
    assert.equal(await page.locator('.pj-screen .c30 i:not(.unk)').count(), 0, '读不到 CURRENT 时不显示活动格');
    failed.clear(); await retry(page, '.projects-v16');
    await page.context().close();
  }
  assert.deepEqual(errors, []);
  console.log(`PASS 读取失败提示 ${records.length} 处：说法、是否保留旧内容、行数、首页空白、axe、重试恢复`);
} finally {
  await writeFile(join(out, 'records.json'), JSON.stringify({ records, errors }, null, 2));
  await browser.close(); await app.close();
}
