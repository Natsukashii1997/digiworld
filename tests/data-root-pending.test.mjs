import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rename, mkdir, rm, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readDataRootIdentity } from '../server/data-root-identity.mjs';
import { startServer } from '../server/http.mjs';

async function roots(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'guiji-root-scope-')));
  const first = join(base, 'first'), second = join(base, 'second');
  await mkdir(first, { mode: 0o700 }); await mkdir(second, { mode: 0o700 });
  t.after(() => rm(base, { recursive: true, force: true }));
  return { base, first, second };
}

test('opaque root identity is stable for one directory, differs across roots and replacement, and fails closed if missing', async t => {
  const { base, first, second } = await roots(t);
  const firstId = await readDataRootIdentity(first), secondId = await readDataRootIdentity(second);
  assert.match(firstId, /^[a-f0-9]{64}$/);
  assert.equal(firstId, await readDataRootIdentity(first));
  assert.notEqual(firstId, secondId);
  assert.ok(!firstId.includes(base));
  await rename(first, join(base, 'old-first'));
  await mkdir(first, { mode: 0o700 });
  assert.notEqual(firstId, await readDataRootIdentity(first));
  await assert.rejects(readDataRootIdentity(join(base, 'absent')), /不可核验/);
});


test('/api/session publishes the same opaque root identity only after explicit session request', async t => {
  const { first } = await roots(t);
  const app = await startServer({ directory: first, port: 0 });
  t.after(() => app.close());
  const response = await fetch(app.url + '/api/session', {
    headers: { 'X-Workbench-Client': '1' },
  });
  assert.equal(response.status, 200);
  const value = await response.json();
  assert.equal(value.dataRootIdentity, await readDataRootIdentity(first));
  assert.match(value.dataRootIdentity, /^[a-f0-9]{64}$/);
  await chmod(first, 0o777);
  const unavailable = await fetch(app.url + '/api/session', {
    headers: { 'X-Workbench-Client': '1' },
  });
  assert.equal(unavailable.status, 200, 'legacy workspace remains available on identity failure');
  const fallback = await unavailable.json();
  assert.equal(fallback.dataRootIdentity, null);
  assert.match(fallback.dataRootIdentityError, /身份不可核验/);
});
