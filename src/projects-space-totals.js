// 项目空间顶栏「开着的 issue」合计（#132 审查 DWP133-P2-02）：有项目读不出来、有项目读满了上限是两回事，分开标。
// 读满上限时合计只是下限：数字后面跟「+」（和卡片上的 20+ 一样），标签写「至少」；读不出来写「有项目读不到」；两样都有写「数据不完整」。
export function issueTotals(items) {
  const known = items.filter((i) => i.github?.state === "ok");
  return {
    issues: known.reduce((n, i) => n + i.github.issues.open, 0),
    issuesPartial: known.length < items.filter((i) => i.github && i.github.state !== "none").length,
    issuesTruncated: known.some((i) => i.github.issues.truncated === true),
  };
}

export function issuesCaption(totals) {
  if (totals?.issuesPartial && totals?.issuesTruncated) return "开着的 issue · 数据不完整";
  if (totals?.issuesPartial) return "开着的 issue · 有项目读不到";
  if (totals?.issuesTruncated) return "开着的 issue · 至少";
  return "开着的 issue";
}
