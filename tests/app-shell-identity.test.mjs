// 桌面外壳的应用编号：试装版不能和正式版同号，不然系统按编号重新打开时会拉错（#238）。只跑 identity.sh 里的函数，不编译。
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { BUNDLE_ID } from '../server/desktop-app.mjs';

const script = join(import.meta.dirname, '../desktop/app-shell/identity.sh'), HOME = '/Users/someone';
const bash = (code, ...args) => spawnSync('bash', ['-euc', `. "$0"; ${code}`, script, ...args], { encoding: 'utf8', env: { ...process.env, HOME } });
const identity = dir => { const run = bash('app_identity "$1"', dir); assert.equal(run.status, 0, run.stderr); return run.stdout.trimEnd().split('\n'); };
const replaceable = (mine, existing) => bash('app_replaceable "$1" "$2"', mine, existing).status === 0;

test('编到应用程序目录的是正式版，编号和服务端认的一致', () => {
  for (const dir of ['/Applications', '/Applications/', `${HOME}/Applications`, `${HOME}/Applications/工具`]) assert.deepEqual(identity(dir), [BUNDLE_ID, '数码世界'], dir);
});

test('编到别处的都是试装版，编号和名字都不同', () => {
  for (const dir of ['/repo/work/app-shell', '/repo/work/app-shell/test', `${HOME}/ApplicationsOld`, '/repo/Applications', `${HOME}/Documents/Applications`]) assert.deepEqual(identity(dir), [`${BUNDLE_ID}.trial`, '数码世界试装'], dir);
});

test('覆盖已有应用：自己的能盖，试装目录里旧编号的也能盖，别的应用不动', () => {
  const trial = `${BUNDLE_ID}.trial`;
  assert.ok(replaceable(BUNDLE_ID, BUNDLE_ID)); assert.ok(replaceable(trial, trial)); assert.ok(replaceable(trial, BUNDLE_ID));
  assert.ok(!replaceable(BUNDLE_ID, trial), '应用程序目录里放着试装版，说明拷错了，先停下');
  for (const mine of [BUNDLE_ID, trial]) for (const other of ['', 'com.apple.Safari.WebApp.1']) assert.ok(!replaceable(mine, other), `${mine} ← ${other || '读不出'}`);
});
