// 跑一个子进程：输入走标准输入，输出有上限；超时、取消或输出过大就连同它带出来的所有进程一起结束，确认都走了才算完。
import { execFile, spawn } from 'node:child_process';

const GRACE = 3000, CHECK = 200, LAST = 2000;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const processes = () => new Promise(resolve => execFile('/bin/ps', ['-axo', 'pid=,ppid=,pgid=,lstart='], { maxBuffer: 8 * 1024 * 1024, env: { LC_ALL: 'C', PATH: '/usr/bin:/bin' } }, (error, stdout) =>
  resolve(error ? null : stdout.split('\n').map(line => line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+?)\s*$/)).filter(Boolean).map(([, pid, ppid, pgid, born]) => ({ pid: +pid, ppid: +ppid, pgid: +pgid, born })))));

/**
 * 认住一棵进程树。浏览器会自己另起一个进程组，父进程一走它就改挂到系统名下，所以要在还连着的时候记下来，
 * 之后按「编号 + 启动时间」认，编号被别的程序重新用了也不会误伤。
 */
function trackTree(root) {
  const known = new Map(); // pid → 启动时间
  return async () => {
    const list = await processes();
    if (!list) return null;
    const groups = new Set([root]), alive = new Map(list.map(one => [one.pid, one]));
    const mine = one => known.get(one.pid) === one.born;
    for (const one of list) if (mine(one) && one.pid === one.pgid) groups.add(one.pid);
    for (let grew = true; grew;) {
      grew = false;
      for (const one of list) if (!mine(one) && one.pid !== process.pid && (one.pid === root && !known.has(root) || groups.has(one.pgid) || alive.has(one.ppid) && mine(alive.get(one.ppid)))) {
        known.set(one.pid, one.born); grew = true;
        if (one.pid === one.pgid) groups.add(one.pid);
      }
    }
    return list.filter(mine).map(one => one.pid);
  };
}

export function runChild(command, args, { env, cwd, input = '', timeoutMs, maxBytes = 32 * 1024 * 1024, signal } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('已取消'));
    const child = spawn(command, args, { env, cwd, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [], err = [];
    let size = 0, reason = null, cleaned = null;
    const kill = (pid, name) => { try { process.kill(pid, name); } catch { /* 已经走了 */ } };
    // 先让它自己收尾（关浏览器、删临时目录），三秒还没走干净就强制结束；都不在了才放行
    async function clean() {
      const survivors = trackTree(child.pid);
      let left = await survivors();
      kill(-child.pid, 'SIGTERM');
      const wait = async until => { while (Date.now() < until && (left === null || left.length)) { await pause(CHECK); left = await survivors(); } };
      await wait(Date.now() + GRACE);
      if (left === null || left.length) {
        kill(-child.pid, 'SIGKILL');
        for (const pid of left || []) kill(pid, 'SIGKILL');
        await wait(Date.now() + LAST);
      }
      // 有后代攥着输出管道不放时 close 不会来：清理完就不再等它的输出
      child.stdout.destroy(); child.stderr.destroy();
      if (left?.length) console.error(`子进程没能结束干净：${left.join('、')}`);
    }
    const stop = why => { if (reason || cleaned) return; reason = why; cleaned = clean(); };
    const timer = setTimeout(() => stop('timeout'), timeoutMs);
    const onAbort = () => stop('abort');
    signal?.addEventListener('abort', onAbort, { once: true });
    const settle = () => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); };
    child.stdout.on('data', part => { size += part.length; if (size > maxBytes) stop('size'); else out.push(part); });
    child.stderr.on('data', part => { if (err.length < 200) err.push(part); });
    child.stdin.on('error', () => {}); // 子进程没读完就退出：看退出码
    child.on('error', error => { settle(); reject(error); });
    const finish = async code => {
      settle();
      await cleaned;
      if (reason === 'abort') return reject(new Error('已取消'));
      resolve({ code, reason, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    };
    child.on('close', code => void finish(code));
    child.stdin.end(input);
  });
}
