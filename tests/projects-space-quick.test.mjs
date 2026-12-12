// #174：项目空间先回上次的 GitHub 读数。GitHub 用合成 gh 与假时钟，不联网。
import test from "node:test";
import assert from "node:assert/strict";
import { createProjectGithub, PANEL_TTL_MS } from "../server/project-github.mjs";
import { spaceFixture } from "./projects-space-fixture.mjs";
import { macOnly, VOLUME_UUID } from "./mac-only.mjs";

function slowGh() {
  const runs = [];
  let gate = null, version = 1;
  const gh = async (args) => {
    runs.push(args[0]);
    if (gate) await gate.promise;
    if (args[0] === "api") return JSON.stringify({ default_branch: "main", private: true });
    if (args[0] === "issue") return JSON.stringify(Array.from({ length: version }, (_, k) => ({ number: k + 1, title: `第 ${k + 1} 条`, labels: [] })));
    return "[]";
  };
  return {
    gh, runs,
    hold() { let open; gate = { promise: new Promise((r) => { open = r; }) }; return () => { gate = null; open(); }; },
    bump() { version++; },
  };
}

test("forProject stale：过期先回上次的并标 stale，后台只查一次；不带 stale、点刷新、没缓存都照旧等查完", async () => {
  let now = 1_000_000;
  const fake = slowGh();
  const github = createProjectGithub(null, { gh: fake.gh, clock: () => now });
  const project = { repoKey: "tester/a" };
  // 没缓存：带 stale 也得等查完
  const first = await github.forProject(project, { stale: true });
  assert.equal(first.state, "ok");
  assert.equal(first.stale, undefined);
  assert.equal(first.issues.items.length, 1);
  const queries = () => fake.runs.filter((r) => r === "api").length;
  assert.equal(queries(), 1);
  // 没过期：直接回缓存，不查
  assert.equal((await github.forProject(project, { stale: true })).stale, undefined);
  assert.equal(queries(), 1);
  // 过期 + stale：马上回上次的，后台查
  now += PANEL_TTL_MS;
  fake.bump();
  const release = fake.hold();
  const within = (promise, ms = 2000) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error("没有马上返回")), ms).unref())]);
  const quick = await within(github.forProject(project, { stale: true }));
  assert.equal(quick.stale, true);
  assert.equal(quick.issues.items.length, 1, "先回上次的");
  assert.equal((await within(github.forProject(project, { stale: true }))).stale, true, "后台还没查完时仍回上次的");
  // 不带 stale：并到同一次后台查询上等结果
  const waiting = github.forProject(project);
  release();
  const fresh = await waiting;
  assert.equal(fresh.stale, undefined);
  assert.equal(fresh.issues.items.length, 2);
  assert.equal(queries(), 2, "后台只查了一次");
  // 点刷新：带 stale 也等查完
  fake.bump();
  const refreshed = await github.forProject(project, { refresh: true, stale: true });
  assert.equal(refreshed.stale, undefined);
  assert.equal(refreshed.issues.items.length, 3);
});

test("GET /api/projects-space：默认快速读（GitHub 过期先回上次的、标 refreshing），latest=1 与刷新照旧等查完", macOnly(VOLUME_UUID), async () => {
  const seen = [];
  let stale = true, failed = false;
  const github = {
    async forProject(project, options = {}) {
      seen.push(options);
      if (failed) return { state: "unknown", repoKey: project.repoKey, message: "合成：上次读取失败", fetchedAt: new Date().toISOString(), cached: true, ...(options.stale && stale ? { stale: true } : {}) };
      return { state: "ok", repoKey: project.repoKey, fetchedAt: new Date().toISOString(), cached: true,
        issues: { state: "ok", items: [], truncated: false }, openPrs: { state: "ok", items: [], truncated: false },
        ...(options.stale && stale ? { stale: true } : {}) };
    },
  };
  const app = await spaceFixture({ space: { github } });
  try {
    const quick = await app.call("/projects-space");
    assert.equal(quick.status, 200, JSON.stringify(quick.body));
    assert.equal(quick.body.refreshing, true);
    assert.ok(seen.length && seen.every((o) => o.stale === true && !o.refresh), JSON.stringify(seen));
    assert.equal(quick.body.items.find((i) => i.id === "collab").github.stale, true);

    seen.length = 0;
    const latest = await app.call("/projects-space?latest=1");
    assert.equal(latest.body.refreshing, undefined);
    assert.ok(seen.length && seen.every((o) => o.stale === undefined && o.refresh === false), JSON.stringify(seen));

    seen.length = 0;
    const refreshed = await app.call("/projects-space?refresh=1");
    assert.equal(refreshed.body.refreshing, undefined);
    assert.ok(seen.length && seen.every((o) => o.stale === undefined && o.refresh === true), JSON.stringify(seen));

    // 上次读取失败、这次先回旧结果的，同样标 refreshing（DW174-P2-01）
    failed = true;
    const failedQuick = await app.call("/projects-space");
    assert.equal(failedQuick.body.items.find((i) => i.id === "collab").github.state, "error");
    assert.equal(failedQuick.body.refreshing, true);
    failed = false;

    // GitHub 都没过期时，快速读也不标 refreshing
    stale = false;
    assert.equal((await app.call("/projects-space")).body.refreshing, undefined);
    // 关系页照旧等最新读数
    seen.length = 0;
    await app.call("/projects-space/relations");
    assert.ok(seen.every((o) => o.stale === undefined), JSON.stringify(seen));
  } finally {
    await app.close();
  }
});
