// 待处理收件箱（汇总、分诊、角标）已没有页面在用，#149 删除；这里只剩项目卡的未存档天数。
// 未知、目录变化、身份冲突不推断未存档。
export function projectSavepointAge(project, read, now = Date.now()) {
  if (project.identityConflict || project.localPaths?.length !== 1) return null;
  const matches = read?.root === project.localPaths[0] && read.locations === JSON.stringify(project.locations || project.localPaths);
  const at = matches ? read.lastAt : project.recentUpdate?.state === "ok" && project.recentUpdate.source === "Git" ? project.recentUpdate.at : null;
  return at && Number.isFinite(Date.parse(at)) ? Math.max(0, (now - Date.parse(at)) / 86400000) : null;
}
