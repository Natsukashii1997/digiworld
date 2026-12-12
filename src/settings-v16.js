export function savepointThresholds(connections) {
  return {
    warn: connections?.projectSavepointWarnDays ?? 1,
    danger: connections?.projectSavepointDangerDays ?? 3,
  };
}
export function latestUse(usage, id) {
  if (!usage) return "读取中…";
  if (usage.error || !usage.capabilities || !Object.hasOwn(usage.capabilities, id)) return "读取失败 · 未知";
  const row = usage.capabilities[id];
  if (!row) return "从未使用";
  if (!Number.isFinite(Date.parse(row.at))) return "读取失败 · 未知";
  const time = new Date(row.at).toLocaleString("zh-CN", { month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit" });
  return `${time} · ${row.outcome === "verified" ? "已核验" : row.outcome === "failed" ? "失败" : "结果未知"}`;
}
export function calendarPermissionLabel(value) {
  if (!value) return "读取中…";
  if (value.error) return "未知";
  if (!value.available) return "未接入";
  const a = value.access;
  if (a?.calendar === "authorized" && a?.reminders === "authorized")
    return "已授权";
  if (a?.calendar === "authorized" || a?.reminders === "authorized")
    return "部分授权";
  return "未授权";
}
