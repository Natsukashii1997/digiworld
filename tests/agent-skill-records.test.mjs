// Agent 配置、管理目标、Skill 副本 / 来源 / 更新、规则模板里的写入动作已下线（2026-11-20 起回 410，#167 删实现）。留下的只有：
// agent-config inspect、check、history；agent-targets options；skill-copies discover、check；skill-sources GET、discover；
// skill-source-updates check；rule-templates check、installs（资产删除也靠它挡住装过的规则模板）。
// 夹具 tests/fixtures/agent-skill-records.json 是改动前的代码（main 6b37df9）在合成目录里真实跑出的主库、操作记录和目录树；
// tests/fixtures/agent-skill-responses.json 是改动前的代码对同一份夹具取的完整返回（连取两次一致）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile, rename, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { openRepository } from '../server/repository.mjs';
import { createAgentConfig } from '../server/agent-config.mjs';
import { createAgentTargets } from '../server/agent-targets.mjs';
import { createSkillCopies } from '../server/skill-copies.mjs';
import { createSkillSources } from '../server/skill-sources.mjs';
import { createSkillSourceUpdates } from '../server/skill-source-updates.mjs';
import { createRuleTemplates } from '../server/rule-templates.mjs';
import { createAssetDeletion } from '../server/asset-delete.mjs';
import { fixture } from './fixture.mjs';
import { ids, NOW, seedDirectory, seededServer, syntheticAgents, collect, normalize, RETIRED_POSTS } from './agent-skill-fixture.mjs';
import responses from './fixtures/agent-skill-responses.json' with { type: 'json' };

const clock = () => Date.parse(NOW);
const sha256 = text => createHash('sha256').update(text).digest('hex');
async function journalFiles(data) {
  const out = {};
  for (const folder of ['config-operations', 'rule-operations'])
    for (const name of (await readdir(join(data, folder))).sort()) out[`${folder}/${name}`] = await readFile(join(data, folder, name), 'utf8');
  return out;
}

test('旧记录：留下的查看接口完整返回与改动前逐字段一致', async t => {
  const server = await seededServer();
  t.after(() => server.close());
  assert.deepEqual(await collect(server), responses);
  // 快照里换成占位的部分：发现结果的编号就是所在路径的摘要，扫描时间是合法时间。
  const scan = (await server.request('/skill-sources/discover', { roots: [server.root + '/sources'] })).body;
  assert.ok(scan.items.length > 0 && scan.items.every(item => item.id === sha256(item.path)));
  assert.ok(Number.isFinite(Date.parse(scan.at)));
});

test('旧记录：各家族留下的动作对已有记录的要点', async t => {
  const server = await seededServer();
  t.after(() => server.close());
  const post = async (path, body) => (await server.request(path, body)).body;
  const status = async (path, id) => (await post(path, { id })).status;

  assert.deepEqual(await Promise.all(['op1', 'op2', 'op3', 'op4'].map(name => status('/agent-config/check', ids[name]))),
    ['matches_before', 'matches_after', 'changed', 'unknown']);
  assert.deepEqual((await post('/agent-config/history', { targetId: ids.targetA })).items.map(row => [row.id, row.kind, row.status]).sort(),
    [[ids.op1, 'apply', 'unchecked'], [ids.op2, 'restore', 'unchecked']].sort());
  assert.deepEqual((await post('/agent-config/inspect', { targetId: ids.targetA })).fields.map(f => [f.key, f.status, f.value]),
    [['tui.animations', 'configured', true], ['tui.show_tooltips', 'unset', null]]);

  const codex = await post('/agent-targets/options', { agentId: 'codex' });
  assert.deepEqual(codex.targets, [{ id: ids.targetA, status: 'available' }, { id: ids.targetD, status: 'program_missing' }]);
  assert.deepEqual(codex.homes.map(h => h.id), ['codex-home-a', 'codex-home-c'], '共享资产目录不算 Home');

  assert.deepEqual(await Promise.all(['copyAlpha', 'copyBeta', 'copyGamma', 'copyDelta', 'copyEpsilon', 'copyD'].map(name => status('/skill-copies/check', ids[name]))),
    ['identical', 'different', 'missing', 'target_missing', 'asset_unavailable', 'target_changed']);
  const alpha = await post('/skill-copies/check', { id: ids.copyAlpha });
  assert.deepEqual([alpha.versionNumber, alpha.hasNewVersion], [1, true]);
  const discovered = await post('/skill-copies/discover', { assetId: ids.skillS1, versionId: ids.skillS1v1, targetId: ids.targetA });
  assert.deepEqual(discovered.items.map(item => [item.name, item.status]), [['alpha', 'candidate'], ['beta', 'candidate']]);

  const updates = {};
  for (const name of ['skillS1', 'derivedV', 'derivedW', 'localL1', 'localL2', 'localL3']) updates[name] = (await post('/skill-source-updates/check', { assetId: ids[name] })).status;
  assert.deepEqual(updates, { skillS1: 'unavailable', derivedV: 'current', derivedW: 'updated', localL1: 'updated', localL2: 'current', localL3: 'unavailable' });
  const derived = await post('/skill-source-updates/check', { assetId: ids.derivedV });
  assert.deepEqual([derived.source.versionId, derived.lastAdoption.sourceVersionId], [ids.skillS1v2, ids.skillS1v2]);
  assert.equal((await server.request('/skill-source-updates/check', { assetId: ids.skillS2 })).status, 404, '已归档的 Skill');

  assert.deepEqual(await Promise.all(['rule1', 'rule2', 'rule3', 'rule4', 'rule5', 'rulePending'].map(name => status('/rule-templates/check', ids[name]))),
    ['matches_after', 'matches_before', 'matches_after', 'matches_after', 'changed', 'matches_before']);
  const installs = (await post('/rule-templates/installs', {})).items;
  // 甲项目 AGENTS.md 的当前记录是撤回（rule3），装入的模板记作撤回前的那一版。
  assert.deepEqual(installs.map(item => [item.projectId, item.file, item.id, item.assetId, item.pending?.id ?? null]).sort(), [
    ['project-p1', 'AGENTS.md', ids.rule3, ids.ruleR1, null], ['project-p1', 'CLAUDE.md', ids.rule4, ids.ruleR1, null],
    ['project-p2', 'AGENTS.md', ids.rule5, ids.ruleR1, null], ['project-p2', 'CLAUDE.md', null, null, ids.rulePending]].sort());
});

test('已下线的写接口：带令牌回 410、不带令牌回 403，主库和操作记录不变', async t => {
  const server = await seededServer();
  t.after(() => server.close());
  const before = await server.app.repository.read(), files = await journalFiles(server.data);
  const body = { targetId: ids.targetA, key: 'tui.animations', value: false, revision: before.revision, token: '00000000-0000-4000-8000-000000000000', id: ids.op1 };
  for (const path of RETIRED_POSTS) {
    const retired = await server.request(path, body);
    assert.equal(retired.status, 410, path);
    assert.match(retired.body.error, /已下线/, path);
    assert.equal((await server.request(path, body, { withToken: false })).status, 403, path);
  }
  assert.deepEqual(await server.app.repository.read(), before);
  assert.deepEqual(await journalFiles(server.data), files);
});

test('资产删除：规则模板的装入记录（含待确认的）照旧挡住删除，没装过的规则可以删', async t => {
  const server = await seededServer();
  t.after(() => server.close());
  const remove = async assetId => (await server.request('/assets/delete', { assetId, expectedRevision: (await server.app.repository.read()).revision })).body;
  const installed = await remove(ids.ruleR1);
  assert.equal(installed.deleted, false);
  assert.deepEqual(installed.blockers.map(b => [b.kind, b.label, b.ownerId]).sort(), [
    ['rule', '项目规则：合成项目p1（project-p1） · AGENTS.md · 存在装入记录（当前文件未核验）', ids.rule3],
    ['rule', '项目规则：合成项目p1（project-p1） · CLAUDE.md · 存在装入记录（当前文件未核验）', ids.rule4],
    ['rule', '项目规则：合成项目p2（project-p2） · AGENTS.md · 存在装入记录（当前文件未核验）', ids.rule5]].sort());
  const pending = await remove(ids.ruleR2);
  assert.deepEqual([pending.deleted, pending.blockers.map(b => [b.kind, b.label, b.ownerId])],
    [false, [['rule', '项目规则：合成项目p2（project-p2） · CLAUDE.md · 待确认装入记录', ids.rulePending]]]);
  const skill = await remove(ids.skillS1);
  assert.deepEqual(skill.blockers.map(b => b.kind).sort(), ['adoption', 'copy', 'copy', 'copy', 'copy', 'copy', 'derived', 'derived']);
  const free = await remove(ids.ruleR3);
  assert.deepEqual([free.deleted, free.blockers], [true, []]);
  assert.equal(free.state.assets.find(a => a.id === ids.ruleR3).archived, true);
});

test('旧记录：备份导出带着管理目标、副本关联和采用记录；导进新库恢复采用记录，导回同一个库不重复、不丢', async t => {
  const server = await seededServer();
  t.after(() => server.close());
  const stored = await server.app.repository.read();
  const backup = (await server.request('/backup')).body;
  assert.deepEqual(backup.state.connections.agentTargets, stored.connections.agentTargets);
  assert.deepEqual(backup.state.connections.skillCopies, stored.connections.skillCopies);
  assert.equal(stored.skillSourceAdoptions.length, 2);
  assert.deepEqual(backup.state.skillSourceAdoptions, stored.skillSourceAdoptions, '导出本身就带着采用记录');
  // 导进一个新库：采用记录原样恢复（#169 审查 DW167-P2-02）。
  const blank = await fixture();
  try {
    const { token } = await (await fetch(`${blank.url}/api/session`, { headers: { 'X-Workbench-Client': '1' } })).json();
    const post = async (path, body) => { const r = await fetch(`${blank.url}/api${path}`, { method: 'POST',
      headers: { 'X-Workbench-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
    const preview = await post('/import/preview', backup.state);
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    const restored = await post('/import/confirm', { backup: backup.state, token: preview.body.token });
    assert.equal(restored.status, 200, JSON.stringify(restored.body));
    // 管理目标和副本关联是本机连接，备份导入照旧不改动它们（见下方「备份导入不改动它们」一条）；采用记录原样恢复。
    assert.deepEqual(restored.body.skillSourceAdoptions, stored.skillSourceAdoptions);
  } finally { await blank.close(); }
  // 导回同一个库：采用记录已有，不重复。
  const again = await server.request('/import/preview', backup.state);
  assert.equal(again.status, 200, JSON.stringify(again.body));
  const confirmed = await server.request('/import/confirm', { backup: backup.state, token: again.body.token });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  assert.deepEqual(confirmed.body.skillSourceAdoptions, stored.skillSourceAdoptions);
  assert.deepEqual(confirmed.body.connections.skillCopies, stored.connections.skillCopies);
});

test('直接构造留下的服务：构造不碰宿主，结果与 HTTP 快照一致', async t => {
  const seeded = await seedDirectory();
  const repository = await openRepository(seeded.data);
  t.after(async () => { await repository.close(); await seeded.close(); });
  let touched = 0;
  const watch = adapters => Object.fromEntries(Object.entries(adapters).map(([key, fn]) => [key, (...args) => { touched++; return fn(...args); }]));
  const adapters = watch(syntheticAgents(seeded.root, { missingPrograms: ['codex2'] }));
  const config = createAgentConfig(repository, adapters, { clock });
  const targets = createAgentTargets(repository, adapters, clock);
  const copies = createSkillCopies(repository, adapters, clock);
  const sources = createSkillSources();
  const updates = createSkillSourceUpdates(repository, { clock });
  const rules = createRuleTemplates(repository, { clock });
  assert.equal(touched, 0);
  const same = (value, key) => assert.deepEqual(normalize({ status: 200, body: value }, seeded), responses[key], key);
  same(await config.inspect({ targetId: ids.targetB }), 'agent-config/inspect/B');
  same(await config.check({ id: ids.op3 }), 'agent-config/check/op3');
  same(await config.history({ targetId: ids.targetA }), 'agent-config/history/targetA');
  same(await targets.options({ agentId: 'codex' }), 'agent-targets/options/codex');
  same(await copies.check({ id: ids.copyBeta }), 'skill-copies/check/copyBeta');
  same(await copies.discover({ assetId: ids.skillS1, versionId: ids.skillS1v1, targetId: ids.targetA }), 'skill-copies/discover/A');
  same(sources.defaults(), 'skill-sources/defaults');
  same({ ...await sources.discover({ roots: [seeded.root + '/sources'] }), at: '<SCAN_AT>' }, 'skill-sources/discover/sources');
  same(await updates.check({ assetId: ids.localL1 }), 'skill-source-updates/check/localL1');
  same(await rules.check({ id: ids.rule5 }), 'rule-templates/check/rule5');
  same(await rules.installs({}), 'rule-templates/installs');
  // 资产删除只用规则模板的 installs：直接构造时同样挡住装过的规则。
  const deletion = createAssetDeletion(repository, rules);
  const blocked = await deletion.remove({ assetId: ids.ruleR1, expectedRevision: (await repository.read()).revision });
  assert.deepEqual([blocked.deleted, blocked.blockers.length], [false, 3]);
});

test('空数据目录：留下的查看接口如实为空或报错', async t => {
  const app = await fixture();
  t.after(() => app.close());
  const { token } = await (await fetch(`${app.url}/api/session`, { headers: { 'X-Workbench-Client': '1' } })).json();
  const request = async (path, body) => {
    const response = await fetch(`${app.url}/api${path}`, body === undefined ? { headers: { 'X-Workbench-Token': token } }
      : { method: 'POST', headers: { 'X-Workbench-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  assert.deepEqual(await request('/rule-templates/installs', {}), { status: 200, body: { items: [] } });
  assert.deepEqual(await request('/agent-config/history', { targetId: 'target-none' }), { status: 200, body: { items: [] } });
  assert.equal((await request('/agent-config/check', { id: '00000000-0000-4000-8000-000000000000' })).status, 404);
  assert.equal((await request('/agent-config/inspect', { targetId: 'target-none' })).status, 409);
  // 核对排在主库串行队列里，没有初始化的主库先回 409。
  assert.equal((await request('/rule-templates/check', { id: '00000000-0000-4000-8000-000000000000' })).status, 409);
  assert.equal((await request('/rule-templates/check', { id: 'not-a-uuid' })).status, 400);
  assert.equal((await request('/skill-copies/check', { id: 'copy-none' })).status, 404);
  assert.equal((await request('/skill-source-updates/check', { assetId: 'asset-none' })).status, 404);
  assert.deepEqual((await request('/agent-targets/options', { agentId: 'codex' })).body.targets, []);
  for (const path of RETIRED_POSTS) assert.equal((await request(path, {})).status, 410, path);
});

// 以下几条原在随写入实现删除的 agent-targets / skill-copies / skill-sources 测试里，测的是留下的查看逻辑，搬到这里用旧记录测。
async function seededServices(t, agentOptions = {}) {
  const seeded = await seedDirectory();
  const repository = await openRepository(seeded.data);
  t.after(async () => { await repository.close(); await seeded.close(); });
  const adapters = syntheticAgents(seeded.root, { missingPrograms: ['codex2'], ...agentOptions });
  return { ...seeded, repository, adapters };
}

test('管理目标选项：多余字段拒绝；目录检查不完整、目录受阻或缺失时如实标出目标状态', async t => {
  const f = await seededServices(t);
  const options = input => createAgentTargets(f.repository, f.adapters, clock).options(input);
  await assert.rejects(options({ agentId: 'codex', home: '/' }), { status: 400 });
  await assert.rejects(options({ agentId: 'codex\n' }), { status: 400 });
  const inventory = f.adapters.inspectAgentInventory;
  const statuses = async change => {
    f.adapters.inspectAgentInventory = async id => change(await inventory(id));
    try { return (await options({ agentId: 'codex' })).targets.map(target => target.status); } finally { f.adapters.inspectAgentInventory = inventory; }
  };
  assert.deepEqual(await statuses(value => ({ ...value, truncated: true })), ['unknown', 'unknown']);
  assert.deepEqual(await statuses(value => ({ ...value, homes: value.homes.map(h => h.id === 'codex-home-a' ? { ...h, status: 'blocked' } : h) })), ['blocked', 'program_missing']);
  assert.deepEqual(await statuses(value => ({ ...value, homes: value.homes.map(h => h.id === 'codex-home-a' ? { ...h, status: 'missing' } : h) })), ['home_missing', 'program_missing']);
});

test('管理目标与副本关联：普通写入不能伪造或改写，备份导入不改动它们', async t => {
  const f = await seededServices(t);
  const state = await f.repository.read();
  const tampered = structuredClone(state);
  tampered.connections.agentTargets[0].home.path = '/etc';
  await assert.rejects(f.repository.write(tampered), { status: 400 });
  await assert.rejects(f.repository.write({ ...state, connections: { ...state.connections, skillCopies: [] } }), { status: 400 });
  // 被副本关联引用的 Skill 不能经普通写入移除
  await assert.rejects(f.repository.write({ ...state, assets: state.assets.filter(a => a.id !== ids.skillS1) }), { status: 400 });
  const preview = await f.repository.previewImport(tampered);
  const restored = await f.repository.importBackup(tampered, preview.token);
  assert.deepEqual(restored.connections.agentTargets, state.connections.agentTargets);
  assert.deepEqual(restored.connections.skillCopies, state.connections.skillCopies);
});

test('副本核对：目标改名、目录身份变化、核对中主库变化、目录换成链接，都如实报告且不改关联', async t => {
  const f = await seededServices(t);
  const before = await f.repository.read();
  const check = (adapters = f.adapters) => createSkillCopies(f.repository, adapters, clock).check({ id: ids.copyAlpha });
  // 目标改名不使固定关系失效
  const renamed = await f.repository.updateConnections(c => ({ ...c, agentTargets: c.agentTargets.map(target => target.id === ids.targetA ? { ...target, label: '已改名' } : target) }));
  assert.equal((await check()).status, 'identical');
  // Home 目录身份变化（同路径换了目录）
  const moved = { ...f.adapters, inspectAgentInventory: async id => {
    const value = await f.adapters.inspectAgentInventory(id);
    return { ...value, homes: value.homes.map(h => h.id === 'codex-home-a' ? { ...h, identity: 'synthetic-home-a-replaced' } : h) };
  } };
  assert.deepEqual(await check(moved).then(r => [r.status, r.message]), ['target_changed', '目标目录身份已变化，请重新关联']);
  // 核对过程中主库变化：不返回一致
  let raced = false;
  const racing = { ...f.adapters, inspectAgentInventory: async id => {
    const value = await f.adapters.inspectAgentInventory(id);
    if (!raced) { raced = true; await f.repository.updateConnections(c => ({ ...c, agentScannedAt: NOW })); }
    return value;
  } };
  const blocked = await check(racing);
  assert.deepEqual([blocked.status, blocked.message, blocked.comparison], ['blocked', '核对期间主库已变化，请重新核对', undefined]);
  // 副本目录被换成指向扫描范围外的链接
  const alpha = join(f.root, 'a/.codex/skills/alpha');
  await rename(alpha, join(f.root, 'outside-alpha'));
  await symlink(join(f.root, 'outside-alpha'), alpha);
  assert.equal((await check()).status, 'blocked');
  const after = await f.repository.read();
  assert.deepEqual(after.connections.skillCopies, before.connections.skillCopies);
  assert.equal(after.revision, renamed.revision + 1, '只有测试自己的两次写入');
});

test('Skill 来源扫描：同一时间只跑一次扫描，重叠的请求回 409', async t => {
  const f = await seededServices(t);
  const sources = createSkillSources();
  const [first, second] = await Promise.allSettled([
    sources.discover({ roots: [f.root + '/sources'] }), sources.discover({ roots: [f.root + '/sources'] })]);
  assert.equal(first.status, 'fulfilled');
  assert.deepEqual([second.status, second.reason?.status, second.reason?.message], ['rejected', 409, '正在扫描，请稍候']);
  assert.equal((await sources.discover({ roots: [f.root + '/sources'] })).items.length, 2, '扫描结束后可以再扫');
});
