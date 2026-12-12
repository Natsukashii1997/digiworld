// Agent 终端配置只读解析。改写配置的计划随 Agent 配置写入下线删除（#167），原来测改写结果的用例
// 改为直接读这些写法（BOM、CRLF、行内表、流式映射等），确认读出的设置和改写前后一致。
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { inspectConfigDocument } from "../server/config-document.mjs";

const view = (agent, text) =>
  inspectConfigDocument(agent, text).fields.map(({ key, value, status }) => [key, status, value]);

test("Configuration keys never mutate JavaScript prototypes or become inherited settings", () => {
  const module = new URL("../server/config-document.mjs", import.meta.url).href;
  const result = spawnSync(process.execPath, [
    "--input-type=module",
    "-e",
    `import {inspectConfigDocument} from ${JSON.stringify(module)}; for (const text of ['__proto__.tui.animations = true\\n','tui.__proto__.animations = true\\n','__proto__ = {tui={animations=true}}\\n']) { const view=inspectConfigDocument('codex',text); if(view.fields.some(f=>f.status==='configured') || Object.hasOwn(Object.prototype,'tui') || Object.hasOwn(Object.prototype,'animations')) process.exit(12); }`,
  ]);
  assert.equal(result.status, 0);
});

test("Codex display settings are read without exposing comments or private text", () => {
  const text =
    '# 中文注释\r\nmodel = "private-sentinel"\r\n[tui]\r\nanimations = true # 保留\r\nshow_tooltips = false\r\n';
  const result = inspectConfigDocument("codex", text);
  assert.deepEqual(
    result.fields.map(({ key, value, status }) => ({ key, value, status })),
    [
      { key: "tui.animations", value: true, status: "configured" },
      { key: "tui.show_tooltips", value: false, status: "configured" },
    ],
  );
  assert.equal(JSON.stringify(result).includes("private-sentinel"), false);
});

test("A quoted dotted key is not the supported nested field", () => {
  assert.deepEqual(view("codex", 'tui.animations = true\n"tui.animations" = false # unrelated\n')[0],
    ["tui.animations", "configured", true]);
  assert.deepEqual(view("codex", '"tui.animations" = false\n')[0], ["tui.animations", "unset", null]);
});

test("A leading UTF-8 BOM and CRLF line endings are read", () => {
  assert.deepEqual(view("codex", "﻿# 中文🔒\r\n[tui]\r\nanimations = false # 保留\r\n")[0], ["tui.animations", "configured", false]);
  assert.deepEqual(view("codex", '﻿tui.animations = false\r\nmodel = "PRIVATE_SENTINEL"\r\n')[0], ["tui.animations", "configured", false]);
  assert.deepEqual(view("hermes", "﻿display:\r\n  show_reasoning: false\r\nmodel: PRIVATE_SENTINEL\r\n")[1], ["display.show_reasoning", "configured", false]);
});

test("Hermes refuses YAML merge/complex keys and PyYAML-incompatible one-letter booleans", () => {
  for (const text of [
    "<<: {display: {show_reasoning: true, bell_on_complete: true, custom: PRIVATE}}\n",
    "? [private,key]\n: value\ndisplay: {show_reasoning: true}\n",
    "? {private: key}\n: value\n",
  ])
    assert.throws(() => inspectConfigDocument("hermes", text));
  for (const raw of ["y", "Y", "n", "N"]) {
    const text = `display:\n  show_reasoning: ${raw}\n`;
    assert.equal(
      inspectConfigDocument("hermes", text).fields[1].status,
      "unsupported",
    );
  }
});

test("Invalid/private values, syntax and unsafe YAML constructs never leak into a view or error", () => {
  for (const [agent, text] of [
    ["codex", 'tui = "PRIVATE_SENTINEL"\n'],
    ["codex", '[tui]\nanimations = "PRIVATE_SENTINEL"\n'],
    ["hermes", "display: PRIVATE_SENTINEL\n"],
    ["hermes", 'display:\n  show_reasoning: "PRIVATE_SENTINEL"\n'],
  ]) {
    const result = inspectConfigDocument(agent, text);
    assert.equal(JSON.stringify(result).includes("PRIVATE_SENTINEL"), false);
    const key = agent === "codex" ? "tui.animations" : "display.show_reasoning";
    assert.equal(result.fields.find((f) => f.key === key).status, "unsupported");
  }
  for (const text of [
    "display: &a {show_reasoning: true}\ncopy: *a\n",
    "display:\n  show_reasoning: true\n  show_reasoning: false\n",
    "---\ndisplay: {}\n---\nsecret: PRIVATE_SENTINEL\n",
    "display: !bad PRIVATE_SENTINEL\n",
  ])
    assert.throws(
      () => inspectConfigDocument("hermes", text),
      (e) => !e.message.includes("PRIVATE_SENTINEL"),
    );
  assert.throws(
    () => inspectConfigDocument("codex", 'bad = "PRIVATE_SENTINEL'),
    (e) => !e.message.includes("PRIVATE_SENTINEL"),
  );
  assert.throws(() => inspectConfigDocument("claude-code", ""), /尚不支持/);
});

test("Empty, dotted, inline, nested and flow-map configurations are read field by field", () => {
  for (const [agent, text, expected] of [
    ["codex", '# keep\nmodel="secret"\n', [["tui.animations", "unset", null], ["tui.show_tooltips", "unset", null]]],
    ["codex", "tui.show_tooltips = true\n", [["tui.animations", "unset", null], ["tui.show_tooltips", "configured", true]]],
    ["codex", "tui = { show_tooltips = true, animations = false }\n", [["tui.animations", "configured", false], ["tui.show_tooltips", "configured", true]]],
    ["codex", '[tui.keymap]\nfoo="x"\n', [["tui.animations", "unset", null], ["tui.show_tooltips", "unset", null]]],
    ["codex", '[tui]\nanimations = false\nshow_tooltips = true # keep\n[profiles.work]\nmodel = "SENTINEL"\n', [["tui.animations", "configured", false], ["tui.show_tooltips", "configured", true]]],
    ["hermes", "model: private\ndisplay:\n  bell_on_complete: true\n  show_reasoning: true\nagent:\n  max_turns: 2\n", [["display.bell_on_complete", "configured", true], ["display.show_reasoning", "configured", true]]],
    ["hermes", "# keep\nmodel: private\n", [["display.bell_on_complete", "unset", null], ["display.show_reasoning", "unset", null]]],
    ["hermes", "{}\n", [["display.bell_on_complete", "unset", null], ["display.show_reasoning", "unset", null]]],
    ["hermes", "display: {show_reasoning: true, bell_on_complete: false,}\n", [["display.bell_on_complete", "configured", false], ["display.show_reasoning", "configured", true]]],
    ["hermes", "{display: { show_reasoning: true }, model: PRIVATE_SENTINEL,}\n", [["display.bell_on_complete", "unset", null], ["display.show_reasoning", "configured", true]]],
    ["hermes", "display: {show_reasoning: true  #内部注释🔒\r\n}\r\nmodel: PRIVATE_SENTINEL\r\n", [["display.bell_on_complete", "unset", null], ["display.show_reasoning", "configured", true]]],
  ])
    assert.deepEqual(view(agent, text), expected, agent + text);
});

test("Hermes reads only explicit booleans without exposing private scalars", () => {
  const text =
    "model:\n  api_key: NEVER-SHOW-THIS\ndisplay:\n  bell_on_complete: false # keep\n  show_reasoning: true\n";
  const result = inspectConfigDocument("hermes", text);
  assert.equal(JSON.stringify(result).includes("NEVER-SHOW"), false);
  assert.equal(result.fields[0].value, false);
  assert.deepEqual(view("hermes", "display:\n  bell_on_complete: yes\n  show_reasoning: Off\n"),
    [["display.bell_on_complete", "configured", true], ["display.show_reasoning", "configured", false]]);
});
