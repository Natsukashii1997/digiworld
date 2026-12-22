// 资产详情：个人改版的固定来源、工作流部署包导出（派单 151 切片 1；#172 改写）。
// 核对和采用来源更新的界面与接口已下线，对应断言随之去掉；来源展示的长标题边界、部署包内容与失败处理照旧核对。
// 资产全部合成并直接写进隔离主库；不挂载、不安装、不执行。
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { unzipSync, strFromU8 } from "fflate";
import { fixture } from "./fixture.mjs";
import { seed, makeAsset, current, revise } from "../src/store.js";
import { geometry, axe, motion } from "./ui-v14-checks.mjs";
const { chromium } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_MODULE ||
    "/Users/nat/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright",
);
const browser = await chromium.launch(), errors = [];
const button = (p, name) => p.getByRole("button", { name, exact: true });
let app;

async function open(width, long = false) {
  app = await fixture({ discovery: { skillSourceReader: () => assert.fail("本专项不读本机来源") } });
  // 窄屏用长标题核对抽屉不被撑破：来源是标题上限 200 字以内的连续英文，个人改版是带空格的长标题。
  const title = long ? "EnglishWithoutSpaces".repeat(9) : "合成来源技能";
  assert.ok(title.length <= 200);
  const original = makeAsset({ type: "Skill", title, files: [
    { path: "synthetic", data: new Uint8Array(), text: false, directory: true, mode: 0o755 },
    { path: "synthetic/SKILL.md", data: "---\nname: synthetic-review\n---\n合成正文", text: true, mode: 0o644 },
    { path: "synthetic/run.sh", data: "#!/bin/sh\nprintf synthetic", text: true, mode: 0o755 },
    { path: "synthetic/raw.bin", data: new Uint8Array([0, 128, 255]), text: false },
  ] });
  const old = current(original), source = revise(original, { title: "合成来源技能新版", content: "合成新版" });
  const child = {
    ...makeAsset({ type: "Skill", title: "合成个人版" + (long ? Array(4).fill("EnglishWithoutSpaces").join(" ") : ""), files: structuredClone(old.files) }),
    origin: { kind: "derived", assetId: source.id, versionId: old.id },
  };
  const prompt = makeAsset({ type: "Prompt", title: "合成提示词", content: "保留原文\r\n不改变输入" });
  const workflow = makeAsset({ type: "Workflow", title: "合成部署流程", content: "先核对，再运行",
    references: [{ assetId: source.id, versionId: old.id }, { assetId: prompt.id, versionId: current(prompt).id }] });
  await app.repository.write({ ...seed(), assets: [source, prompt, workflow] }, { initialize: true });
  await app.repository.updateAssets((assets) => [...assets, child], { expectedRevision: (await app.repository.read()).revision });
  const context = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: "reduce" });
  const p = await context.newPage();
  p.setDefaultTimeout(10000);
  p.on("pageerror", (e) => errors.push(e.message));
  return { p, source, child, prompt, workflow, old };
}
// Skill 与工作流不在资产仓库网格里（数据保留）：先核对网格，再从首页「资产仓库」列表打开详情。
async function openDetail(p, asset) {
  const title = current(asset).title;
  await p.goto(app.url + "/#assets");
  await p.locator(".asset-card").first().waitFor();
  assert.equal(await button(p, "查看 " + title).count(), 0, `${title} 不应出现在资产仓库网格`);
  await p.goto(app.url + "/#home");
  await button(p, "打开资产：" + title).click();
  const d = p.getByRole("dialog", { name: "资产详情", exact: true });
  await d.waitFor();
  return d;
}
async function closeDetail(p, d) {
  await p.keyboard.press("Escape");
  await d.waitFor({ state: "detached" });
}
async function finish(p) {
  await p.context().close();
  await app.close();
  app = null;
}

try {
  for (const width of [320, 390, 1440]) {
    const { p, source, child, prompt, workflow, old } = await open(width, width !== 1440);
    const before = await app.repository.read();
    let d = await openDetail(p, child);
    const origin = d.getByRole("region", { name: "Skill 来源", exact: true });
    assert.ok((await origin.innerText()).includes(`${old.title} · v1.0`), "固定初始来源版本，不跟随来源新版");
    for (const name of ["核验来源更新", "确认已采用此来源"]) assert.equal(await button(d, name).count(), 0, name);
    await geometry(p, "[role=dialog]", `${width} 个人改版来源`);
    await axe(p, `${width} 个人改版来源`);
    await closeDetail(p, d);

    d = await openDetail(p, workflow);
    await geometry(p, "[role=dialog]", `${width} 工作流部署入口`);
    await axe(p, `${width} 部署入口`);
    const downloading = p.waitForEvent("download");
    await button(d, "导出部署包").click();
    const entries = unzipSync(await readFile(await (await downloading).path()));
    const root = `workflow-${workflow.id}-${current(workflow).id}`;
    const manifest = JSON.parse(strFromU8(entries[root + "/manifest.json"]));
    assert.equal(manifest.kind, "workflow-deployment");
    assert.ok(!Object.keys(entries).some((name) => name.endsWith(".zip")), "Skill 直接展开，不套 ZIP");
    assert.equal(strFromU8(entries[`${root}/assets/prompts/${prompt.id}/${current(prompt).id}.md`]), current(prompt).content);
    const skillRoot = `${root}/assets/skills/${source.id}/${old.id}/synthetic`;
    assert.equal(strFromU8(entries[`${skillRoot}/SKILL.md`]), "---\nname: synthetic-review\n---\n合成正文", "保留固定旧 Skill 版本");
    assert.deepEqual([...entries[`${skillRoot}/raw.bin`]], [0, 128, 255]);
    for (const file of manifest.files) if (!file.directory)
      assert.equal(createHash("sha256").update(entries[root + "/" + file.path]).digest("hex"), file.sha256);
    const after = await app.repository.read();
    assert.deepEqual(after.assets, before.assets, "查看和导出不改资产");
    assert.equal(after.assetActivity?.length || 0, 0, "下载不伪称已经使用或安装");
    if (width === 390) await motion(p, "[role=dialog]");
    await finish(p);
  }

  const { p, prompt, workflow } = await open(390);
  const d = await openDetail(p, workflow);
  await app.repository.updateAssets((assets) => assets.map((a) => (a.id === prompt.id ? { ...a, archived: true } : a)),
    { expectedRevision: (await app.repository.read()).revision });
  let downloads = 0;
  p.on("download", () => downloads++);
  await button(d, "导出部署包").click();
  await d.getByRole("alert").filter({ hasText: "引用资产已归档" }).waitFor();
  assert.equal(downloads, 0, "不可用依赖不生成半包");
  await geometry(p, "[role=dialog]", "390 部署失败");
  await axe(p, "部署失败");
  await finish(p);
  assert.deepEqual(errors, []);
  console.log("PASS 资产详情切片1：固定来源版本与长标题边界、真正展开的部署包、固定旧版与二进制 SHA、缺依赖拒绝、44px、320/390/1440 逐元素、axe、运行中 reduce");
} finally {
  if (app) await app.close();
  await browser.close();
}
