// 要等几十秒的动作（问 AI、采集网页、选文件夹）：先回编号，页面轮询结果。只放内存，服务重启就没了。
import { randomUUID } from 'node:crypto';

export function createJobs({ keep = 20 } = {}) {
  const jobs = new Map(), running = new Set(); // running：真正还在跑的，被取消、被顶掉但没收完尾的也算
  let closed = false;
  const view = ({ id, state, result, error, progress }) => ({ id, state, ...(state === 'running' && progress && { progress }), ...(state === 'done' && { result }), ...(state === 'failed' && { error }) });
  return {
    // 同一类动作只留最新的一次：离开页面又回来重做时，新的顶掉还在跑的旧的。
    // firm：已经在动文件的，不能半路停，也不被顶掉；关服务时等它做完，照实给结果。
    start(kind, run, { firm = false } = {}) {
      if (closed) throw Object.assign(new Error('数码世界正在关闭，稍后再试'), { status: 503 });
      for (const old of jobs.values()) if (old.kind === kind && old.state === 'running' && !old.firm) this.cancel(old.id, '已被新的一次代替');
      const job = { id: randomUUID(), kind, firm, state: 'running', abort: new AbortController() };
      jobs.set(job.id, job);
      for (const [id, old] of jobs) if (jobs.size > keep && old.state !== 'running') jobs.delete(id);
      job.done = Promise.resolve().then(() => run(job.abort.signal, text => { job.progress = text; })).then(
        result => { if (job.state === 'running') Object.assign(job, { state: 'done', result }); },
        error => { if (job.state === 'running') Object.assign(job, { state: 'failed', error: error?.message || '没成功，请重试' }); });
      running.add(job.done);
      void job.done.then(() => running.delete(job.done));
      return view(job);
    },
    get(id) {
      const job = jobs.get(id);
      if (!job) throw Object.assign(new Error('这次操作的结果已经不在了，请重新来一次'), { status: 404 });
      return view(job);
    },
    firm: () => [...jobs.values()].some(job => job.firm && job.state === 'running'),
    cancel(id, why = '已取消') {
      const job = jobs.get(id);
      if (job?.firm && job.state === 'running') throw Object.assign(new Error('正在动文件，停不下来。做完可以撤销'), { status: 409 });
      if (job?.state === 'running') { Object.assign(job, { state: 'failed', error: why }); job.abort.abort(); }
      return this.get(id);
    },
    // 先不接新的，再把能停的都判为停下，最后等它们真的收完尾
    async close() {
      closed = true;
      for (const job of jobs.values()) if (job.state === 'running' && !job.firm) this.cancel(job.id, '数码世界关闭了，这次没做完');
      await Promise.all(running);
    },
  };
}
