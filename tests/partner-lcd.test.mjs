import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { rasterEgg, SEASONS, EGG_ROWS } from "../src/partner-lcd.js";
import { createPartnerLcd } from "../src/partner-lcd.js";

const rowsOf = (cells) => {
  const rows = new Map();
  for (const key of cells.keys()) {
    const [x, y] = key.split(",").map(Number);
    rows.set(y, [...(rows.get(y) || []), x]);
  }
  return rows;
};

test("伙伴屏的蛋就是最初那颗 12×14 像素蛋：直立时与原图逐格一致", async () => {
  // 用户 2026-09-30：“按之前这个圆蛋来，现在有点菱形”
  const source = await readFile(new URL("../src/pixel.jsx", import.meta.url), "utf8");
  const block = source.slice(source.indexOf("  egg: {"), source.indexOf("  },", source.indexOf("  egg: {")));
  const spriteRows = [...block.matchAll(/"([.XOSH]{12})"/g)].map((m) => m[1]);
  assert.equal(spriteRows.length, 14);
  assert.deepEqual(EGG_ROWS, spriteRows, "引擎与侧栏精灵用同一张原图");
  const egg = rasterEgg(0);
  const code = { X: 3, O: 5, S: 6, H: 16 };
  EGG_ROWS.forEach((row, r) =>
    [...row].forEach((ch, c) => {
      const got = egg.cells.get(`${c - 6},${r - 7}`);
      assert.equal(got, ch === "." ? undefined : code[ch], `第 ${r} 行第 ${c} 列`);
    }),
  );
});

test("任意角度都逐帧落在点阵上：轮廓闭合、面积稳定", () => {
  const base = rasterEgg(0).cells.size;
  for (let k = 0; k < 16; k++) {
    const egg = rasterEgg((k / 16) * Math.PI * 2);
    assert.ok(Math.abs(egg.cells.size - base) / base < 0.15, `角度 ${k}/16 面积 ${egg.cells.size}`);
    for (const [key, code] of egg.cells) {
      if (code === 3) continue;
      const [x, y] = key.split(",").map(Number);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
        assert.ok(egg.cells.has(`${x + dx},${y + dy}`), `角度 ${k}/16 内部格 ${key} 外露`);
    }
  }
});

test("压扁帧更矮更宽；四季按春夏秋冬轮换", () => {
  const upright = rasterEgg(0),
    squash = rasterEgg(0, { sx: 1.12, sy: 0.86 });
  assert.ok(squash.bottom - squash.top < upright.bottom - upright.top);
  assert.deepEqual(SEASONS.map((s) => s.id), ["spring", "summer", "autumn", "winter"]);
});

// ---------- 引擎：用假画布和假时钟跑，不依赖浏览器（真画布像素对比在 partner-browser.mjs） ----------
function bench({ hz = 100, ratio = 1, ...options }) {
  const jobs = [], count = { raf: 0, fill: 0 }, cells = new Map(), draws = [], events = {};
  let now = 0, id = 0;
  const add = (at, run) => (jobs.push({ id: ++id, at, run }), id);
  const drop = (n) => { const i = jobs.findIndex((j) => j.id === n); if (i >= 0) jobs.splice(i, 1); };
  const listener = { addEventListener: (type, run) => { events[type] = run; }, removeEventListener: (type) => { delete events[type]; } };
  const fakes = {
    window: { devicePixelRatio: ratio, ...listener },
    document: { hidden: false, ...listener },
    requestAnimationFrame: (run) => { count.raf++; const step = 1000 / hz; return add((Math.floor(now / step + 1e-6) + 1) * step, run); },
    cancelAnimationFrame: drop,
    setTimeout: (run, ms) => add(now + ms, run),
    clearTimeout: drop,
  };
  const key = (x, y) => y * 1000 + x;
  const ctx = {
    fillStyle: "",
    setTransform() {}, scale() {},
    clearRect(x, y, w, h) {
      if (w > 20) { draws.push(now); cells.clear(); } else cells.set(key(x, y), "");
    },
    fillRect(x, y, w, h) { count.fill++; cells.set(key(x, y), `${cells.get(key(x, y)) || ""}${ctx.fillStyle} ${w}x${h};`); },
  };
  const canvas = { style: {}, dataset: {}, getContext: () => ctx, parentElement: { clientWidth: 186, clientHeight: 60 }, ...listener };
  Object.defineProperty(canvas, "width", { set() { cells.clear(); } }); // 真画布改尺寸就清空
  const swap = () => { for (const k in fakes) { const old = globalThis[k]; globalThis[k] = fakes[k]; fakes[k] = old; } };
  const inside = (run) => { swap(); try { return run(); } finally { swap(); } };
  const lcd = inside(() => createPartnerLcd(canvas, options));
  return {
    count, cells, draws, events,
    advance: (ms) => inside(() => {
      const end = now + ms;
      for (;;) {
        const next = jobs.reduce((a, b) => (!a || b.at < a.at ? b : a), null);
        if (!next || next.at > end) break;
        drop(next.id); now = Math.max(now, next.at); next.run(now);
      }
      now = end;
    }),
    run: (fn) => inside(() => fn(lcd)),
    fire: (type) => inside(() => events[type]()),
    hide: (hidden) => inside(() => { document.hidden = hidden; events.visibilitychange(); }),
    wipe: () => cells.clear(),
    pending: () => jobs.length,
  };
}
const same = (part, full, at) => {
  assert.equal(part.cells.size, full.cells.size, at);
  for (const [k, look] of full.cells) if (part.cells.get(k) !== look) assert.fail(`${at}，格子 ${k}：${part.cells.get(k)} ≠ ${look}`);
};
const SCREENS = [{ mode: "roam", dot: 3 }, { mode: "stage", cols: 14, rows: 15 }];

for (const options of SCREENS)
  test(`只重画变了的格子，画面与整屏重画逐帧一致（${options.mode}，#207）`, () => {
    const part = bench(options), full = bench({ ...options, repaintAll: true });
    const both = (fn) => { fn(part); fn(full); };
    for (let k = 0; k < 1300; k++) {
      if (k === 100) both((b) => b.run((lcd) => lcd.poke()));
      if (k === 200) both((b) => b.run((lcd) => lcd.catchData()));
      if (k === 300) both((b) => b.run((lcd) => lcd.showNumber(42)));
      if (k === 340) both((b) => b.run((lcd) => lcd.showEgg()));
      if (k === 400) { both((b) => b.fire("resize")); same(part, full, "改尺寸后立刻补齐"); }
      if (k === 500) { both((b) => { b.wipe(); b.fire("contextrestored"); }); same(part, full, "画布内容丢失后补齐"); }
      both((b) => b.advance(50));
      same(part, full, `第 ${k} 步`);
    }
    assert.ok(part.count.fill < full.count.fill * 0.6, `重画量 ${part.count.fill} / ${full.count.fill}`);
  });

test("画布内容悄悄丢了也能自己补齐：最多 3 秒，恢复显示时立刻补（#207）", () => {
  for (const options of SCREENS) {
    const part = bench(options), full = bench({ ...options, repaintAll: true });
    const both = (fn) => { fn(part); fn(full); };
    both((b) => { b.advance(1010); b.wipe(); b.advance(3000); });
    same(part, full, `${options.mode} 3 秒后`);
    both((b) => { b.hide(true); b.wipe(); b.hide(false); b.advance(70); });
    same(part, full, `${options.mode} 恢复显示后`);
  }
});

test("格子落不到整数像素时整屏重画，不留残线（#207）", () => {
  // 高屏点距 4、格子 3：放大到 125% 时点距是整数而格子不是，也要整屏重画
  for (const options of [...SCREENS, { mode: "roam", dot: 4 }]) {
    for (const [ratio, whole] of [[1, false], [2, false], [1.1, true], ...(options.dot === 4 ? [[1.25, true]] : [])]) {
      const b = bench({ ...options, ratio });
      b.advance(1000);
      assert.equal(b.draws.length > 15, whole, `${options.mode} 像素比 ${ratio}`);
    }
  }
});

test("每步都落在到点后的第一帧，不跟着屏幕刷新率空转；停下后不留定时器（#207）", () => {
  for (const hz of [75, 100, 144]) {
    const b = bench({ mode: "stage", cols: 14, rows: 15, hz, repaintAll: true }), step = 1000 / hz;
    b.advance(3000);
    const drawn = b.draws.slice(1); // 第一次是建好时画的
    assert.ok(drawn.length >= 58, `${hz}Hz 3 秒画了 ${drawn.length} 次`);
    drawn.forEach((at, i) => {
      const late = at - (step + 50 * (i + 1));
      assert.ok(late > -0.01 && late < step + 0.01, `${hz}Hz 第 ${i + 1} 步晚了 ${late.toFixed(2)}ms`);
    });
    assert.ok(b.count.raf <= 125, `${hz}Hz 3 秒要了 ${b.count.raf} 次动画帧`);
    b.run((lcd) => lcd.destroy());
    assert.equal(b.pending(), 0);
    assert.deepEqual(Object.keys(b.events), []);
  }
});

test("隐藏就停、恢复就接着画，反复切换始终只有一个循环（#207）", () => {
  const b = bench({ mode: "stage", cols: 14, rows: 15, repaintAll: true });
  for (let k = 0; k < 40; k++) {
    b.advance(k * 7);
    b.hide(true);
    assert.equal(b.pending(), 0, "隐藏后不留任务");
    b.hide(false);
    b.hide(false);
    assert.equal(b.pending(), 1, "恢复后只有一个循环");
  }
  const before = b.draws.length;
  b.advance(1000);
  assert.ok(Math.abs(b.draws.length - before - 20) <= 1, `恢复后每秒 ${b.draws.length - before} 步`);
});
