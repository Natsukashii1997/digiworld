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

const neutralRgb = new Set(["0,0,0", "255,255,255"]);
const numberOrPercent = (value, scale = 1) => {
  const text = value.trim();
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?%$/i.test(text)) return Number(text.slice(0, -1)) * scale / 100;
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return Number(text);
  return null;
};
const normalizeColor = (literal) => {
  const match = /^rgba?\((.*)\)$/is.exec(literal.trim());
  if (!match) return null;
  const inside = match[1].trim();
  let channels, alpha = 1;
  if (inside.includes(",")) {
    if (inside.includes("/")) return null;
    const parts = inside.split(",").map((part) => part.trim());
    // CSS Color 4：rgb() 与 rgba() 语法相同，逗号写法都可带或不带透明度。
    if (parts.length !== 3 && parts.length !== 4) return null;
    const channelParts = parts.slice(0, 3);
    const isPercent = channelParts.map((part) => part.endsWith("%"));
    if (isPercent.some((value) => value !== isPercent[0])) return null;
    if (channelParts.some((part) => part.toLowerCase() === "none")) return null;
    channels = channelParts.map((part) => numberOrPercent(part, 255));
    if (parts.length === 4) alpha = numberOrPercent(parts[3]);
  } else {
    const slash = inside.split("/");
    if (slash.length > 2) return null;
    const channelParts = slash[0].trim().split(/\s+/);
    if (channelParts.length !== 3) return null;
    channels = channelParts.map((part) => part.toLowerCase() === "none" ? 0 : numberOrPercent(part, 255));
    if (slash.length === 2) alpha = slash[1].trim().toLowerCase() === "none" ? 0 : numberOrPercent(slash[1]);
  }
  if (channels.some((channel) => channel === null) || alpha === null) return null;
  channels = channels.map((channel) => Math.max(0, Math.min(255, channel)));
  alpha = Math.max(0, Math.min(1, alpha));
  return { rgb: channels.join(","), alpha };
};
const dynamicColor = (literal) => /\b(?:var|calc|env|attr)\s*\(|\bfrom\s+/i.test(literal);
const stripCssComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, " ");
const colorLiterals = (css) => {
  const source = stripCssComments(css);
  const starts = /(^|[^a-z\d-])(rgba?)\(/gi;
  const literals = [];
  let match;
  while ((match = starts.exec(source))) {
    const start = match.index + match[1].length;
    const open = starts.lastIndex - 1;
    let depth = 0, closed = false;
    for (let i = open; i < source.length; i++) {
      if (source[i] === "(") depth++;
      else if (source[i] === ")" && --depth === 0) {
        literals.push(source.slice(start, i + 1));
        starts.lastIndex = i + 1;
        closed = true;
        break;
      }
    }
    // 括号不配对时不静默丢弃：整段交给 normalizeColor，解析不了就进 unparsed。
    if (!closed) {
      literals.push(source.slice(start));
      break;
    }
  }
  return literals;
};
const colorKey = ({ rgb, alpha }) => `${rgb}/${alpha}`;
const tokenColors = (tokens) => {
  const hexRgb = new Set(
    [...tokens.matchAll(/(--[\w-]+)\s*:\s*#([\da-f]{6})\b/gi)].map(([, , hex]) =>
      hex.match(/../g).map((part) => parseInt(part, 16)).join(","),
    ),
  );
  const exactColors = new Set();
  for (const [, , value] of tokens.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    const singleFunction = /^rgba?\([^;]*\)$/i.test(value.trim());
    if (!singleFunction || dynamicColor(value)) continue;
    const color = normalizeColor(value.trim());
    if (color) exactColors.add(colorKey(color));
  }
  return { hexRgb, exactColors };
};
const classifyColors = (css, tokens) => {
  const known = tokenColors(tokens);
  const tokenHits = [], remainder = [], unparsed = [];
  for (const literal of colorLiterals(css)) {
    // 注释已先替换为空格，dynamicColor 只会检查实际语法文本。
    if (dynamicColor(literal)) continue;
    const color = normalizeColor(literal);
    if (!color) {
      unparsed.push(literal);
      continue;
    }
    if (neutralRgb.has(color.rgb)) continue;
    if (known.hexRgb.has(color.rgb) || known.exactColors.has(colorKey(color))) tokenHits.push(literal);
    else remainder.push(literal);
  }
  return { tokenHits, remainder, unparsed };
};
const tokensCss = body("tokens.css");

test("颜色分类识别合法数值、动态写法与静态错误写法", () => {
  // 只认 rgb()/rgba() 的数字、百分比、none 写法，按 CSS Color 4 规则；相对颜色 from 与含 var()/calc()/env()/attr() 的写法视为动态并忽略。
  const classified = classifyColors(
    "rgb(255.5 138 36); rgb(50% 20% 10%); rgba(255, 138, 36, 1.5); " +
      "rgba(140,178,255,.11); RGB(255 138 36 / 70%); rgba(var(--h),.4); " +
      "rgb(1 2); rgba(0,0,0,.5); rgb(255 255 255); " +
      "rgb(/* from note */ 255 138 36); rgb(/* var(--x) */ 255 138 36); " +
      "rgb(65.1% 89% 43%); rgb(0%, 0, 0); rgb(1e2% 0 0); " +
      "rgb(none 138 36); rgb(none, 138, 36); rgba(calc(255) 138 36); " +
      "rgba(255, 138, 36); rgb(255, 138, 36, .5); rgb(255 138 36",
    tokensCss,
  );
  assert.deepEqual(classified, {
    tokenHits: [
      "rgb(255.5 138 36)", "rgba(255, 138, 36, 1.5)", "rgba(140,178,255,.11)", "RGB(255 138 36 / 70%)",
      "rgb(  255 138 36)", "rgb(  255 138 36)", "rgba(255, 138, 36)", "rgb(255, 138, 36, .5)",
    ],
    remainder: ["rgb(50% 20% 10%)", "rgb(65.1% 89% 43%)", "rgb(1e2% 0 0)", "rgb(none 138 36)"],
    unparsed: ["rgb(1 2)", "rgb(0%, 0, 0)", "rgb(none, 138, 36)", "rgb(255 138 36"],
  });
});

const colorsByFile = Object.fromEntries(files.map((file) => [file, classifyColors(body(file), tokensCss)]));

// 来自 #142：令牌颜色实时读取；样式层不能用 rgb()/rgba() 重写已有颜色。
test("样式层不用 rgb()/rgba() 写令牌已有的颜色", () => {
  const bad = files.flatMap((file) => colorsByFile[file].tokenHits.map((literal) => `${file}: ${literal}`));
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
    for (const literal of colorsByFile[f].remainder) {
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

test("样式层 rgb()/rgba() 写法都能解析", () => {
  const bad = files.flatMap((file) => colorsByFile[file].unparsed.map((literal) => `${file}: ${literal}`));
  assert.deepEqual(bad, []);
});
