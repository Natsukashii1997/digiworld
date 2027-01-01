// 已有 MCP 资产：不能新建、不在资产仓库网格和搜索里，数据保留；从首页「资产仓库」列表打开详情，
// 选已登记的 Codex CLI 目标后生成 TOML 片段，复制计次、下载不计次，刷新后还能再打开。
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { geometry, axe, settle } from './ui-v14-checks.mjs';
import { chromium } from 'playwright';
import { fixture } from './fixture.mjs';
import { seed, makeAsset } from '../src/store.js';
const app = await fixture({ discovery: { inspectAgentInventory: async () => ({ agentId: 'codex', at: new Date().toISOString(), homes: [], errors: [], truncated: false }) } });
const browser = await chromium.launch();
const errors = [];
try {
  // 2026-10-27 起不再新建 MCP，这里直接放进合成主库；数码世界不再登记交付目标（#111），已登记的照旧可选。
  const initial = seed();
  // 首页列表按更新时间只列 5 份，把演示资产调早一分钟，这份稳定排得进去。
  for (const x of initial.assets) x.createdAt = x.versions[0].at = new Date(Date.now() - 60000).toISOString();
  initial.assets.push(makeAsset({ type: 'MCP', title: 'openai_docs', mcpConfig: { schema: 1, transport: 'streamable-http',
    serverId: 'openai_docs', origin: 'https://developers.openai.com', path: '/mcp', credentialEnvVar: 'DOCS_MCP_TOKEN' } }));
  await app.repository.write(initial, { initialize: true });
  const stamp = '2026-10-07T00:00:00.000Z';
  await app.repository.updateConnections(() => ({
    roots: [], projects: [], agents: [{ id: 'codex', name: 'Codex', kind: '开发 Agent',
      status: 'detected', programs: [{ path: '/fixture/bin/codex', kind: 'CLI' }], configFound: true }],
    github: { status: 'not_connected', login: '', message: '', at: '' },
    projectScannedAt: stamp, agentScannedAt: stamp, errors: [], truncated: false,
    agentTargets: [{ schema: 1, id: 'codex-one', agentId: 'codex', bindingId: 'binding-one',
      label: '合成 Codex CLI', program: { path: '/fixture/bin/codex', kind: 'CLI' },
      home: { id: 'home-one', path: '/fixture/home/codex', label: '合成 Home' },
      createdAt: stamp, updatedAt: stamp }],
  }));
  const context = await browser.newContext({ acceptDownloads: true, reducedMotion: 'reduce', viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(() => {
    window.syntheticCopies = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true,
      value: { writeText: async text => { window.syntheticCopies.push(text); } } });
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(app.url + '/#assets');
  await page.getByRole('button', { name: '新建', exact: true }).click();
  const form = page.getByRole('dialog', { name: '新建资产' });
  assert.equal(await form.getByRole('radio', { name: 'MCP 配置' }).count(), 0, '新建弹窗不再出现 MCP');
  await form.getByRole('button', { name: '取消' }).click();
  // 资产仓库只有 Prompt / Design / Skill 三页，逐页断言网格里没有它。
  const typeTabs = page.getByRole('group', { name: '资产类型' }).getByRole('button');
  assert.equal(await typeTabs.filter({ hasText: 'MCP' }).count(), 0, '资产类型页签不再有 MCP');
  for (const tab of ['Prompt', 'Design', 'Skill']) {
    await typeTabs.filter({ hasText: new RegExp(`^${tab}`) }).click();
    assert.equal(await page.getByRole('button', { name: '查看 openai_docs' }).count(), 0, `${tab} 页不应出现 MCP 卡`);
    assert.equal(await page.locator('.asset-grid').getByText('openai_docs').count(), 0, `${tab} 页网格不应出现 openai_docs`);
  }
  // 搜索只搜台面上的内容，也搜不到它；从首页列表打开详情。
  await page.keyboard.press('Meta+k');
  await page.getByLabel('全局搜索').fill('openai_docs');
  await page.getByText('没有匹配“openai_docs”的记录。', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  const openMcp = async () => {
    await page.goto(app.url + '/#home');
    await page.getByRole('button', { name: '打开资产：openai_docs', exact: true }).click();
  };
  await openMcp();
  const detail = page.getByRole('dialog', { name: '资产详情' });
  await detail.waitFor();
  assert.equal(await detail.getByLabel('Codex MCP TOML 片段').count(), 0, '未选目标不能生成片段');
  await detail.getByLabel('MCP 配置交付目标').selectOption('codex-one');
  assert.equal(await detail.getByLabel('Codex MCP TOML 片段').innerText(),
    '[mcp_servers."openai_docs"]\nurl = "https://developers.openai.com/mcp"\nbearer_token_env_var = "DOCS_MCP_TOKEN"\n');
  if (process.env.MCP_SCREENSHOT_PATH) {
    await settle(page);
    await page.screenshot({ path: process.env.MCP_SCREENSHOT_PATH, fullPage: true });
  }
  await detail.getByRole('button', { name: '复制 Codex 配置片段' }).click();
  await detail.getByRole('status').filter({ hasText: '使用记录已保存' }).waitFor();
  assert.equal((await page.evaluate(() => window.syntheticCopies)).length, 1);
  const stored = await app.repository.read();
  assert.equal(stored.assetActivity.filter(row => row.action === 'copy-mcp-config').length, 1);
  assert.equal(stored.assets.find(row => row.type === 'MCP').versions.length, 1);
  const download = page.waitForEvent('download');
  await detail.getByRole('button', { name: '下载 TOML 片段' }).click();
  assert.match((await download).suggestedFilename(), /^mcp-openai_docs-.*\.toml$/);
  assert.equal((await app.repository.read()).assetActivity.filter(row => row.action === 'copy-mcp-config').length, 1, '下载不计次');
  await page.locator('.is-transferred').waitFor({state:'detached'});
  const out=process.env.GUIJI_TEST_RESULTS||'test-results/mcp-asset';
  await mkdir(out,{recursive:true});
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:1000});
    await geometry(page,'[role=dialog]',`MCP ${width}`);
    await axe(page,`MCP ${width}`);
    await page.screenshot({path:join(out,`mcp-${width}.png`),fullPage:true});
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.reload();
  await openMcp();
  await detail.getByLabel('MCP 配置交付目标').waitFor();
  assert.deepEqual(errors, []);
  console.log('mcp-asset-browser: 不能新建、不在网格和搜索、首页打开、选目标、复制计次、下载、刷新后再打开，全部通过');
  await context.close();
} finally {
  await browser.close();
  await app.close();
}
