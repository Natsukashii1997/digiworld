// Agent 配置、管理目标、Skill 副本 / 来源 / 更新、规则模板的旧数据夹具（#167）。
// tests/fixtures/agent-skill-records.json 是改动前的代码（main 6b37df9）在合成目录里真实跑出的：主库快照、
// 配置与规则模板的操作记录（数据目录里的 config-operations、rule-operations），以及跑完时的合成 Agent Home、Skill 目录和项目目录。
// 本模块把它们放进隔离临时目录，起真实 HTTP 服务，取留下的查看接口的完整返回。只用合成数据：
// Agent 的程序、Home 由下面的合成适配器给出，不读本机真实 Agent、Vault、日历和名册。
import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir, homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { startServer } from '../server/http.mjs';
import records from './fixtures/agent-skill-records.json' with { type: 'json' };

export { records };
export const ids = records.ids;
export const NOW = '2026-12-12T08:00:00.000Z';
const digest = text => createHash('sha256').update(text).digest('hex');
const deny = name => async () => { throw new Error('合成测试禁止' + name); };

// 合成 Agent：codex 两个 Home（甲、丙）加一个共享目录，hermes 一个 Home（乙）。目录身份是固定字符串，不取 inode。
// missingPrograms：这些程序文件名报告为缺失（核对管理目标的状态用）。
export function syntheticAgents(root, { missingPrograms = [], stamp = () => NOW } = {}) {
  const home = (id, path, label, identity) => ({
    id, path, label, source: '默认目录', status: 'present', identity, errors: [],
    skills: [{ path: join(path, 'skills'), label: '个人 Skill 目录', status: 'present', scope: 'home', identity: identity + '-skills' }],
  });
  const homes = {
    codex: [
      home('codex-home-a', join(root, 'a', '.codex'), '合成 Codex 甲', 'synthetic-home-a'),
      home('codex-home-c', join(root, 'c', '.codex'), '合成 Codex 丙', 'synthetic-home-c'),
      { id: 'codex-shared', path: join(root, 'shared'), label: '共享用户资产', source: '用户共享资产', status: 'present', identity: 'synthetic-shared', errors: [], skills: [] },
    ],
    hermes: [home('hermes-home-b', join(root, 'b', '.hermes'), '合成 Hermes 乙', 'synthetic-home-b')],
  };
  const programs = {
    codex: [join(root, 'bin', 'codex'), join(root, 'bin', 'codex2')],
    hermes: [join(root, 'bin', 'hermes')],
  };
  return {
    detectAgents: async () => ({
      at: stamp(),
      items: Object.entries(programs).map(([id, paths]) => ({
        id, name: id === 'codex' ? 'Codex' : 'Hermes', kind: '开发 Agent', status: 'detected',
        programs: paths.map(path => ({ path, kind: 'CLI' })), configFound: true, errors: [],
      })),
    }),
    inspectAgentPrograms: async (agentId, list) => list.map(({ path, kind }) => {
      const name = basename(path), missing = missingPrograms.includes(name);
      return {
        id: `${agentId}-${name}`, path, kind, status: missing ? 'missing' : 'present',
        ...(missing ? {} : { identity: 'synthetic-program-' + name }),
        version: { status: 'known', value: '1.0.0', source: '合成', evidencePath: '', message: '' },
      };
    }),
    inspectAgentInventory: async agentId => ({ agentId, at: stamp(), homes: structuredClone(homes[agentId] || []), errors: [], truncated: false }),
  };
}

// 夹具里的绝对路径写作 <ROOT>，记录里的属主写作 "<UID>"、"<GID>"。管理目标签名和目录签名由路径算出，
// 换到新的临时目录后用夹具 signatures 里记下的原始输入重算（算法同 agent-config.mjs / skill-copies.mjs）。
export function relocate(text, root) {
  let out = text.replaceAll('<ROOT>', root)
    .replaceAll('"<UID>"', String(process.getuid())).replaceAll('"<GID>"', String(process.getgid()));
  for (const [old, input] of Object.entries(records.signatures))
    out = out.replaceAll(old, digest(JSON.stringify(input).replaceAll('<ROOT>', root)));
  return out;
}

// 准备数据目录：合成目录树按夹具落盘（权限照记），主库快照与指针按仓库格式直接写（不经写入校验），记录文件原样落盘。
export async function seedDirectory() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'agent-skill-records-')));
  const data = join(root, 'data');
  const entries = Object.entries(records.tree).sort(([a], [b]) => a.localeCompare(b));
  for (const [path, entry] of entries) {
    const target = join(root, path);
    if (entry.directory) await mkdir(target, { recursive: true });
    else {
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, entry.base64 === undefined ? relocate(entry.text, root) : Buffer.from(entry.base64, 'base64'));
    }
  }
  for (const [path, entry] of entries.reverse()) await chmod(join(root, path), entry.mode);
  await mkdir(join(data, 'snapshots'), { recursive: true, mode: 0o700 });
  const raw = relocate(JSON.stringify(records.state), root);
  const file = `${records.state.revision}-00000000-0000-4000-8000-000000000167.json`;
  await writeFile(join(data, 'snapshots', file), raw, { mode: 0o600 });
  await writeFile(join(data, 'CURRENT.json'), JSON.stringify({ file, revision: records.state.revision, sha256: digest(raw) }), { mode: 0o600 });
  for (const [path, text] of Object.entries(records.files)) {
    await mkdir(dirname(join(data, path)), { recursive: true, mode: 0o700 });
    await writeFile(join(data, path), relocate(text, root), { mode: 0o600 });
  }
  return { root, data, close: () => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) };
}

export async function seededServer({ missingPrograms = ['codex2'] } = {}) {
  const seeded = await seedDirectory();
  const app = await startServer({
    directory: seeded.data, port: 0, staticRoot: join(import.meta.dirname, '../dist'), clock: () => Date.parse(NOW),
    reverseNative: { connect: deny('真实原生 Codex') },
    discovery: {
      ...syntheticAgents(seeded.root, { missingPrograms }),
      calendarHelper: { platform: 'linux', run: deny('宿主日历') },
      projectsSpace: { rosterPath: join(seeded.root, 'no-roster.json') },
      mySkills: { home: join(seeded.root, 'fake-home'), git: async () => null },
    },
  });
  const { token } = await (await fetch(`${app.url}/api/session`, { headers: { 'X-Workbench-Client': '1' } })).json();
  const request = async (path, body, { withToken = true } = {}) => {
    const headers = withToken ? { 'X-Workbench-Token': token } : {};
    const response = await fetch(`${app.url}/api${path}`, body === undefined ? { headers }
      : { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  return { ...seeded, app, request, async close() { await app.close(); await seeded.close(); } };
}

// 返回里的临时目录、本机家目录换成占位；发现结果的编号是路径的摘要（临时目录每次不同），换成占位，编号本身由测试另行核对；
// 随机令牌换成形状。
export function normalize(value, { root }) {
  return JSON.parse(JSON.stringify(value).replaceAll(root, '<ROOT>').replaceAll(homedir(), '<HOME>')
    .replace(/"id":"[a-f0-9]{64}"/g, '"id":"<PATH_ID>"')
    .replace(/"token":"[0-9a-f-]{36}"/g, '"token":"<UUID>"'));
}
// Skill 来源扫描的完成时间用系统时钟（不吃服务的 clock），换成占位；是不是合法时间由测试另行核对。
const scanned = response => response.status === 200 ? { ...response, body: { ...response.body, at: '<SCAN_AT>' } } : response;

// 留下的查看接口按固定顺序各取一次；每项记下状态码和返回。
export async function collect(server) {
  const { request } = server, out = {};
  const take = async (key, path, body) => {
    const response = await request(path, body);
    out[key] = normalize(key.startsWith('skill-sources/discover/') ? scanned(response) : response, server);
  };
  await take('agent-config/inspect/A', '/agent-config/inspect', { targetId: ids.targetA });
  await take('agent-config/inspect/B', '/agent-config/inspect', { targetId: ids.targetB });
  await take('agent-config/inspect/D', '/agent-config/inspect', { targetId: ids.targetD });
  await take('agent-config/inspect/C-removed', '/agent-config/inspect', { targetId: ids.targetC });
  for (const name of ['op1', 'op2', 'op3', 'op4']) await take(`agent-config/check/${name}`, '/agent-config/check', { id: ids[name] });
  await take('agent-config/check/missing', '/agent-config/check', { id: '00000000-0000-4000-8000-000000000000' });
  for (const name of ['targetA', 'targetB', 'targetC', 'targetD']) await take(`agent-config/history/${name}`, '/agent-config/history', { targetId: ids[name] });
  await take('agent-config/history/bad', '/agent-config/history', { targetId: ids.targetA, extra: 1 });
  await take('agent-targets/options/codex', '/agent-targets/options', { agentId: 'codex' });
  await take('agent-targets/options/hermes', '/agent-targets/options', { agentId: 'hermes' });
  await take('agent-targets/options/claude', '/agent-targets/options', { agentId: 'claude-code' });
  await take('skill-copies/discover/A', '/skill-copies/discover', { assetId: ids.skillS1, versionId: ids.skillS1v1, targetId: ids.targetA });
  await take('skill-copies/discover/B', '/skill-copies/discover', { assetId: ids.skillS1, versionId: ids.skillS1v2, targetId: ids.targetB });
  await take('skill-copies/discover/C-removed', '/skill-copies/discover', { assetId: ids.skillS1, versionId: ids.skillS1v1, targetId: ids.targetC });
  for (const name of ['copyAlpha', 'copyBeta', 'copyGamma', 'copyDelta', 'copyEpsilon', 'copyD']) await take(`skill-copies/check/${name}`, '/skill-copies/check', { id: ids[name] });
  await take('skill-copies/check/missing', '/skill-copies/check', { id: 'copy-none' });
  await take('skill-sources/defaults', '/skill-sources');
  await take('skill-sources/discover/sources', '/skill-sources/discover', { roots: [server.root + '/sources'] });
  await take('skill-sources/discover/a', '/skill-sources/discover', { roots: [server.root + '/a/.codex/skills', server.root + '/missing'] });
  for (const name of ['skillS1', 'skillS2', 'derivedV', 'derivedW', 'localL1', 'localL2', 'localL3'])
    await take(`skill-source-updates/check/${name}`, '/skill-source-updates/check', { assetId: ids[name] });
  for (const name of ['rule1', 'rule2', 'rule3', 'rule4', 'rule5', 'rulePending']) await take(`rule-templates/check/${name}`, '/rule-templates/check', { id: ids[name] });
  await take('rule-templates/check/missing', '/rule-templates/check', { id: '00000000-0000-4000-8000-000000000000' });
  await take('rule-templates/installs', '/rule-templates/installs', {});
  await take('rule-templates/installs/bad', '/rule-templates/installs', { extra: 1 });
  return out;
}

// 已下线的写接口：带令牌回 410、不带令牌回 403。
export const RETIRED_POSTS = [
  '/agent-config/preview', '/agent-config/apply', '/agent-config/restore-preview',
  '/agent-targets/save', '/agent-targets/remove',
  '/skill-copies/preview', '/skill-copies/bind', '/skill-copies/remove',
  '/skill-sources/preview', '/skill-sources/import', '/skill-sources/derive',
  '/skill-source-updates/adopt',
  '/rule-templates/preview', '/rule-templates/apply', '/rule-templates/revert-preview',
];
