// 完整备份不收 REA 原始证据（reverse-evidence/）：逆向启动删掉后，status 的诊断文件、precheck 的临时目录
// 和历史运行留下的原始证据仍写在这个目录里，排除规则照旧有效。原来这条断言挂在已删的启动用例里（#165 审查 DW165-P2-01）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packDirectory } from '../server/full-backup.mjs';

test('完整备份跳过 reverse-evidence 下的原始证据，并写明原因；同目录外的普通文件照常收录', async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'backup-reverse-evidence-')));
  try {
    await mkdir(join(directory, 'reverse-evidence', 'run-synthetic', 'rea'), { recursive: true, mode: 0o700 });
    await writeFile(join(directory, 'reverse-evidence', 'run-synthetic', 'rea', 'analysis.json'), '{"synthetic":true}', { mode: 0o600 });
    await writeFile(join(directory, 'reverse-evidence', 'status.json'), '{}', { mode: 0o600 });
    await writeFile(join(directory, 'synthetic-kept.json'), '{"kept":true}', { mode: 0o600 });
    const { manifest } = await packDirectory(directory);
    assert.ok(!manifest.files.some((f) => f.path.startsWith('reverse-evidence/')), '原始证据不进备份');
    assert.match(manifest.skipped.find((x) => x.path === 'reverse-evidence').reason, /原始证据/);
    assert.ok(manifest.files.some((f) => f.path === 'synthetic-kept.json'), '普通文件照常收录');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
