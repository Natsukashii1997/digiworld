// Agent 页、规则页的文字对比度达到 WCAG AA（4.5）。其余核对在 accessibility.mjs。
// 用合成家目录，不读本机真实的 ~/.claude、~/.codex。
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import { fixture } from "./fixture.mjs";
import { settle } from "./ui-v14-checks.mjs";
import { readCockpitAgents } from "../server/cockpit-agents.mjs";
import { readCockpitRules } from "../server/cockpit-rules.mjs";

const synthetic = await realpath(await mkdtemp(join(tmpdir(), "cockpit-contrast-"))), home = join(synthetic, "home");
await mkdir(join(home, ".claude"), { recursive: true });
await writeFile(join(home, ".claude", "CLAUDE.md"), "# 合成指令\n\n## 1. 合成章节\n只用于浏览器测试。\n");
const app = await fixture({ discovery: {
  cockpitAgents: () => readCockpitAgents({ home }),
  cockpitRules: () => readCockpitRules({ home, git: async () => null }),
} });
const browser = await chromium.launch(), failed = [];
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const pages = { agents: page.getByRole("region", { name: "Claude Code 档案" }), rules: page.getByRole("heading", { name: "问题与变更" }) };
  for (const [id, ready] of Object.entries(pages)) {
    await page.goto(`${app.url}/#${id}`);
    await ready.waitFor();
    await settle(page);
    const { violations } = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
    for (const n of violations.flatMap((v) => v.nodes)) failed.push(`${id} ${n.target.join(" ")}：${n.any[0].data.fgColor} 对 ${n.any[0].data.bgColor} 为 ${n.any[0].data.contrastRatio}`);
  }
  assert.deepEqual(failed, [], "Agent 页与规则页文字对比度");
  console.log("PASS Agent 页与规则页文字对比度达到 WCAG AA");
} finally {
  await browser.close();
  await app.close();
  await rm(synthetic, { recursive: true, force: true });
}
