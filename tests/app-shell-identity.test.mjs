// 桌面外壳的应用编号：试装版不能和正式版同号，不然系统按编号重新打开时会拉错（#238）。不编译：跑 identity.sh 里的函数，和 build.sh 编译之前就该停下的情况。
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

test('正式版用固定证书签名，试装版用临时签名，不跟着拿到正式版的授权', () => {
  const signer = id => { const run = spawnSync('bash', ['-euc', '. "$0"; app_signer "$1"', join(shell, 'identity.sh'), id], { encoding: 'utf8' }); assert.equal(run.status, 0, run.stderr); return run.stdout.trimEnd(); };
  assert.equal(signer(BUNDLE_ID), 'PostPane Local Signing');
  for (const id of [`${BUNDLE_ID}.trial`, 'cn.other', '']) assert.equal(signer(id), '-', id);
  const code = readFileSync(join(shell, 'build.sh'), 'utf8').split('\n').filter(line => !line.startsWith('#')).join('\n');
  assert.match(code, /^signer="\$\(app_signer "\$bundle_id"\)"$/m);
  assert.deepEqual(code.match(/codesign --force.*/g), ['codesign --force --sign "$signer" "$work/数码世界.app"'], '只签一次，身份取自 app_signer');
});

// 这几种情况都要在编译之前以 2 退出；真编起来了（或超时）就算没拦住
const refused = (home, dir) => spawnSync('bash', [join(shell, 'build.sh'), dir], { encoding: 'utf8', timeout: 20000, env: { ...process.env, HOME: home } });

test('目标是「应用程序」但写法不标准：停下，要求写标准路径', t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'dw-shell-'))); t.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, 'Applications')); symlinkSync(join(home, 'Applications'), join(home, 'apps'));
  const run = refused(home, join(home, 'apps'));
  assert.equal(run.status, 2, run.stderr); assert.match(run.stderr, /请直接写/);
});

test('目标位置已有认不出编号的同名应用：停下，不覆盖', t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'dw-shell-'))); t.after(() => rmSync(home, { recursive: true, force: true }));
  for (const [dir, app] of [['Applications', DESKTOP_APP], ['trial', '数码世界试装.app']]) {
    const inside = join(home, dir, app, 'Contents'); mkdirSync(inside, { recursive: true });
    const run = refused(home, join(home, dir));
    assert.equal(run.status, 2, `${dir}：${run.stderr}`); assert.match(run.stderr, /不是本外壳/); assert.ok(existsSync(inside), `${dir}：原来的还在`);
  }
});

test('装正式版但本机没有签名证书：停下，不退回临时签名，已装的那份不动', t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'dw-shell-'))); t.after(() => rmSync(home, { recursive: true, force: true })); // 换了用户目录就读不到真的钥匙串
  mkdirSync(join(home, 'Applications'));
  const empty = refused(home, join(home, 'Applications')); // 还没装过：每种系统都走得到证书检查
  assert.equal(empty.status, 2, empty.stderr); assert.match(empty.stderr, /没找到签名证书「PostPane Local Signing」/);
  const inside = join(home, 'Applications', DESKTOP_APP, 'Contents'); mkdirSync(inside, { recursive: true });
  writeFileSync(join(inside, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${BUNDLE_ID}</string></dict></plist>`);
  const run = refused(home, join(home, 'Applications'));
  assert.equal(run.status, 2, run.stderr); assert.ok(existsSync(join(inside, 'Info.plist')), '原来的还在');
  if (process.platform === 'darwin') assert.match(run.stderr, /没找到签名证书「PostPane Local Signing」/); // 别的系统读不出编号，更早就停下
});
