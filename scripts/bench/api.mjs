// 只读接口测量（#174 批 0，源自 2026-12-11 性能方案）：只发 GET，不打印响应内容和令牌，只记状态、字节数与耗时。
// 用法：node scripts/bench/api.mjs [次数=5] [地址=http://127.0.0.1:5178]
const N = Number(process.argv[2] || 5);
const base = process.argv[3] || "http://127.0.0.1:5178";
const session = await fetch(base + "/api/session", { headers: { "X-Workbench-Client": "1" } }).then((r) => r.json());
const headers = { "X-Workbench-Token": session.token };
const paths = [
  "/api/workspace", "/api/projects-space", "/api/projects-space/relations", "/api/projects-space/skill-usage",
  "/api/collection/notes", "/api/collection/notes/meta", "/api/cockpit/agents", "/api/cockpit/rules", "/api/my-skills",
  "/api/aihot", "/api/storage/status", "/api/calendar/status", "/api/connections", "/api/ai-access",
];
for (const p of paths) {
  const ts = [];
  let bytes = 0, status = 0;
  for (let i = 0; i < N; i++) {
    const t = performance.now();
    const r = await fetch(base + p, { headers });
    const b = await r.arrayBuffer();
    ts.push(performance.now() - t);
    bytes = b.byteLength;
    status = r.status;
  }
  const order = [...ts].sort((a, b) => a - b);
  console.log(p.padEnd(34), String(status).padEnd(4), "bytes", String(bytes).padStart(8),
    " first", ts[0].toFixed(0).padStart(5), " median", order[Math.floor(N / 2)].toFixed(0).padStart(5), " max", order[N - 1].toFixed(0).padStart(6), "ms");
}
