// 资产卡片的三项操作：置顶、删除、带字复制常驻且互不遮挡，复制直接写剪贴板并计次，剪贴板拒绝时不计。
// 交付链接只剩旧版 ZIP 设计 Skill 在用（#93）；带 ZIP 包的旧 Skill 资产只读，没有复制入口（DECIDED 2026-11-20）。
// 资产仓库不进导航（DECIDED 2026-12-17），直接输入地址打开；不在网格里的资产从首页「资产仓库」列表打开详情。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { unzipSync, strFromU8 } from 'fflate';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fixture } from './fixture.mjs';
import { seed, makeAsset, current } from '../src/store.js';
import { createScroll, addEntry, deleteEntry } from '../src/scrolls.js';
import { axe } from './ui-v14-checks.mjs';

const output = resolve(process.env.ASSETS_ACTIONS_RESULTS || 'test-results/assets-actions');
const captureOnly = process.env.ASSETS_ACTIONS_CAPTURE_ONLY === '1';
await mkdir(output, { recursive: true });
const app = await fixture();
const prompt = makeAsset({ type: 'Prompt', title: '复制提示词', content: '提示词第一行\n第二行' });
const rule = makeAsset({ type: 'Rule', title: '复制规则', content: '# 规则\n先核对' });
const flow = makeAsset({ type: 'Workflow', title: '复制工作流', content: '# 流程\n执行步骤' });
const skillBody = '---\nname: copy-test\ndescription: 合成完整包\n---\n# 技能\n读取 references/check.md。';
const skill = makeAsset({ type: 'Skill', title: '复制完整技能', content: skillBody, files: [
  { path: 'SKILL.md', data: skillBody, text: true },
  { path: 'references/check.md', data: '# 依赖\n完整保留', text: true },
  { path: 'sample.bin', data: new Uint8Array([1,2,3]), text: false },
] });
// 旧版 ZIP 设计 Skill：同样的完整包，仍走本机交付链接。
const legacy = makeAsset({ type: 'Design', title: '复制旧海报包', files: structuredClone(current(skill).files), design: { kind: 'skill' } });
const mcp = makeAsset({ type: 'MCP', title: 'copy_test', mcpConfig: { schema: 1, transport: 'streamable-http', serverId: 'copy_test', origin: 'https://example.com', path: '/mcp', credentialEnvVar: 'COPY_TEST_TOKEN' } });
// 规则、工作流、MCP、焚决只保留数据，用来断言它们不在资产仓库出现。
const design = makeAsset({ type: 'Design', title: '复制设计稿', content: '16 色像素风封面', design: { kind: 'prompt' } });
// 首页列表只放 5 份（先按次数、再按更新时间）：让旧 Skill 比同样没用过的几份新，保证能从首页打开。
for (const a of [rule, flow, mcp]) a.createdAt = a.versions[0].at = new Date(Date.now() - 60000).toISOString();
let { scrolls, scroll } = createScroll([], '复制焚决卷');
const first = addEntry(scrolls, scroll.id, '第一条全文\n换行保留'); scrolls = first.scrolls;
const second = addEntry(scrolls, scroll.id, '第二条全文'); scrolls = second.scrolls;
const deleted = addEntry(scrolls, scroll.id, '已经删除，不应复制');
scrolls = deleteEntry(deleted.scrolls, scroll.id, deleted.entry.id);
const empty = createScroll(scrolls, '空卷'); scrolls = empty.scrolls;
await app.repository.write({ ...seed(), assets: [prompt, rule, flow, skill, mcp, design, legacy], scrolls }, { initialize: true });
const browser = await chromium.launch();
const errors = [], results = [];
const button = (page, name) => page.getByRole('button', { name, exact: true });
const assetCard = (page, name) => page.locator('.asset-card').filter({ has: button(page, name) });
// Prompt、Design 各取有代表性的卡；其余类型只保留数据，列入 hiddenCards 断言不在任何一页出现。
const namedCards = [['查看 复制提示词', 'Prompt', '复制全文'], ['查看 复制设计稿', 'Design', '复制全文'], ['查看 复制旧海报包', 'Design', '复制生图提示词']];
const hiddenCards = ['查看 复制完整技能', '查看 复制规则', '查看 复制工作流', '查看 copy_test', '打开卷 复制焚决卷', '打开卷 空卷'];
const ALL_TABS = ['Prompt', 'Design', 'Skill'];
const typeTab = (page, name) => page.getByRole('group', { name: '资产类型', exact: true }).getByRole('button', { name: new RegExp('^' + name) });
const assetDetail = page => page.getByRole('dialog', { name: '资产详情', exact: true });
// 旧 Skill 不在资产仓库网格里，从首页「资产仓库」列表打开。
async function openFromHome(page, title) {
  await page.goto(app.url + '/#home');
  await button(page, '打开资产：' + title).click();
  await assetDetail(page).getByRole('region', { name: '使用记录与反馈' }).waitFor();
}
async function openLegacy(page) {
  await typeTab(page, 'Design').click();
  await button(page, '查看 复制旧海报包').click();
  await assetDetail(page).getByRole('region', { name: 'Skill 本机交付' }).waitFor();
}
async function closeDetail(page) {
  await assetDetail(page).getByRole('button', { name: '关闭', exact: true }).click();
  await assetDetail(page).waitFor({ state: 'hidden' });
}
const detailUses = (page, n) => page.waitForFunction(n => new RegExp('^已使用' + n + '次').test(document.querySelector('[data-testid="usage-count"]')?.innerText.replace(/\s/g, '') || ''), n);
const api = (page, path) => page.evaluate(async path => {
  const { token } = await (await fetch('/api/session', { headers: { 'X-Workbench-Client': '1' } })).json();
  const response = await fetch('/api' + path, { headers: { 'X-Workbench-Token': token } });
  if (!response.ok) throw new Error('合成公开回读失败：' + response.status);
  return response.json();
}, path);

try {
  for (const width of [1440, 390, 320, 375, 393, 430]) {
    const context = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(app.url + '/#assets');
    await button(page, namedCards[0][0]).waitFor();
    const layout = '网格';
    assert.equal(await page.getByRole('group', { name: '视图模式', exact: true }).count(), 0, '资产仓库只保留网格');
    assert.equal(await page.locator('.asset-grid.list-layout').count(), 0, '不进入列表布局');
    // 页签只有三个，默认选中 Prompt。
    assert.deepEqual((await page.getByRole('group', { name: '资产类型', exact: true }).getByRole('button').allInnerTexts()).map(t => t.replace(/\s+\d+$/, '').trim()), ['Prompt', 'Design', 'Skill'], width + '只剩三页');
    assert.equal(await typeTab(page, 'Prompt').getAttribute('aria-pressed'), 'true', width + '默认 Prompt');
    await page.locator('.page-heading h1').click();
    for (const [name, tab, copyLabel] of namedCards) {
      await typeTab(page, tab).click();
      const card = assetCard(page, name);
      await card.scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      // 右上置顶、删除（30×30）和底部带字复制，三项常驻，不用悬停。
      const controls = card.locator('.pin-button,.asset-delete,.asset-copy-labeled');
      if (!captureOnly) {
        assert.equal(await controls.count(), 3, name + '提供三个操作');
        assert.equal(await card.locator('.asset-copy').count(), 0, name + '旧的图标式复制按钮已去掉');
        const styles = await controls.evaluateAll(els => els.map(el => ({ cls: el.className.split(' ')[0], width: el.offsetWidth, height: el.offsetHeight, opacity: getComputedStyle(el).opacity, icon: el.querySelector('svg').getBoundingClientRect().width })));
        assert.deepEqual(styles.map(({ width, ...rest }) => rest.cls === 'asset-copy-labeled' ? rest : { ...rest, width }), [
          { cls: 'pin-button', width: 30, height: 30, opacity: '1', icon: 14 },
          { cls: 'asset-delete', width: 30, height: 30, opacity: '1', icon: 14 },
          { cls: 'asset-copy-labeled', height: 36, opacity: '1', icon: 14 },
        ], name + '默认常驻显示');
        assert.equal(await card.locator('.asset-copy-labeled').innerText(), copyLabel, name + '复制按钮带字');
        await card.hover();
        assert.deepEqual(await controls.evaluateAll(els => els.map(el => getComputedStyle(el).opacity)), ['1', '1', '1'], name + '悬停显示全部操作');
        // 置顶与删除并排（间距 6px），三项不越界、不互相重叠，也不遮住状态标识、使用次数、分类标签和标题。
        const geometry = await card.evaluate(el => {
          const rect = e => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
          const pin = rect(el.querySelector('.pin-button')), remove = rect(el.querySelector('.asset-delete'));
          const actions = Array.from(el.querySelectorAll('.pin-button,.asset-delete,.asset-copy-labeled')).map(rect);
          const marks = Array.from(el.querySelectorAll('.ac2-badge,.ac2-uses,.ac2-cat,h3')).map(rect);
          const overlaps = (a,b) => Math.min(a.right,b.right) > Math.max(a.left,b.left) && Math.min(a.bottom,b.bottom) > Math.max(a.top,b.top);
          return { adjacent: Math.abs(pin.top - remove.top) < 1 && Math.abs(remove.left - pin.right - 6) < 1, overflow: document.documentElement.scrollWidth > innerWidth, outside: actions.some(r => r.left < 0 || r.right > innerWidth), overlaps: actions.some((r,i) => actions.slice(i+1).some(s => overlaps(r,s))), codeBlocked: actions.some(r => marks.some(m => overlaps(r,m))) };
        });
        assert.deepEqual(geometry, { adjacent: true, overflow: false, outside: false, overlaps: false, codeBlocked: false }, width + layout + name);
        await page.mouse.move(0, 0);
        await card.locator('.asset-copy-labeled').focus();
        assert.deepEqual(await controls.evaluateAll(els => els.map(el => getComputedStyle(el).opacity)), ['1', '1', '1'], '键盘聚焦显示三项操作');
        await page.locator('.page-heading h1').click();
      }
    }
    // 规则、工作流、MCP、焚决和旧 Skill 资产不在任何一页出现。
    if (!captureOnly) for (const tab of ALL_TABS) {
      await typeTab(page, tab).click();
      for (const name of hiddenCards) assert.equal(await button(page, name).count(), 0, width + tab + '页不应出现' + name);
    }
    await typeTab(page, 'Prompt').click();
    await page.locator('.page-heading h1').click();
    await page.mouse.move(0, 0);
    await page.screenshot({ path: join(output, `default-grid-${width}.png`), fullPage: true });
    await assetCard(page, namedCards[0][0]).hover();
    await page.screenshot({ path: join(output, `hover-grid-${width}.png`), fullPage: true });
    if (!captureOnly) await axe(page, width + layout + '三操作');
    await context.close(); results.push({ width, layouts: 1, cards: namedCards.length });
  }
  if (!captureOnly) {
    const touchContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const touch = await touchContext.newPage();
    await touch.goto(app.url + '/#assets'); await button(touch, namedCards[0][0]).waitFor();
    assert.equal(await touch.evaluate(() => matchMedia('(hover: none)').matches), true);
    assert.deepEqual(await assetCard(touch, namedCards[0][0]).locator('.asset-copy-labeled,.asset-delete,.pin-button').evaluateAll(els => els.map(el => getComputedStyle(el).opacity)), ['1','1','1'], '触屏无需悬停即可操作');
    await touchContext.close();

    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto(app.url + '/#assets'); await button(page, namedCards[0][0]).waitFor();
    // MCP 不在资产仓库提供复制，也不因此登记目标。
    assert.equal(await button(page, '复制配置定义 copy_test').count(), 0, 'MCP 不在资产仓库提供复制');
    assert.equal(((await api(page, '/workspace')).connections?.agentTargets || []).length, 0, '不自行登记或选择目标');
    // 设计 Prompt「复制全文」原样复制；设计卡不显示次数，查读屏文字「使用 N 次」。
    await typeTab(page, 'Design').click();
    await button(page, '复制全文 复制设计稿').click();
    await assetCard(page, '查看 复制设计稿').locator('.sr-only').filter({ hasText: '使用 1 次' }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '16 色像素风封面');
    assert.equal(await page.getByRole('dialog').count(), 0, 'Design直接复制，无需选目标');
    // 旧版 ZIP 设计：双击详情里的复制按钮只生成一个交付、计一次，链接能取回同一版本的完整包。
    await openLegacy(page);
    await assetDetail(page).getByRole('button', { name: '复制生图提示词', exact: true }).dblclick();
    await detailUses(page, 1);
    await page.waitForFunction(() => !Array.from(document.querySelectorAll('[role=dialog] button')).find(el => el.textContent.trim() === '复制生图提示词')?.disabled);
    const instruction = await page.evaluate(() => navigator.clipboard.readText());
    const links = await api(page, '/deliveries?assetId=' + legacy.id);
    assert.equal(links.length, 1, '双击只创建一个交付');
    assert.equal(links[0].versionId, current(legacy).id);
    assert.equal(links[0].fileCount, 3);
    assert.ok(links[0].copiedAt, '实际复制的链接状态已确认');
    const packageUrl = instruction.match(/http:\/\/127\.0\.0\.1:\d+\/packages\/[a-f0-9]+\.zip/)?.[0];
    assert.ok(packageUrl, '提示词包含本机完整包下载链接');
    const response = await fetch(packageUrl);
    assert.equal(response.status, 200);
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    assert.deepEqual(Object.keys(files).sort(), ['SKILL.md', 'references/check.md', 'sample.bin']);
    assert.equal(strFromU8(files['SKILL.md']), skillBody);
    assert.deepEqual(Array.from(files['sample.bin']), [1,2,3]);
    assert.equal(await page.getByRole('dialog').count(), 1, '除详情外不弹出其他对话框（不选目标）');
    await closeDetail(page);
    // 卡片上的同名按钮也直接交付并计次。
    await button(page, '复制生图提示词 复制旧海报包').click();
    await assetCard(page, '查看 复制旧海报包').locator('.sr-only').filter({ hasText: '使用 2 次' }).waitFor();
    assert.equal((await api(page, '/deliveries?assetId=' + legacy.id)).length, 2);
    // 旧 Skill 资产只读：首页列表和详情都没有复制入口，只留导出 ZIP。
    await openFromHome(page, '复制完整技能');
    await assetDetail(page).getByRole('region', { name: '只读收录' }).getByRole('button', { name: '导出 ZIP', exact: true }).waitFor();
    assert.equal(await assetDetail(page).getByRole('button', { name: /复制/ }).count(), 0, '旧 Skill 详情不提供复制');
    await closeDetail(page);
    assert.equal(await page.getByRole('button', { name: /^复制.* 复制完整技能$/ }).count(), 0, '首页列表不给旧 Skill 复制按钮');
    await page.goto(app.url + '/#assets'); await typeTab(page, 'Prompt').click(); await button(page, namedCards[0][0]).waitFor();
    // 焚决卷的复制入口不在资产仓库出现，卷数据不被动过。
    for (const tab of ['Prompt', 'Design', 'Skill']) {
      await typeTab(page, tab).click();
      for (const label of ['复制卷全文 复制焚决卷', '复制卷全文 空卷']) assert.equal(await button(page, label).count(), 0, tab + '页不应出现' + label);
    }
    await typeTab(page, 'Skill').click();
    let stored = await api(page, '/workspace');
    assert.deepEqual(stored.scrolls.find(s => s.id === scroll.id).entries.map(e => e.uses), [0,0,0], '焚决卷计次不被改动');
    assert.equal(stored.assetActivity.length, 3, '设计稿一次、旧海报包两次，沿用固定版本记录');
    assert.ok(stored.assetActivity.some(r => r.assetId === legacy.id && r.deliveryId === links[0].id && r.versionId === current(legacy).id && r.action === 'copy-design'));
    assert.ok(stored.assetActivity.some(r => r.assetId === design.id && r.action === 'copy-design'));
    const revision = stored.revision;
    await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new DOMException('denied', 'NotAllowedError'); }; });
    // 剪贴板拒绝时提示手动复制，不计次。
    for (const [tab, label] of [['Prompt', '复制全文 复制提示词'], ['Design', '复制全文 复制设计稿']]) {
      await typeTab(page, tab).click();
      await button(page, label).click();
      await page.locator('.toast').filter({ hasText: '无法访问剪贴板' }).last().waitFor();
    }
    // 旧版 ZIP 设计在详情里给出「复制失败」提示。
    await openLegacy(page);
    await assetDetail(page).getByRole('button', { name: '复制生图提示词', exact: true }).click();
    await assetDetail(page).getByRole('alert').filter({ hasText: '复制失败' }).waitFor();
    await closeDetail(page);
    stored = await api(page, '/workspace');
    assert.equal(stored.revision, revision, '剪贴板拒绝不修改次数');
    await page.reload(); await button(page, namedCards[0][0]).waitFor();
    await openLegacy(page);
    assert.match((await assetDetail(page).getByTestId('usage-count').innerText()).replace(/\s/g, ''), /^已使用2次/, '刷新保留旧海报包计次');
    await closeDetail(page);
    assert.equal((await assetCard(page, '查看 复制设计稿').locator('.sr-only').textContent()).replace(/\s/g, ''), '使用1次', '刷新保留设计稿计次');
    results.push({ path: 'three-tabs/hidden-types/always-on/focus/touch/legacy-design-package/read-only-skill/Design-prompt/no-target/clipboard-denied/single-click-detail/reload', status: 'PASS' });
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log(captureOnly ? 'CAPTURE ONLY assets-actions before images' : 'PASS assets-actions: 三个页签、其余类型不出现、三项操作常驻、旧版 ZIP 设计完整交付、旧 Skill 只读、剪贴板拒绝、六种宽度');
} finally {
  await writeFile(join(output, 'results.json'), JSON.stringify({ captureOnly, results, errors }, null, 2));
  await browser.close(); await app.close();
}
