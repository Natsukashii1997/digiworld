// 存档点只读部分：工作区统计、只读判定、提交与标签、云端分页、预检读取上限。创建存档点（preview / confirm）的用例随实现删除（#170），
// 旧操作记录的查询与核对见 savepoint-relay-desk-calendar-records.test.mjs。
import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { openRepository } from "../server/repository.mjs";
import { projectDirectory } from "../server/project-context.mjs";
import { createSavepoints } from "../server/savepoints.mjs";
import {
  createSavepointGit,
  savepointGitArgs,
} from "../server/savepoint-git.mjs";
import { readOnlyGhArgs } from "../server/project-github.mjs";
import { seed } from "../src/store.js";
const exec = promisify(execFile),
  identity = [
    "-c",
    "user.name=合成测试",
    "-c",
    "user.email=fixture@example.invalid",
  ],
  run = createSavepointGit({ identity, globalConfig: "/dev/null" });
async function fixture({ nogit = false } = {}) {
  const base = await mkdtemp(join(tmpdir(), "guiji-savepoints-")),
    root = join(base, "project"),
    data = join(base, "data");
  await mkdir(root);
  await mkdir(data);
  const git = async (args) =>
    (
      await exec(
        "/usr/bin/git",
        [
          ...identity,
          "-c",
          "core.hooksPath=/dev/null",
          "-c",
          "commit.gpgSign=false",
          ...args,
        ],
        {
          cwd: root,
          env: {
            ...process.env,
            GIT_CONFIG_GLOBAL: "/dev/null",
            GIT_CONFIG_NOSYSTEM: "1",
          },
        },
      )
    ).stdout;
  await writeFile(join(root, "README.md"), "initial\n");
  if (!nogit) {
    await git(["init", "--template=", "--initial-branch=main"]);
    await git(["add", "README.md"]);
    await git(["commit", "-m", "WB-20261001-1 · initial"]);
    await writeFile(join(root, "README.md"), "updated\n");
  }
  const dir = await projectDirectory([base], root),
    repository = await openRepository(data),
    state = seed();
  await repository.write(state, { initialize: true });
  await repository.updateConnections(() => ({
    roots: [base],
    projects: [
      {
        id: "test-project",
        name: "合成项目",
        kind: "Git",
        localPaths: [root],
        active: true,
        locations: [{ path: root, status: "present", identity: dir.identity }],
        repoKey: "",
        identityConflict: false,
      },
    ],
    agents: [],
    github: { status: "not_connected", login: "", message: "", at: "" },
    errors: [],
    truncated: false,
    projectScannedAt: new Date().toISOString(),
    agentScannedAt: "",
  }));
  const service = createSavepoints(repository, { run });
  return {
    base,
    root,
    repository,
    service,
    git,
    async close() {
      await rm(base, { recursive: true, force: true });
    },
  };
}
test("inspect worktree statistics and Current header", async () => {
  const f = await fixture();
  try {
    await mkdir(join(f.root, "src"));
    await writeFile(join(f.root, "src/new.js"), "line1\nline2\n");
    await writeFile(
      join(f.root, "CURRENT.md"),
      "| state_id | WB-20261006-7 |\n| 当前任务 | 测试存档 |\n",
    );
    const v = await f.service.inspect({ projectId: "test-project" });
    assert.equal(v.state, "main");
    assert.equal(v.stats.added, 2);
    assert.equal(v.stats.modified, 1);
    assert.equal(v.ahead, null);
    assert.equal(v.current.fields.stateId, "WB-20261006-7");
    assert.equal(v.current.task, "测试存档");
    assert.equal(v.readOnly, false);
  } finally {
    await f.close();
  }
});
test("credentials, large file and symlink blocked, ignored file excluded", async () => {
  const f = await fixture();
  try {
    await writeFile(join(f.root, ".gitignore"), "ignored.txt\n");
    await writeFile(join(f.root, "ignored.txt"), "not listed");
    await writeFile(join(f.root, ".env"), "password=synthetic-secret-value\n");
    await writeFile(join(f.root, "big.bin"), Buffer.alloc(51 * 1024 * 1024));
    await symlink("README.md", join(f.root, "link"));
    const v = await f.service.inspect({ projectId: "test-project" });
    assert.ok(!v.files.some((x) => x.path === "ignored.txt"));
    for (const name of [".env", "big.bin", "link"]) {
      const x = v.files.find((x) => x.path === name);
      assert.ok(x.blocked);
      assert.equal(x.selected, false);
    }
    assert.ok(!JSON.stringify(v).includes("synthetic-secret-value"));
  } finally {
    await f.close();
  }
});
test("detached, custom filter, submodule and merge conflict are read-only", async () => {
  for (const kind of ["detached", "filter", "submodule", "merge"]) {
    const f = await fixture();
    try {
      if (kind === "detached") await f.git(["checkout", "--detach"]);
      if (kind === "filter")
        await f.git(["config", "filter.evil.clean", "touch /should-never-run"]);
      if (kind === "submodule")
        await f.git([
          "update-index",
          "--add",
          "--cacheinfo",
          "160000," + (await f.git(["rev-parse", "HEAD"])).trim() + ",sub",
        ]);
      if (kind === "merge")
        await writeFile(
          join(f.root, ".git/MERGE_HEAD"),
          (await f.git(["rev-parse", "HEAD"])).trim(),
        );
      const r = await f.service.inspect({ projectId: "test-project" });
      assert.equal(r.readOnly, true);
      assert.ok(r.reason, kind);
    } finally {
      await f.close();
    }
  }
});
test("arbitrary Git and gh write shapes rejected before invocation", () => {
  for (const args of [
    ["push"],
    ["fetch"],
    ["reset", "--hard"],
    ["checkout", "main"],
    ["rebase"],
    ["stash"],
    ["config", "user.name", "x"],
    ["add", "-A", "--", "../x"],
    ["commit", "--amend"],
    // 创建存档点下线后，写入项目的这三种形状也不再放行（#170）。
    ["add", "-A", "--", "README.md"],
    ["commit", "--only", "--no-gpg-sign", "-m", "x", "--", "README.md"],
    ["hash-object", "--path=README.md", "--stdin"],
    ["diff", "--ext-diff"],
  ])
    assert.throws(() => savepointGitArgs(args));
  readOnlyGhArgs([
    "api",
    "--method",
    "GET",
    "--hostname",
    "github.com",
    "repos/a/b/commits?per_page=20&page=1",
  ]);
  for (const args of [
    [
      "api",
      "--method",
      "POST",
      "--hostname",
      "github.com",
      "repos/a/b/commits",
    ],
    [
      "api",
      "--method",
      "GET",
      "--hostname",
      "github.com",
      "repos/a/b/contents/private",
    ],
  ])
    assert.throws(() => readOnlyGhArgs(args));
});
test("Git metadata parent links are read-only without touching the outside target", async () => {
  for (const name of ["refs", "logs", "objects"]) {
    const f = await fixture();
    try {
      const external = join(f.base, "outside");
      await mkdir(external);
      await writeFile(join(external, "marker"), "unchanged");
      await rm(join(f.root, ".git", name), { recursive: true, force: true });
      await symlink(external, join(f.root, ".git", name));
      const v = await f.service.inspect({ projectId: "test-project" });
      assert.equal(v.readOnly, true);
      assert.equal(
        await readFile(join(external, "marker"), "utf8"),
        "unchanged",
      );
    } finally {
      await f.close();
    }
  }
});
test("quoted filenames, nested deletions and annotated tag point at the right commit", async () => {
  const f = await fixture();
  try {
    await mkdir(join(f.root, "nested"));
    await writeFile(join(f.root, "nested/file.txt"), "nested");
    await f.git(["add", "nested"]);
    await f.git(["commit", "-m", "nested baseline"]);
    await rm(join(f.root, "nested"), { recursive: true });
    await writeFile(join(f.root, 'a "quoted" file.txt'), "quoted\n");
    await f.git(["add", "--", "nested/file.txt", 'a "quoted" file.txt']);
    await f.git(["commit", "-m", "quoted and deleted"]);
    await f.git(["tag", "-a", "v-test", "-m", "annotated"]);
    const v = await f.service.inspect({ projectId: "test-project" });
    assert.deepEqual(v.commits[0].tags, ["v-test"]);
    assert.equal(
      v.commits[0].files.find((x) => x.path === 'a "quoted" file.txt').kind,
      "A",
    );
    assert.equal(
      v.commits[0].files.find((x) => x.path === "nested/file.txt").kind,
      "D",
    );
  } finally {
    await f.close();
  }
});
test("cloud missing fields and wrong SHA fail; bounded valid pages report partial", async () => {
  const f = await fixture();
  try {
    await f.repository.updateConnections((c) => ({
      ...c,
      projects: c.projects.map((p) => ({
        ...p,
        localPaths: [],
        locations: [],
        repoKey: "synthetic/cloud",
      })),
    }));
    const hash = "a".repeat(40),
      commit = {
        sha: hash,
        commit: {
          message: "cloud commit",
          committer: { date: "2026-10-06T01:00:00Z" },
        },
      },
      file = {
        filename: "src/a.js",
        status: "added",
        additions: 1,
        deletions: 0,
      };
    for (const bad of [
      { ...commit },
      { ...commit, sha: "b".repeat(40), files: [] },
      { ...commit, files: [{ ...file, additions: -1 }] },
    ]) {
      const svc = createSavepoints(f.repository, {
        run,
        gh: async () => JSON.stringify(bad),
      });
      await assert.rejects(
        svc.detail({ projectId: "test-project", hash }),
        /不完整/,
      );
    }
    const svc = createSavepoints(f.repository, {
      run,
      gh: async (args) =>
        JSON.stringify(
          args.at(-1).includes("tags?")
            ? Array.from({ length: 100 }, (_, i) => ({
                name: "v" + i,
                commit: { sha: hash },
              }))
            : args.at(-1).includes("commits?")
              ? Array(20).fill(commit)
              : { ...commit, files: Array(300).fill(file) },
        ),
    });
    assert.equal(
      (await svc.detail({ projectId: "test-project", hash })).partial,
      true,
    );
    const v = await svc.inspect({ projectId: "test-project" });
    assert.equal(v.hasMore, true);
    assert.equal(v.tagPartial, true);
    assert.equal(v.readOnly, true);
    const malformed = createSavepoints(f.repository, {
      run,
      gh: async () => JSON.stringify([{ sha: hash }]),
    });
    await assert.rejects(
      malformed.inspect({ projectId: "test-project" }),
      /不完整/,
    );
  } finally {
    await f.close();
  }
});
test("preflight reads are bounded even when a file grows; ordinary 2MiB files remain selectable", async () => {
  const f = await fixture();
  try {
    const {readBoundedHandle, candidateFile} = await import('../server/savepoint-git.mjs');
    let read = 0;
    await assert.rejects(readBoundedHandle({async read(buffer,offset,length){buffer.fill(65,offset,offset+length);read+=length;return {bytesRead:length};}}, 65536), /读取上限/);
    assert.equal(read,65537,'growing handle consumes at most bound plus one probe byte');
    await writeFile(join(f.root,'ordinary.txt'), 'a'.repeat(2*1024*1024));
    const c=await candidateFile(f.root,'ordinary.txt');
    assert.equal(c.blocked,null);assert.equal(c.bytes,2*1024*1024);assert.equal(c.added,1);
  } finally {await f.close();}
});
test("large CURRENT keeps complete header and elapsed age preserves 25h/73h boundaries", async () => {
  const f=await fixture();
  try {
    await writeFile(join(f.root,'CURRENT.md'),'| 字段 | 当前值 |\n|---|---|\n| state_id | WB-20261006-191 |\n| 当前任务 | 合成完整头部任务 |\n| 唯一下一步 | 合成下一步 |\n\n'+'正文'.repeat(50000));
    const first=await f.service.inspect({projectId:'test-project'});
    assert.equal(first.current.fields.stateId,'WB-20261006-191');assert.equal(first.current.task,'合成完整头部任务');
    const last=Date.parse(first.last.at);
    for(const hours of [24,25,72,73]){
      const svc=createSavepoints(f.repository,{run,clock:()=>new Date(last+hours*3600000)});
      const v=await svc.inspect({projectId:'test-project'});
      assert.equal(v.days,Math.floor(hours/24));assert.equal(v.ageDays,hours/24);
      assert.equal(v.ageDays>1,hours>24);assert.equal(v.ageDays>3,hours>72);
    }
  } finally {await f.close();}
});
