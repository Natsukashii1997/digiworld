// 历史 Skill 的只读收录（#172 改写）：收录、个人改版、核对来源更新的界面和接口都已下线，已有记录仍要能看来源、能完整导出 ZIP
// （DECIDED 2026-11-20「导出 ZIP」）。来源记录用 tests/fixtures/agent-skill-records.json：下线前的代码在合成目录里真实跑出的
// 本机来源和个人改版；另加一份带二进制、执行权限和空目录的完整包。都直接写进隔离的测试主库，不走已下线的写接口。
import { fixture } from "./fixture.mjs";
import { ids, records, relocate, RETIRED_POSTS } from "./agent-skill-fixture.mjs";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import AxeBuilder from "@axe-core/playwright";
import { seed, current, makeAsset } from "../src/store.js";
import { parse } from "../src/serialization.js";
import { fileBytes, readSkillZip } from "../src/skill-package.js";

const { chromium } = createRequire(import.meta.url)(
  process.env.PLAYWRIGHT_MODULE ||
    "/Users/nat/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright",
);
const record = (id) => parse(relocate(JSON.stringify(records.state.assets.find((asset) => asset.id === id)), "/synthetic"));
const local = record(ids.localL1), source = record(ids.skillS1), derived = record(ids.derivedV);
const entry = "---\nname: sample\ndescription: 合成来源测试\n---\n# 完整 Skill 原文\n保留所有资源。\n";
const packed = {
  ...makeAsset({
    type: "Skill", title: "本机收录验收", content: entry,
    files: [
      { path: "sample", data: new Uint8Array(), text: false, directory: true, mode: 0o755 },
      { path: "sample/SKILL.md", data: entry, text: true, mode: 0o644 },
      { path: "sample/参考/说明.md", data: "中文参考", text: true, mode: 0o644 },
      { path: "sample/run.sh", data: "#!/bin/sh\nexit 0\n", text: true, mode: 0o755 },
      { path: "sample/raw.bin", data: new Uint8Array([0, 128, 255, 10]), text: false, mode: 0o644 },
    ],
  }),
  origin: local.origin,
};
const app = await fixture();
let browser;
try {
  // 有来源的记录只能追加，不能随初始化写入，所以分两步。
  await app.repository.write({ ...seed(), assets: [source] }, { initialize: true });
  await app.repository.updateAssets((assets) => [...assets, local, derived, packed], {
    expectedRevision: (await app.repository.read()).revision,
  });
  const before = await app.repository.read();
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce", acceptDownloads: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [], retired = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname.replace(/^\/api/, "");
    if (RETIRED_POSTS.includes(path) || path === "/skill-sources/discover") retired.push(path);
  });

  await page.goto(app.url + "/#assets");
  await page.getByRole("heading", { name: "资产仓库" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "收录本机 Skill" }).count(), 0);
  // Skill 页只读展示 my-skills 登记的 skill，历史 Skill 不在网格里（数据保留）。
  await page.getByRole("group", { name: "资产类型" }).getByRole("button", { name: /^Skill/ }).click();
  await page.getByText("读不到 my-skills", { exact: true }).waitFor();
  for (const asset of [source, local, derived, packed])
    assert.equal(await page.getByRole("button", { name: `查看 ${current(asset).title}`, exact: true }).count(), 0);
  console.log("PASS 资产仓库无本机 Skill 收录入口，历史 Skill 不在网格里");

  // 从首页「资产仓库」列表打开详情。
  const detail = page.getByRole("dialog", { name: "资产详情", exact: true });
  const origin = detail.getByRole("region", { name: "Skill 来源", exact: true });
  async function open(asset) {
    await page.goto(app.url + "/#home");
    await page.locator(".hx-mod-a").getByRole("button", { name: "打开资产：" + current(asset).title, exact: true }).click();
    await detail.getByRole("region", { name: "只读收录", exact: true }).waitFor();
  }
  async function close() {
    await page.keyboard.press("Escape");
    await detail.waitFor({ state: "detached" });
  }
  // 导出的 ZIP 逐项核对路径、字节、目录和权限。
  async function exported(asset) {
    const downloading = page.waitForEvent("download");
    await detail.getByRole("button", { name: "导出 ZIP", exact: true }).click();
    const bundle = readSkillZip(new Uint8Array(await readFile(await (await downloading).path())));
    const shape = (files) => files.map((f) => ({ path: f.path, bytes: [...fileBytes(f)], directory: !!f.directory, mode: f.mode }))
      .sort((a, b) => (a.path < b.path ? -1 : 1));
    assert.deepEqual(shape(bundle.files), shape(current(asset).files));
    return bundle;
  }

  await open(local);
  const localText = await origin.innerText();
  assert.match(localText, /历史来源[\s\S]*本机初始收录/);
  assert.ok(localText.includes(local.origin.location), "显示收录时的位置");
  assert.ok(localText.includes("初始指纹 · " + local.origin.fingerprint));
  assert.match(localText, /不代表当前目录内容或安装状态/);
  await exported(local);
  await close();
  await open(packed);
  assert.equal((await exported(packed)).content, entry);
  console.log("PASS 本机来源如实显示位置、指纹和说明；导出 ZIP 的路径、字节、权限与主库一致");

  await close();
  await open(derived);
  const originalIndex = source.versions.findIndex((v) => v.id === derived.origin.versionId);
  const derivedText = await origin.innerText();
  assert.ok(derivedText.includes(`${source.versions[originalIndex].title} · v${originalIndex + 1}.0`), "固定来源版本，不跟随最新版");
  assert.ok(derivedText.includes(`${derived.origin.assetId} / ${derived.origin.versionId}`));
  await exported(derived);
  // 只读收录：没有编辑、再改版、核对或采用来源更新的入口。
  for (const name of ["编辑资产", "创建个人改版", "核验来源更新", "确认已采用此来源"])
    assert.equal(await detail.getByRole("button", { name, exact: true }).count(), 0, name);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width} 页面横向溢出`);
    assert.deepEqual((await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations, [], `${width} axe`);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await origin.getByRole("button", { name: "查看来源资产", exact: true }).click();
  await detail.getByRole("heading", { name: current(source).title, exact: true }).first().waitFor();
  console.log("PASS 个人改版显示固定来源版本并能打开来源资产；没有改写入口；三宽无溢出、axe 通过");

  assert.deepEqual((await app.repository.read()).assets, before.assets, "查看和导出不改资产");
  assert.deepEqual(retired, [], "页面不调用已下线的写接口，也不扫描目录");
  assert.deepEqual(errors, []);
  console.log("skill-source-browser PASS");
} finally {
  await browser?.close();
  await app.close();
}
