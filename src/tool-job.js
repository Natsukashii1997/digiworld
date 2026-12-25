// 要等几十秒的动作（#199）：先拿编号，再每秒问一次结果。离开页面就停止询问。
import { request } from "./api.js";

export async function waitJob(kind, job, { ask = request, every = 1000, alive = () => true, onProgress, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  let now = job;
  while (now.state === "running") {
    await sleep(every);
    if (!alive()) return null;
    now = await ask(`/${kind}/jobs/${job.id}`);
    if (now.progress) onProgress?.(now.progress);
  }
  if (now.state === "failed") throw new Error(now.error);
  return now.result;
}
export const cancelJob = (kind, id) => request(`/${kind}/jobs/${id}/cancel`, {});
