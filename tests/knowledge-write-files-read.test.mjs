// 候选写回已下线（#163），knowledge-write-files 只剩 inspect / preview，给写回记录的 history、check 核对旧目标用。
// 这里钉住它们的安全边界：只认指定待整理目录、链接和非本人真实目录一律拒绝、目录被替换后身份变化、知识库身份变化即拒绝。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createKnowledgeFiles } from "../server/knowledge-files.mjs";
import { createKnowledgeWriteFiles } from "../server/knowledge-write-files.mjs";

async function fixture(run) {
  const base = await fs.realpath(await fs.mkdtemp(join(tmpdir(), "guiji-write-read-")));
  const root = join(base, "vault");
  await fs.mkdir(join(root, "00 待整理/工作/个人"), { recursive: true });
  const source = await createKnowledgeFiles().inspectRoot(root);
  try { await run({ base, root, source, files: createKnowledgeWriteFiles() }); }
  finally { await fs.rm(base, { recursive: true, force: true }); }
}

test("inspect / preview 只认指定待整理目录：越界、穿越、隐藏文件拒绝；已有文件不能当新目标", () =>
  fixture(async ({ source, files, root }) => {
    for (const path of ["../其他.md", "GET NOTES/原文.md", "00 待整理/工作/个人/../其他.md", "00 待整理/工作/个人/.隐藏.md", "00 待整理/其他/a.md"]) {
      await assert.rejects(files.preview(source, path), path);
      await assert.rejects(files.inspect(source, path), path);
    }
    const path = "00 待整理/工作/个人/方法.md";
    assert.equal(await files.inspect(source, path), null);
    const target = await files.preview(source, path);
    assert.equal(target.path, path);
    await fs.writeFile(join(root, path), "# 待整理\n原文\n");
    const seen = await files.inspect(source, path);
    assert.equal(seen.content, "# 待整理\n原文\n");
    assert.equal(seen.parentIdentity, target.parentIdentity);
    await assert.rejects(files.preview(source, path), /已存在/);
  }));

test("链接文件、链接目录拒绝读取；目录被替换后身份与指纹都变化", () =>
  fixture(async ({ base, source, files, root }) => {
    const path = "00 待整理/工作/个人/链接.md";
    await fs.writeFile(join(base, "外部.md"), "外部内容");
    await fs.symlink(join(base, "外部.md"), join(root, path));
    await assert.rejects(files.inspect(source, path));
    await assert.rejects(files.preview(source, path));
    await fs.unlink(join(root, path));

    const real = "00 待整理/工作/个人/同字节.md";
    await fs.writeFile(join(root, real), "内容");
    const before = await files.inspect(source, real);
    await fs.rename(join(root, "00 待整理/工作/个人"), join(root, "旧目录"));
    await fs.mkdir(join(root, "00 待整理/工作/个人"));
    await fs.writeFile(join(root, real), "内容");
    const after = await files.inspect(source, real);
    assert.equal(after.sha256, before.sha256, "字节相同");
    assert.notEqual(after.parentIdentity, before.parentIdentity, "目录换了一个");
    assert.notEqual(after.fingerprint, before.fingerprint, "同字节文件在新目录里不能冒充旧目标");

    await fs.rm(join(root, "00 待整理/工作/个人"), { recursive: true });
    await fs.symlink(join(root, "旧目录"), join(root, "00 待整理/工作/个人"));
    await assert.rejects(files.inspect(source, real), (e) => e.status === 403);
    await assert.rejects(files.preview(source, "00 待整理/工作/个人/新.md"), (e) => e.status === 403);
  }));

test("知识库身份不符时拒绝；目录不存在如实报 404", () =>
  fixture(async ({ source, files, root }) => {
    await assert.rejects(files.inspect({ ...source, identity: "0".repeat(64) }, "00 待整理/工作/个人/a.md"), (e) => e.status === 409);
    await assert.rejects(files.preview({ ...source, identity: "0".repeat(64) }, "00 待整理/工作/个人/a.md"), (e) => e.status === 409);
    await fs.rm(join(root, "00 待整理/工作/个人"), { recursive: true });
    await assert.rejects(files.preview(source, "00 待整理/工作/个人/a.md"), (e) => e.status === 404);
  }));
