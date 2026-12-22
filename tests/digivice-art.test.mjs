import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

// 让 node 直接读 .jsx，测的就是源码本身
registerHooks({
  load(url, context, next) {
    if (!url.endsWith(".jsx")) return next(url, context);
    return { format: "module", shortCircuit: true, source: transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "jsx", jsx: "automatic" }).code };
  },
});
const { DigiviceArt } = await import("../src/pixel.jsx");

const GEOMETRY = ["d", "x", "y", "width", "height", "rx", "ry", "cx", "cy", "r", "transform"];
const shapesOf = (html) =>
  [...html.replace(/<defs>.*?<\/defs>/s, "").matchAll(/<(path|circle|ellipse|rect)\b([^>]*)>/g)]
    .map(([, tag, attrs]) => [tag, ...GEOMETRY.flatMap((k) => { const m = new RegExp(` ${k}="([^"]*)"`).exec(attrs); return m ? [`${k}=${m[1]}`] : []; })].join(" "))
    .sort();

// 改结构之前从现有实现记录下来的图形（初代造型，已定内容）；拆图层、换标签都不能动它
const EXPECTED = [
  "circle cx=100 cy=100 r=46",
  "circle cx=100 cy=100 r=48",
  "circle cx=100 cy=100 r=57",
  "circle cx=100 cy=100 r=66",
  "circle cx=126 cy=124 r=1.4",
  "circle cx=126 cy=76 r=1.4",
  "circle cx=24 cy=100 r=11",
  "circle cx=24 cy=100 r=6",
  "circle cx=74 cy=124 r=1.4",
  "circle cx=74 cy=76 r=1.4",
  "ellipse rx=11 ry=9 cx=176 cy=120",
  "ellipse rx=11 ry=9 cx=176 cy=80",
  "ellipse rx=6 ry=4.5 cx=176 cy=120",
  "ellipse rx=6 ry=4.5 cx=176 cy=80",
  "path d=M38 44 L56 58 M162 44 L144 58 M38 156 L56 142 M162 156 L144 142",
  "path d=M53 86 l-5 -3 m5 3 l-5 3 M147 114 l5 -3 m-5 3 l5 3",
  "path d=M60 24 H140 Q168 24 176 50 L178 70 Q190 76 190 100 Q190 124 178 130 L176 150 Q168 176 140 176 H60 Q32 176 24 150 L22 130 Q10 124 10 100 Q10 76 22 70 L24 50 Q32 24 60 24 Z",
  "path d=M60 24 H140 Q168 24 176 50 L178 70 Q190 76 190 100 Q190 124 178 130 L176 150 Q168 176 140 176 H60 Q32 176 24 150 L22 130 Q10 124 10 100 Q10 76 22 70 L24 50 Q32 24 60 24 Z",
  "path d=M62 31 H138 Q162 31 169 53 L171 73 Q182 79 182 100 Q182 121 171 127 L169 147 Q162 169 138 169 H62 Q38 169 31 147 L29 127 Q18 121 18 100 Q18 79 29 73 L31 53 Q38 31 62 31 Z",
  "path d=M66 82 h8 v-6 M66 118 h8 v6 M134 82 h-8 v-6 M134 118 h-8 v6 M84 62 v8 h6 M116 62 v8 h-6 M84 138 v-8 h6 M116 138 v-8 h-6 M62 100 h6 M132 100 h6",
  "rect x=112 y=16 width=22 height=12 rx=3",
  "rect x=112 y=172 width=22 height=12 rx=3",
  "rect x=22 y=10 width=9 height=16 rx=3 transform=rotate(-28 26 18)",
  "rect x=24.5 y=24 width=4 height=8 transform=rotate(-28 26 28)",
  "rect x=66 y=16 width=22 height=12 rx=3",
  "rect x=66 y=172 width=22 height=12 rx=3",
  "rect x=71 y=71 width=58 height=58 rx=7",
];

test("暴龙机图形：外壳、转环、按键、天线的形状和数量不变，屏幕内容放在液晶框里", () => {
  const html = renderToStaticMarkup(React.createElement(DigiviceArt, { size: 290, className: "lit" }, React.createElement("i", { id: "screen" })));
  assert.deepEqual(shapesOf(html), EXPECTED);
  assert.match(html, /^<div class="digivice-art[^"]* lit" style="width:290px;height:290px" aria-hidden="true">/);
  assert.match(html, /<div class="digivice-lcd"><i id="screen"><\/i><\/div>/);
  assert.equal(html.match(/viewBox="0 0 200 200"/g).length, html.match(/<svg/g).length, "每层都用同一个坐标系，才能严丝合缝地叠上");
});
