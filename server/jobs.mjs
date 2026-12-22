// 要等几十秒的动作（问 AI、采集网页、选文件夹）：先回编号，页面轮询结果。只放内存，服务重启就没了。
import { randomUUID } from 'node:crypto';

export function createJobs({ keep = 20 } = {}) {
  const jobs = new Map();
  const view = ({ id, state, result, error }) => ({ id, state, ...(state === 'done' && { result }), ...(state === 'failed' && { error }) });
  return {
    // 同一类动作只留最新的一次：离开页面又回来重做时，新的顶掉还在跑的旧的。
    start(kind, run) {
      for (const old of jobs.values()) if (old.kind === kind && old.state === 'running') this.cancel(old.id, '已被新的一次代替');
      const job = { id: randomUUID(), kind, state: 'running', abort: new AbortController() };
      jobs.set(job.id, job);
      for (const [id, old] of jobs) if (jobs.size > keep && old.state !== 'running') jobs.delete(id);
      job.done = Promise.resolve().then(() => run(job.abort.signal)).then(
        result => { if (job.state === 'running') Object.assign(job, { state: 'done', result }); },
        error => { if (job.state === 'running') Object.assign(job, { state: 'failed', error: error?.message || '没成功，请重试' }); });
      return view(job);
    },
    get(id) {
      const job = jobs.get(id);
      if (!job) throw Object.assign(new Error('这次操作的结果已经不在了，请重新来一次'), { status: 404 });
      return view(job);
    },
    cancel(id, why = '已取消') {
      const job = jobs.get(id);
      if (job?.state === 'running') { Object.assign(job, { state: 'failed', error: why }); job.abort.abort(); }
      return this.get(id);
    },
    async close() {
      const running = [...jobs.values()].filter(job => job.state === 'running');
      for (const job of running) job.abort.abort();
      await Promise.allSettled(running.map(job => job.done));
    },
  };
}
