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
const isWhitespace = (char) => char === " " || char === "\t" || char === "\n" || char === "\r" || char === "\f";
const isNameChar = (char) => {
  if (!char) return false;
  const code = char.charCodeAt(0);
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) || char === "-" || char === "_" || code >= 0x80;
};
const isHexDigit = (char) => !!char && ((char >= "0" && char <= "9") || (char.toLowerCase() >= "a" && char.toLowerCase() <= "f"));
const consumeEscape = (css, index) => {
  let i = index + 1;
  if (i >= css.length || css[i] === "\n" || css[i] === "\r" || css[i] === "\f") return { value: "", end: i, valid: false };
  if (isHexDigit(css[i])) {
    const start = i;
    while (i < css.length && i - start < 6 && isHexDigit(css[i])) i++;
    let codePoint = parseInt(css.slice(start, i), 16);
    if (codePoint === 0 || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) codePoint = 0xfffd;
    if (isWhitespace(css[i])) {
      if (css[i] === "\r" && css[i + 1] === "\n") i += 2;
      else i++;
    }
    return { value: String.fromCodePoint(codePoint), end: i, valid: true };
  }
  return { value: css[i], end: i + 1, valid: true };
};
const consumeName = (css, start) => {
  let i = start, value = "";
  while (i < css.length) {
    if (isNameChar(css[i])) {
      value += css[i++];
    } else if (css[i] === "\\") {
      const escaped = consumeEscape(css, i);
      if (!escaped.valid) break;
      value += escaped.value;
      i = escaped.end;
    } else break;
  }
  return { value, end: i };
};
const consumeString = (css, start) => {
  const quote = css[start];
  let i = start + 1;
  while (i < css.length) {
    if (css[i] === quote) return { end: i + 1, closed: true };
    if (css[i] === "\\") {
      if (css[i + 1] === "\r" && css[i + 2] === "\n") i += 3;
      else if (css[i + 1] === "\n" || css[i + 1] === "\r" || css[i + 1] === "\f") i += 2;
      else i += 2;
    } else if (css[i] === "\n" || css[i] === "\r" || css[i] === "\f") return { end: i, closed: false };
    else i++;
  }
  return { end: i, closed: false };
};
const consumeComment = (css, start) => {
  const close = css.indexOf("*/", start + 2);
  return close < 0 ? css.length : close + 2;
};
const readColorFunction = (css, name, open) => {
  let i = open + 1, depth = 1, inner = "";
  while (i < css.length) {
    if (css[i] === "/" && css[i + 1] === "*") {
      inner += " ";
      i = consumeComment(css, i);
    } else if (css[i] === "'" || css[i] === '"') {
      const string = consumeString(css, i);
      inner += css.slice(i, string.end);
      i = string.end;
    } else if (css[i] === "\\") {
      const escaped = consumeEscape(css, i);
      const end = Math.max(i + 1, escaped.end);
      inner += css.slice(i, end);
      i = end;
    } else if (css[i] === "(") {
      depth++;
      inner += css[i++];
    } else if (css[i] === ")") {
      depth--;
      if (depth === 0) return { literal: `${name}(${inner})`, end: i + 1 };
      inner += css[i++];
    } else inner += css[i++];
  }
  return { literal: `${name}(${inner}`, end: i };
};
const colorLiterals = (css) => {
  const literals = [];
  let i = 0;
  while (i < css.length) {
    if (css[i] === "/" && css[i + 1] === "*") i = consumeComment(css, i);
    else if (css[i] === "'" || css[i] === '"') i = consumeString(css, i).end;
    else if (isNameChar(css[i]) || css[i] === "\\") {
      const name = consumeName(css, i);
      if (css[name.end] === "(" && ["rgb", "rgba"].includes(name.value.toLowerCase())) {
        const fn = readColorFunction(css, name.value.toLowerCase(), name.end);
        literals.push(fn.literal);
        i = fn.end;
      } else i = Math.max(i + 1, name.end);
    } else i++;
  }
  return literals;
};
const containsStringToken = (literal) => {
  const open = literal.indexOf("(");
  for (let i = open + 1; i < literal.length; i++) {
    if (literal[i] === "\\") i = Math.max(i, consumeEscape(literal, i).end - 1);
    else if (literal[i] === "'" || literal[i] === '"') return true;
  }
  return false;
};
const colorKey = ({ rgb, alpha }) => `${rgb}/${alpha}`;
// 来自 #142 审查 DWP144-P2-03：令牌只从 :root 里真正生效的声明读。注释换成空格、字符串换成 ""，
// 注释或字符串里写的「--x: #123456」不能把新颜色变成令牌色。
const blankCommentsAndStrings = (css) => {
  let out = "", i = 0;
  while (i < css.length) {
    if (css[i] === "/" && css[i + 1] === "*") {
      out += " ";
      i = consumeComment(css, i);
    } else if (css[i] === "'" || css[i] === '"') {
      out += '""';
      i = consumeString(css, i).end;
    } else if (css[i] === "\\") {
      const end = Math.max(i + 1, consumeEscape(css, i).end);
      out += css.slice(i, end);
      i = end;
    } else out += css[i++];
  }
  return out;
};
// 结构符号按 CSS 简单块的规则配对：( [ { 各自等自己的收尾符号，块内不匹配的收尾符号只是普通字符；
// 转义字符（如 \; \{）不当结构符号。
const BLOCK_CLOSER = { "(": ")", "[": "]", "{": "}" };
const skipEscape = (text, i) => Math.max(i, consumeEscape(text, i).end - 1);
const matchingClose = (text, open) => {
  const stack = [BLOCK_CLOSER[text[open]]];
  for (let i = open + 1; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i = skipEscape(text, i);
    else if (BLOCK_CLOSER[c]) stack.push(BLOCK_CLOSER[c]);
    else if (c === stack[stack.length - 1] && (stack.pop(), stack.length === 0)) return i;
  }
  return text.length;
};
// 顶层规则：前导（选择器或 @规则）+ 花括号块；@规则不往里读，只认选择器恰好是 :root 的规则。
const topLevelRules = (text) => {
  const rules = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i = skipEscape(text, i);
    else if (c === "(" || c === "[") i = matchingClose(text, i);
    else if (c === ";") start = i + 1;
    else if (c === "{") {
      const close = matchingClose(text, i);
      rules.push({ prelude: text.slice(start, i).trim(), block: text.slice(i + 1, close) });
      i = close;
      start = close + 1;
    }
  }
  return rules;
};
// 块里的顶层声明：只有不在任何括号里的分号才分隔声明；块内嵌套规则（CSS 嵌套）整段跳过。
const blockDeclarations = (block) => {
  const declarations = [];
  let start = 0;
  const finish = (end) => {
    const match = /^\s*(--[\w-]+)\s*:\s*([\s\S]*?)\s*$/.exec(block.slice(start, end));
    if (match) declarations.push({ name: match[1], value: match[2] });
  };
  for (let i = 0; i < block.length; i++) {
    const c = block[i];
    if (c === "\\") i = skipEscape(block, i);
    else if (c === "(" || c === "[") i = matchingClose(block, i);
    else if (c === "{") {
      i = matchingClose(block, i);
      start = i + 1;
    } else if (c === ";") {
      finish(i);
      start = i + 1;
    }
  }
  finish(block.length);
  return declarations;
};
const rootDeclarations = (css) =>
  topLevelRules(blankCommentsAndStrings(css))
    .filter(({ prelude }) => prelude.toLowerCase() === ":root")
    .flatMap(({ block }) => blockDeclarations(block));
const tokenColors = (tokens) => {
  const hexRgb = new Set(), exactColors = new Set();
  for (const { value } of rootDeclarations(tokens)) {
    const hex = /^#([\da-f]{6})$/i.exec(value);
    if (hex) {
      hexRgb.add(hex[1].match(/../g).map((part) => parseInt(part, 16)).join(","));
      continue;
    }
    const literals = colorLiterals(value);
    if (literals.length !== 1 || !/^rgba?\(/i.test(value) || literals[0].length !== value.length) continue;
    if (containsStringToken(literals[0]) || dynamicColor(literals[0])) continue;
    const color = normalizeColor(literals[0]);
    if (color) exactColors.add(colorKey(color));
  }
  return { hexRgb, exactColors };
};
const classifyColors = (css, tokens) => {
  const known = tokenColors(tokens);
  const tokenHits = [], remainder = [], unparsed = [];
  for (const literal of colorLiterals(css)) {
    if (containsStringToken(literal)) {
      unparsed.push(literal);
      continue;
    }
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
      "rgb(255.5 138 36)", "rgba(255, 138, 36, 1.5)", "rgba(140,178,255,.11)", "rgb(255 138 36 / 70%)",
      "rgb(  255 138 36)", "rgb(  255 138 36)", "rgba(255, 138, 36)", "rgb(255, 138, 36, .5)",
    ],
    remainder: ["rgb(50% 20% 10%)", "rgb(65.1% 89% 43%)", "rgb(1e2% 0 0)", "rgb(none 138 36)"],
    unparsed: ["rgb(1 2)", "rgb(0%, 0, 0)", "rgb(none, 138, 36)", "rgb(255 138 36"],
  });
});

test("颜色扫描遵循 CSS 注释、字符串和转义标识符词法", () => {
  const classified = classifyColors(
    `.a::before{content:"/*";color:rgb(255, 138, 36);} .b::after{content:"*/";}` +
      `.a::before{content:"rgb(var(--x)";color:rgb(255, 138, 36);}` +
      `.a{color:r\\67 b(255, 138, 36);}` +
      `.d::before{content:"say \\"rgb(1 2)\\" /* x";color:rgb(255 138 36);}` +
      `.e::before{content:'/*';color:rgba(255,138,36,.5);}` +
      `.f{color:x-rgb(255,138,36);}` +
      `.g{color:RGB\\61 (255 138 36);}` +
      `.h{color:rgb("255" 138 36);}` +
      `.i{color:rgb(255 138 36);} /* 未闭合 rgb(1 2)`,
    tokensCss,
  );
  assert.deepEqual(classified, {
    tokenHits: [
      "rgb(255, 138, 36)", "rgb(255, 138, 36)", "rgb(255, 138, 36)", "rgb(255 138 36)",
      "rgba(255,138,36,.5)", "rgba(255 138 36)", "rgb(255 138 36)",
    ],
    remainder: [],
    unparsed: ['rgb("255" 138 36)'],
  });
});

test("令牌颜色只读 :root 里生效的声明，注释和字符串里的假令牌不算", () => {
  const tokens =
    `:root { --real: #ff8a24; /* --fake: #123456; */ --label: "--fake2: #654321;";\n` +
    `  --line: rgba(140, 178, 255, 0.11); /* --fake3: rgba(18, 52, 86, .5); */ --quoted: rgb("10" 20 30); }\n` +
    `.other { --outside: #abcdef; }`;
  assert.deepEqual(classifyColors(
    "rgb(255 138 36); rgba(140,178,255,.11); rgb(18 52 86); rgba(18,52,86,.5); rgb(101 67 33); rgb(171 205 239); rgb(10 20 30)",
    tokens,
  ), {
    tokenHits: ["rgb(255 138 36)", "rgba(140,178,255,.11)"],
    remainder: ["rgb(18 52 86)", "rgba(18,52,86,.5)", "rgb(101 67 33)", "rgb(171 205 239)", "rgb(10 20 30)"],
    unparsed: [],
  });
});

test("令牌声明按括号嵌套切分，括号里的分号、嵌套规则、非 :root 选择器都造不出假令牌", () => {
  const tokens =
    `:root { --wrapper: foo(; --fake1: #123456;); --real: #ff8a24;\n` +
    `  --bracket: [; --fake2: #654321;]; --mismatch: foo(}; --fake3: #112233;);\n` +
    `  --escaped: a\\; --fake4: #445566; --brace: {; --fake5: #abcdef;};\n` +
    `  & .nested { --fake6: #778899; } --real2: #a6e36e; }\n` +
    `.scope :root { --fake7: #aabbcc; }\n` +
    `@media (min-width: 1px) { :root { --fake8: #ddeeff; } }`;
  assert.deepEqual(classifyColors(
    "rgb(255 138 36); rgb(166 227 110); rgb(18 52 86); rgb(101 67 33); rgb(17 34 51); " +
      "rgb(68 85 102); rgb(171 205 239); rgb(119 136 153); rgb(170 187 204); rgb(221 238 255)",
    tokens,
  ), {
    tokenHits: ["rgb(255 138 36)", "rgb(166 227 110)"],
    remainder: [
      "rgb(18 52 86)", "rgb(101 67 33)", "rgb(17 34 51)", "rgb(68 85 102)",
      "rgb(171 205 239)", "rgb(119 136 153)", "rgb(170 187 204)", "rgb(221 238 255)",
    ],
    unparsed: [],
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
