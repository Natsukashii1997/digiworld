// 跑一个子进程：输入走标准输入，输出有上限，超时或取消就连同它的子进程一起结束。
import { spawn } from 'node:child_process';

export function runChild(command, args, { env, cwd, input = '', timeoutMs, maxBytes = 32 * 1024 * 1024, signal } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('已取消'));
    const child = spawn(command, args, { env, cwd, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [], err = [];
    let size = 0, reason = null;
    const signalAll = name => { try { process.kill(-child.pid, name); } catch { child.kill(name); } };
    let hard;
    // 先让它自己收尾（关浏览器、删临时目录），三秒还没走就强制结束
    const stop = why => { if (reason) return; reason = why; signalAll('SIGTERM'); hard = setTimeout(() => signalAll('SIGKILL'), 3000); };
    const timer = setTimeout(() => stop('timeout'), timeoutMs);
    const onAbort = () => stop('abort');
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', part => { size += part.length; if (size > maxBytes) stop('size'); else out.push(part); });
    child.stderr.on('data', part => { if (err.length < 200) err.push(part); });
    child.stdin.on('error', () => {}); // 子进程没读完就退出：看退出码
    child.on('error', error => { clearTimeout(timer); clearTimeout(hard); signal?.removeEventListener('abort', onAbort); reject(error); });
    child.on('close', code => {
      clearTimeout(timer);
      clearTimeout(hard);
      signal?.removeEventListener('abort', onAbort);
      if (reason === 'abort') return reject(new Error('已取消'));
      resolve({ code, reason, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    });
    child.stdin.end(input);
  });
}
