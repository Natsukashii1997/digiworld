// 不用浏览器就能核对的几处修复。
import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { randomBytes } from "node:crypto";
import { build } from "esbuild";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fixture } from "./fixture.mjs";
import { seed } from "../src/store.js";
import { lineCount } from "../server/cockpit-read.mjs";
import { createFullBackup, inspectBackup } from "../server/full-backup.mjs";
import { createFloatingNotes } from "../src/floating-notes-store.js";

test("行数：末尾换行不另算一行", () => {
  assert.equal(lineCount("a\nb\n"), 2);
  assert.equal(lineCount("a\nb"), 2);
  assert.equal(lineCount("a\n\n"), 2);
  assert.equal(lineCount("a\r\n"), 1);
  assert.equal(lineCount(""), 0);
});

test("主库修订号单独可读，与整库一致；没建库时为 0", async (t) => {
  const app = await fixture();
  t.after(() => app.close());
  assert.equal(await app.repository.revision(), 0);
  await app.repository.write(seed(), { initialize: true });
  assert.equal(await app.repository.revision(), (await app.repository.read()).revision);
});

test("生成完整备份期间主线程照常响应，结果可核对", async (t) => {
  const app = await fixture();
  t.after(() => app.close());
  await app.repository.write(seed(), { initialize: true });
  // 8 MB 难压缩的数据，原来的同步压缩会让主线程停住几百毫秒以上。
  await writeFile(join(app.repository.directory, "合成.bin"), randomBytes(4 * 1024 * 1024).toString("hex"));
  let last = performance.now(), longest = 0;
  const beat = setInterval(() => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; }, 5);
  const service = createFullBackup(app.repository), started = performance.now();
  const { bytes, manifest } = await service.create();
  const spent = performance.now() - started;
  clearInterval(beat);
  assert.ok(manifest.files.some((file) => file.path === "合成.bin"));
  assert.equal(inspectBackup(bytes).manifest.files.length, manifest.files.length);
  assert.ok(longest < spent / 2, `总共 ${Math.round(spent)}ms，主线程最长停 ${Math.round(longest)}ms`);
  await assert.rejects(service.preview({ bytes: new Uint8Array([1, 2, 3]) }), (error) => error.status === 400 && /无法解压/.test(error.message));
});

test("悬浮便签：同样的草稿不重复写本机草稿区，内容变了、上次没写成都照写", async () => {
  const saves = [];
  let broken = false;
  const record = { id: "n1", at: "2026-12-25T00:00:00Z", text: "草稿", format: "md1", base: { text: "原文", format: "md1" }, dirty: true };
  const store = createFloatingNotes({
    api: async () => { throw Error("合成：连不上"); }, identity: async () => { throw Error("合成：连不上"); },
    storage: { load: async () => ({ version: 1, rootIdentity: "a".repeat(64), records: [structuredClone(record)] }), save: async (value) => { if (broken) throw Error("合成：写不进"); saves.push(value); } },
  });
  await store.init();
  await store.persist();
  await store.save("n1");
  assert.equal(saves.length, 0, "和载入时一样，不写");
  store.change("n1", { text: "草稿二", format: "md1" });
  await store.persist(); await store.persist();
  assert.equal(saves.length, 1, "改了写一次");
  broken = true;
  store.change("n1", { text: "草稿三", format: "md1" });
  await assert.rejects(store.persist());
  broken = false;
  await store.persist();
  assert.equal(saves.at(-1).records[0].text, "草稿三", "上次没写成，再写");
});

test("安全体检：Git 状态没查到时不说「未发现问题」", async () => {
  const out = join(import.meta.dirname, "../test-results/product-fixes");
  await mkdir(out, { recursive: true });
  await build({ absWorkingDir: join(import.meta.dirname, ".."), entryPoints: ["src/ProjectStatus.jsx"], outfile: join(out, "ProjectStatus.mjs"), bundle: true, platform: "node", format: "esm", packages: "external", loader: { ".css": "empty" }, logLevel: "silent" });
  const { SafetyBlock } = await import(pathToFileURL(join(out, "ProjectStatus.mjs")));
  const unknown = renderToStaticMarkup(React.createElement(SafetyBlock, { safety: { issues: [], checks: { git: { state: "unknown", message: "读取超时" } } } }));
  assert.match(unknown, /没查到，状态未知/);
  assert.doesNotMatch(unknown, /未发现问题/);
});

test("样式不在整页根节点上用 :has：否则每个页面一有变动就要把整页样式重算一遍", async () => {
  const { readdir, readFile } = await import("node:fs/promises"), { join } = await import("node:path");
  const src = join(import.meta.dirname, "../src"), found = [];
  for (const name of (await readdir(src, { recursive: true })).filter((file) => file.endsWith(".css")))
    for (const rule of (await readFile(join(src, name), "utf8")).match(/(?:^|[\s,}])(?:html|body|:root|#root)[^\s,{>+~]*:has\([^{]*/g) ?? []) found.push(`${name}：${rule.trim()}`);
  assert.deepEqual(found, []);
});
