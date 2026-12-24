// 桌面外壳的应用编号：试装版不能和正式版同号，不然系统按编号重新打开时会拉错（#238）。只跑 identity.sh 里的函数，不编译。
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUNDLE_ID, DESKTOP_APP } from '../server/desktop-app.mjs';

const shell = join(import.meta.dirname, '../desktop/app-shell'), HOME = '/Users/someone';
const identity = dir => {
  const run = spawnSync('bash', ['-euc', '. "$0"; app_identity "$1"', join(shell, 'identity.sh'), dir], { encoding: 'utf8', env: { ...process.env, HOME } });
  assert.equal(run.status, 0, run.stderr); return run.stdout.trimEnd().split('\n');
};

test('编到应用程序目录的是正式版，编号和文件名跟服务端认的一致', () => {
  for (const dir of ['/Applications', '/Applications/', `${HOME}/Applications`, `${HOME}/Applications/工具`]) {
    const [id, name] = identity(dir);
    assert.equal(id, BUNDLE_ID, dir); assert.equal(`${name}.app`, DESKTOP_APP, dir);
  }
});

test('编到别处的都是试装版，编号和名字都不同', () => {
  for (const dir of ['/repo/work/app-shell', '/repo/work/app-shell/test', `${HOME}/ApplicationsOld`, '/repo/Applications', `${HOME}/Documents/Applications`]) assert.deepEqual(identity(dir), [`${BUNDLE_ID}.trial`, '数码世界试装'], dir);
});

test('build.sh 的编号、名字和应用包文件名都取自 identity.sh，没有另外写死', () => {
  const code = readFileSync(join(shell, 'build.sh'), 'utf8').split('\n').filter(line => !line.startsWith('#')).join('\n');
  assert.match(code, /^\. "\$project_dir\/desktop\/app-shell\/identity\.sh"$/m);
  assert.match(code, /^bundle_id="\$\(app_identity "\$output_dir" \| sed -n 1p\)"$/m);
  assert.match(code, /^app_name="\$\(app_identity "\$output_dir" \| sed -n 2p\)"$/m);
  assert.match(code, /^app_dir="\$output_dir\/\$app_name\.app"$/m);
  assert.match(code, /<key>CFBundleName<\/key><string>\$app_name<\/string><key>CFBundleDisplayName<\/key><string>\$app_name<\/string><key>CFBundleIdentifier<\/key><string>\$bundle_id<\/string>/);
  assert.ok(!code.includes(BUNDLE_ID), '编号不在 build.sh 里写死');
});
