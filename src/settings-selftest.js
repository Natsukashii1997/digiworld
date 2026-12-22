// 设置页开机自检：每行由现有事实源派生；读取中、读取失败都单独标出，不冒充关闭、从未使用或正常。
import { calendarPermissionLabel, latestUse, savepointThresholds } from "./settings-v16.js";
import { FULL_BACKUP_LIMITS } from "./full-backup-contract.js";

export const MARK_GLYPH = { bad: "✗", warn: "!", unknown: "?", net: "●", ok: "✓", idle: "·", loading: "…" };
const RANK = { bad: 0, warn: 1, unknown: 1, net: 2, ok: 3, idle: 4, loading: 5 };
const ANOMALY = ["failed", "unknown", "not_applied"];
// 能力开关只剩常驻服务：Vault 写入、Agent 配置、模型 / API 的写接口已下线（#111）。
const CAPS = [["daemon", "常驻服务"]];

const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;
const when = (at) => new Date(at).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

// 最近一次异常记录（使用失败 / 结果未知，或申请未生效）的编号；「知道了」按这个编号记住
function anomaly(id, usage, history) {
  const use = usage?.capabilities?.[id];
  const op = (history?.items || []).filter((r) => r.capability === id).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  const useBad = use && use.outcome !== "verified" ? { key: use.id, at: use.at } : null;
  const opBad = op && ANOMALY.includes(op.status) ? { key: op.operationId, at: op.at, notApplied: op.status === "not_applied" } : null;
  if (!useBad) return opBad;
  if (!opBad) return useBad;
  return Date.parse(opBad.at) > Date.parse(useBad.at) ? opBad : { ...useBad, notApplied: opBad.notApplied };
}

function capabilityRow(id, label, settings, usage, history) {
  if (!settings) return { id, label, mark: "loading", result: "读取中…" };
  if (settings.error) return { id, label, mark: "unknown", result: `授权状态读取失败 · 未知` };
  const on = settings.enabled?.[id] === true, last = latestUse(usage, id), bad = anomaly(id, usage, history);
  const result = `${on ? "已开启" : "关闭"} · ${last}${bad?.notApplied ? " · 申请未生效" : ""}`;
  if (on) return { id, label, mark: "net", result, on, capability: id };
  if (usage?.error || history?.error) return { id, label, mark: "unknown", result, capability: id };
  if (!usage || !history) return { id, label, mark: "loading", result, capability: id };
  return { id, label, mark: bad ? "warn" : "ok", result, on, capability: id, ackKey: bad?.key };
}

// 目录身份变化、等本人重新确认的知识来源；有一个就挡住读取、共享和个人说明开放。
export function reconfirmSources(state) {
  const c = state?.connections || {}, sources = c.knowledgeSources || [];
  return (c.knowledgeSourceHealth || []).filter((h) => h.status === "needs_reconfirmation")
    .map((h) => sources.find((s) => s.id === h.sourceId)).filter(Boolean);
}

// downloaded：本页刚下载过恢复包（生成记录不证明文件已存到磁盘）
export function selfTestRows({ state, settings, history, calendar, usage, aihot, aihotError, storage, ai, downloaded = false, acks = {} }) {
  const c = state.connections || {}, sources = c.knowledgeSources || [];
  const rows = [];
  // 完整备份
  if (!storage) rows.push({ id: "backup", label: "完整备份", mark: "loading", result: "读取中…" });
  else if (storage.error) rows.push({ id: "backup", label: "完整备份", mark: "unknown", result: `备份信息待核实 · ${storage.error}` });
  else {
    // 「需打包」是会进完整备份的那部分（不含逆向证据、语音模型），和 1 GiB 打包上限比的是它；数据目录总量单列（#118）。
    const s = storage.size, b = storage.lastBackup || {};
    const packed = s?.state === "ok" && Number.isFinite(s.backupBytes) ? ` · 需打包 ${mb(s.backupBytes)} / 上限 1 GiB（${mb(FULL_BACKUP_LIMITS.dataBytes)}）` : "";
    const size = s?.state === "ok" ? `${packed} · 数据目录共 ${mb(s.bytes)}、${s.files.toLocaleString("en-US")} 个文件` : "";
    if (b.state === "ok") rows.push({ id: "backup", label: "完整备份", mark: "ok", result: downloaded ? "刚刚下载过恢复包 · 请确认已存到磁盘" : `${when(b.at)} 生成并校验${size}` });
    else if (b.state === "none") rows.push({ id: "backup", label: "完整备份", mark: "bad", result: `从未成功${size}` });
    else if (b.state === "pending") rows.push({ id: "backup", label: "完整备份", mark: "warn", result: `生成记录待核对${size}` });
    else rows.push({ id: "backup", label: "完整备份", mark: "unknown", result: b.reason || "备份信息未知" });
  }
  // 能力开关
  for (const [id, label] of CAPS) rows.push(capabilityRow(id, label, settings, usage, history));
  // 知识开放：任一来源开放给 Agent 或个人说明开放就算开着
  {
    const shared = sources.filter((s) => s.agentSharing).map((s) => s.name), profile = state.knowledgeZones?.profileSharing === true;
    const bad = anomaly("knowledge", usage, history), last = latestUse(usage, "knowledge"), reconfirm = reconfirmSources(state);
    if (reconfirm.length) rows.push({ id: "knowledge", label: "知识开放", mark: "bad", result: `${reconfirm.map((s) => `「${s.name}」`).join("、")}需重新确认目录 · 读取与共享已暂停，点「管理」处理` });
    else if (shared.length || profile) rows.push({ id: "knowledge", label: "知识开放", mark: "net", result: `已开放：${[...shared, ...(profile ? ["个人说明"] : [])].join("、")} · ${last}` });
    else if (!sources.length) rows.push({ id: "knowledge", label: "知识开放", mark: "idle", result: "尚未连接知识来源" });
    else rows.push({ id: "knowledge", label: "知识开放", mark: usage?.error || history?.error ? "unknown" : !usage || !history ? "loading" : bad ? "warn" : "ok", result: `${sources.length} 个来源与个人说明都关闭 · ${last}`, ackKey: bad?.key });
  }
  // 网络访问（AI HOT）
  if (aihotError) rows.push({ id: "aihot", label: "网络访问", mark: "unknown", result: `读取配置失败 · ${aihotError}` });
  else if (!aihot) rows.push({ id: "aihot", label: "网络访问", mark: "loading", result: "读取中…" });
  else rows.push({ id: "aihot", label: "网络访问", mark: aihot.settings.enabled ? "net" : "ok", on: aihot.settings.enabled, result: aihot.settings.enabled ? `AI HOT 已开启 · 每 ${aihot.settings.intervalHours} 小时更新` : "AI HOT 已关闭" });
  // 日历与提醒
  {
    const label = calendarPermissionLabel(calendar);
    const mark = { "读取中…": "loading", "未知": "unknown", "未接入": "idle", "已授权": "net", "部分授权": "net" }[label] || "ok";
    // 日历的建、改、删已下线（#111），这里只报告系统授权状态。
    const result = mark === "net" ? `${label} · 只读` : calendar?.error ? `未知 · ${calendar.error}` : label;
    rows.push({ id: "calendar", label: "日历与提醒", mark, result });
  }
  // AI 接入（全局规则 P-13，#185）：在线 AI 由选定的 Claude 或 Codex 来做（#199），逐项列在用的 AI 功能。
  // 划词翻译在数码世界桌面应用里用 Apple 翻译本机完成：桌面应用装了记「✓」，没装记空，核实不了记「?」。
  // 没传 ai 的旧调用方不出这一行。
  if (ai !== undefined) {
    const label = "AI 接入";
    if (!ai) rows.push({ id: "ai", label, mark: "loading", result: "读取中…" });
    else if (ai.error) rows.push({ id: "ai", label, mark: "unknown", result: `登记读取失败 · ${ai.error}` });
    else {
      const live = (ai.features || []).filter((f) => f.decision !== "已下线");
      const ext = live.map((f) => `${f.name.split("（")[0]} → ${f.external || f.executor}（${f.state || "状态未知"}）`).join("；");
      const mark = live.some((f) => f.installed == null) ? "unknown" : live.some((f) => f.installed === true) ? "ok" : "idle";
      rows.push({ id: "ai", label, mark, result: `${ai.defaultExecutor ? `在线 AI 由 ${ai.defaultExecutor.label} 来做` : "数码世界不调用在线 AI"}${ext ? ` · ${ext}` : ""}` });
    }
  }
  // 项目设置（名册只读，#71：扫描目录已下线）。资产交付目标已下线（#111）。
  const t = savepointThresholds(c);
  rows.push({ id: "scan", label: "项目设置", mark: "ok", result: `名册只读 · 停滞 ${c.projectStallDays || 7} 天 · 未存档 黄 ${t.warn} / 红 ${t.danger} 天` });
  // 「知道了」：只对同一条异常记录生效，新记录再亮
  for (const r of rows) if (r.mark === "warn" && r.ackKey && acks[r.id] === r.ackKey) { r.mark = "ok"; r.acked = true; }
  return rows.map((r, i) => ({ ...r, i })).sort((a, b) => RANK[a.mark] - RANK[b.mark] || a.i - b.i);
}

export function selfTestTally(rows) {
  const n = { bad: 0, warn: 0, ok: 0, loading: 0 };
  for (const r of rows) n[r.mark === "bad" ? "bad" : r.mark === "warn" || r.mark === "unknown" ? "warn" : r.mark === "loading" ? "loading" : "ok"]++;
  const verdict = n.loading ? "自检中…" : n.bad ? `还有 ${n.bad} 项要处理${n.warn ? `，${n.warn} 项要看一眼` : ""}` : n.warn ? `没有要处理的，${n.warn} 项要看一眼` : "全部正常";
  return { ...n, verdict };
}

// 「知道了」只记在本机浏览器；读写失败时当作没记住，不影响页面
const ACK_KEY = "workbench.settings.selftest.ack";
export function readAcks(storage = globalThis.localStorage) {
  try { const v = JSON.parse(storage?.getItem(ACK_KEY) || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
export function writeAck(id, key, storage = globalThis.localStorage) {
  const next = { ...readAcks(storage), [id]: key };
  try { storage?.setItem(ACK_KEY, JSON.stringify(next)); } catch { /* 记不住就下次再亮 */ }
  return next;
}
