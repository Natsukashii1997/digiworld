// Claude 165 设计评审 P0：除受保护的根令牌与像素液晶外，样式层不写圆角 / 字号 / 颜色字面值，一律引用令牌。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const src = join(import.meta.dirname, "../src");
// tokens.css 是唯一的令牌定义处，styles.css 受保护（资产卡墙），partner-lcd.css 是伙伴屏像素调色板。
const EXEMPT = new Set(["tokens.css", "styles.css", "partner-lcd.css"]);
const files = readdirSync(src).filter((f) => f.endsWith(".css") && !EXEMPT.has(f));
const body = (f) => readFileSync(join(src, f), "utf8");

test("样式层圆角只用令牌（2–3px 像素级小件与多值异形除外）", () => {
  const bad = files.flatMap((f) =>
    [...body(f).matchAll(/border-radius:\s*([0-9.]+)px\s*;/g)].filter((m) => Number(m[1]) > 3).map((m) => `${f}: ${m[0]}`),
  );
  assert.deepEqual(bad, []);
});

test("样式层字号只用令牌", () => {
  const bad = files.flatMap((f) => {
    const s = body(f);
    return [
      ...[...s.matchAll(/font-size:\s*[0-9.]+px/g)].map((m) => `${f}: ${m[0]}`),
      ...[...s.matchAll(/\bfont:[^;{}]*?(?<![\w.-])[0-9.]+px(?=[\s/])/g)].map((m) => `${f}: ${m[0]}`),
    ];
  });
  assert.deepEqual(bad, []);
});

test("样式层颜色只用令牌（中性 #fff / #000 除外）", () => {
  const bad = files.flatMap((f) =>
    [...body(f).matchAll(/#[0-9a-fA-F]{3,8}\b/g)].filter((m) => !/^#(fff|000)$/i.test(m[0])).map((m) => `${f}: ${m[0]}`),
  );
  assert.deepEqual(bad, []);
});

test("令牌只在 tokens.css 定义，每个名字只定义一次", () => {
  const roots = (s) => [...s.matchAll(/:root\s*\{[^}]*\}/g)].map((m) => m[0]).join("\n");
  const names = (s) => [...roots(s).matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]);
  const defined = names(readFileSync(join(src, "tokens.css"), "utf8"));
  assert.deepEqual(defined.filter((n, i) => defined.indexOf(n) !== i), []);
  const elsewhere = [...files, "styles.css"].flatMap((f) => names(body(f)).map((n) => `${f}: ${n}`));
  assert.deepEqual(elsewhere, []);
});

const colorLiterals = (s) => [...s.matchAll(/\brgba?\([^)]*\)/gi)].map((m) => m[0]);
const colorParts = (literal) => {
  const inside = literal.slice(literal.indexOf("(") + 1, -1).trim();
  const component = (value, scale = 1) => {
    const text = value.trim();
    return text.endsWith("%") ? Number(text.slice(0, -1)) * scale / 100 : Number(text);
  };
  let channels, alpha = 1;
  if (inside.includes(",")) {
    const parts = inside.split(",").map((part) => part.trim());
    if (parts.length === 4) alpha = component(parts.pop());
    if (parts.length !== 3) return null;
    channels = parts.map((part) => component(part, 255));
  } else {
    const [channelText, alphaText, ...extra] = inside.split("/");
    channels = channelText.trim().split(/\s+/).map((part) => component(part, 255));
    if (alphaText !== undefined) alpha = component(alphaText);
    if (extra.length) return null;
  }
  if (channels.length !== 3 || !channels.every(Number.isInteger) || !Number.isFinite(alpha) || alpha < 0 || alpha > 1) return null;
  return { rgb: channels.join(","), alpha };
};
const tokenRgb = new Set(
  [...body("tokens.css").matchAll(/(--[\w-]+)\s*:\s*#([\da-f]{6})\b/gi)].map(([, , hex]) =>
    hex.match(/../g).map((part) => parseInt(part, 16)).join(","),
  ),
);
const neutralRgb = new Set(["0,0,0", "255,255,255"]);
const lineAlpha = new Map([[0.11, "--line"], [0.19, "--line-2"], [0.32, "--line-3"]]);
const isLineTokenColor = ({ rgb, alpha }) => rgb === "140,178,255" && lineAlpha.has(alpha);

// 来自 #142：样式层不得用 rgb()/rgba() 写 tokens.css 已有颜色或 --line 一族指定透明度。
test("样式层不用 rgb()/rgba() 写令牌已有的颜色", () => {
  const bad = files.flatMap((f) => colorLiterals(body(f)).filter((literal) => {
    const color = colorParts(literal);
    return color && !neutralRgb.has(color.rgb) && (tokenRgb.has(color.rgb) || isLineTokenColor(color));
  }).map((literal) => f + ": " + literal));
  assert.deepEqual(bad, []);
});

// 来自 #142：以下是 2026-12-01 收完后剩下的彩色字面值，只许减少。
const frozenRgbRemainder = {
  "agents-v16.css": {
    "rgba(140, 178, 255, 0.05)": 1, "rgba(140, 178, 255, 0.07)": 1, "rgba(6, 10, 22, 0.6)": 1,
  },
  "aihot-v16.css": {
    "rgba(140, 178, 255, 0.025)": 1, "rgba(6, 10, 22, 0.45)": 1,
  },
  "base.css": {
    "rgba(140, 178, 255, 0.08)": 1,
  },
  "calendar-v14.css": {
    "rgba(140, 178, 255, 0.05)": 1, "rgba(6, 10, 22, 0.6)": 1,
  },
  "calendar.css": {
    "rgba(140, 178, 255, 0.12)": 1, "rgba(140, 178, 255, 0.14)": 1,
  },
  "cockpit.css": {
    "rgba(6, 10, 20, .55)": 1,
  },
  "interaction.css": {
    "rgba(3, 7, 16, 0.9)": 2,
  },
  "knowledge-compilation.css": {
    "rgba(140, 178, 255, 0.12)": 1,
  },
  "knowledge-v16.css": {
    "rgba(140, 178, 255, 0.025)": 2, "rgba(6, 10, 22, 0.5)": 1, "rgba(6, 10, 22, 0.6)": 2, "rgba(6, 10, 22, 0.7)": 1,
    "rgba(83, 158, 255, 0.06)": 1, "rgba(83, 158, 255, 0.4)": 1,
  },
  "knowledge-zones.css": {
    "rgba(140, 178, 255, 0.1)": 3, "rgba(140, 178, 255, 0.22)": 2,
  },
  "knowledge.css": {
    "rgba(140, 178, 255, 0.15)": 1,
  },
  "night-v16.css": {
    "rgb(10, 17, 34)": 1, "rgb(11, 16, 38)": 1, "rgb(12, 19, 37)": 1, "rgb(13, 20, 40)": 1,
    "rgb(14, 21, 42)": 1, "rgb(18, 26, 49)": 1, "rgb(20, 29, 54)": 1, "rgb(214, 222, 252)": 1,
    "rgb(3, 6, 14)": 1, "rgb(38, 48, 74)": 1, "rgb(7, 13, 28)": 1, "rgb(8, 16, 31)": 2,
    "rgba(10,17,34,.9)": 1, "rgba(140,178,255,.06)": 3, "rgba(140,178,255,.08)": 1, "rgba(140,178,255,.10)": 1,
    "rgba(140,178,255,.12)": 2, "rgba(140,178,255,.14)": 3, "rgba(140,178,255,.16)": 1, "rgba(140,178,255,.35)": 1,
    "rgba(3,6,14,.62)": 1, "rgba(3,6,14,.72)": 1, "rgba(5,9,20,.9)": 1,
  },
  "night-v2-actions.css": {
    "rgba(1,4,14,.78)": 1,
  },
  "night-v2-results.css": {
    "rgba(14,21,42,.98)": 1, "rgba(8,15,30,.98)": 1,
  },
  "project-relations.css": {
    "rgba(10, 14, 28, .9)": 1, "rgba(11, 19, 38, .62)": 2, "rgba(12, 18, 32, .97)": 1, "rgba(120, 140, 190, .08)": 1,
    "rgba(120, 140, 190, .12)": 1, "rgba(120, 140, 190, .14)": 1, "rgba(120, 140, 190, .2)": 1, "rgba(140, 160, 220, .12)": 1,
    "rgba(28, 37, 64, 1)": 1, "rgba(90, 125, 220, .16)": 1,
  },
  "projects-space.css": {
    "rgba(14, 20, 36, 0.85)": 1, "rgba(140, 178, 255, 0.04)": 1, "rgba(140, 178, 255, 0.07)": 2, "rgba(140, 178, 255, 0.08)": 1,
    "rgba(140, 178, 255, 0.18)": 1, "rgba(16, 23, 42, 0.85)": 1, "rgba(16, 23, 42, 0.9)": 1, "rgba(180, 200, 255, 0.18)": 1,
    "rgba(180, 200, 255, 0.3)": 1, "rgba(46, 60, 96, 0.5)": 1, "rgba(5, 8, 15, 0.45)": 1, "rgba(56, 72, 112, 0.55)": 1,
    "rgba(56, 72, 112, 0.6)": 1,
  },
  "projects-v16.css": {
    "rgba(255, 106, 61, .85)": 1, "rgba(8, 13, 26, .97)": 1,
  },
  "reverse-flow.css": {
    "rgba(167, 139, 250, .06)": 2, "rgba(167, 139, 250, .14)": 1, "rgba(167, 139, 250, .45)": 2,
  },
  "reverse-v14.css": {
    "rgba(140, 178, 255, 0.07)": 1, "rgba(242,222,62,.48)": 1,
  },
  "reverse-v16.css": {
    "rgba(140, 178, 255, 0.05)": 1, "rgba(140, 178, 255, 0.06)": 1, "rgba(140, 178, 255, 0.07)": 2, "rgba(6, 10, 22, 0.6)": 1,
  },
  "reverse-v4.css": {
    "rgba(4, 8, 18, .62)": 1,
  },
  "savepoints-v16.css": {
    "rgba(6, 10, 22, 0.6)": 1,
  },
  "skill-self.css": {
    "rgba(232, 72, 63, 0.45)": 1,
  },
  "ui-v14.css": {
    "rgba(140, 178, 255, 0.06)": 1,
  },
};
test("其余彩色 rgb()/rgba() 字面值只减不增", () => {
  const actual = {};
  for (const f of files) {
    const counts = {};
    for (const literal of colorLiterals(body(f))) {
      const color = colorParts(literal);
      if (!color || neutralRgb.has(color.rgb) || tokenRgb.has(color.rgb) || isLineTokenColor(color)) continue;
      counts[literal] = (counts[literal] ?? 0) + 1;
    }
    if (Object.keys(counts).length) actual[f] = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
  }
  const expected = Object.fromEntries(Object.entries(frozenRgbRemainder).map(([file, values]) => [
    file, Object.fromEntries(Object.entries(values).sort(([a], [b]) => a.localeCompare(b))),
  ]));
  const added = [], stale = [];
  for (const [file, values] of Object.entries(actual)) for (const [literal, count] of Object.entries(values)) {
    if ((expected[file]?.[literal] ?? 0) < count) added.push(file + ": " + literal + " × " + (count - (expected[file]?.[literal] ?? 0)) + "（新增颜色请改用令牌）");
  }
  for (const [file, values] of Object.entries(expected)) for (const [literal, count] of Object.entries(values)) {
    if ((actual[file]?.[literal] ?? 0) < count) stale.push(file + ": " + literal + " × " + (count - (actual[file]?.[literal] ?? 0)) + "（清单过期，请删除该条）");
  }
  assert.deepEqual({ added, stale }, { added: [], stale: [] });
});
