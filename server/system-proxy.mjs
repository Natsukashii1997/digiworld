// launchd 起的服务没有终端里的代理变量，要联网的子进程（在线 AI、采集网页）得自己带上系统代理（LESSONS G-19）。
// 只读系统设置里的 HTTP(S) 代理；已有代理变量就原样用。
import { execFile } from 'node:child_process';

const field = (text, name) => text.match(new RegExp(`^\\s*${name} : (\\S+)\\s*$`, 'm'))?.[1];

export function proxyVariables(text) {
  const of = kind => {
    const host = field(text, `${kind}Proxy`), port = field(text, `${kind}Port`);
    return field(text, `${kind}Enable`) === '1' && /^[\w.-]+$/.test(host || '') && /^\d{1,5}$/.test(port || '') ? `http://${host}:${port}` : null;
  };
  const https = of('HTTPS'), http = of('HTTP'), out = {};
  if (https) out.HTTPS_PROXY = https;
  if (http) out.HTTP_PROXY = http;
  if (https || http) out.NO_PROXY = 'localhost,127.0.0.1,::1';
  return out;
}

export async function withSystemProxy(environment = process.env, { read = readSystemProxy } = {}) {
  if (['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy'].some(name => environment[name])) return { ...environment };
  return { ...environment, ...proxyVariables(await read().catch(() => '')) };
}

const readSystemProxy = () => process.platform !== 'darwin' ? Promise.resolve('')
  : new Promise((resolve, reject) => execFile('/usr/sbin/scutil', ['--proxy'], { timeout: 5000 }, (error, stdout) => error ? reject(error) : resolve(stdout)));
