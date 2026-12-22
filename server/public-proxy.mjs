// 采集网页时浏览器唯一的出口（#199）：每个连接先解析域名，全是公开地址才放行，并且就连核对过的那个地址。
// 本机有上级代理时，也只把核对过的地址交给它，不把域名交出去再解析一次。
import { lookup } from 'node:dns/promises';
import http from 'node:http';
import net, { BlockList, isIP } from 'node:net';

const CONNECT_TIMEOUT = 15_000;
const HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'proxy-authorization']);
const problem = (code, message = code) => Object.assign(new Error(message), { code });
// 代理软件的「虚拟地址」段：看不出背后真实是哪里，不放行，单独说明原因
const FAKE = new BlockList();
FAKE.addSubnet('198.18.0.0', 15, 'ipv4');

export function upstreamOf(env) {
  const value = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy'].map(name => env[name]?.trim()).find(Boolean);
  if (!value) return null;
  let url;
  try { url = new URL(value.includes('://') ? value : `http://${value}`); } catch { throw problem('EPROXY'); }
  if (url.protocol !== 'http:') throw problem('EPROXY');
  return { host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port || 80),
    headers: url.username ? { 'proxy-authorization': `Basic ${Buffer.from(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`).toString('base64')}` } : {} };
}

/** isPrivate 判断一个地址是不是本机或内网。返回代理地址、被拦下的主机名（refused）和连不上的原因（failed）。 */
export async function startPublicProxy({ isPrivate, env = process.env, resolve = host => lookup(host, { all: true }) }) {
  const refused = new Map(), failed = new Map(), open = new Set(), upstream = upstreamOf(env);
  const track = socket => { open.add(socket); socket.on('close', () => open.delete(socket)); socket.on('error', () => socket.destroy()); return socket; };

  async function address(host) {
    const found = isIP(host) ? [{ address: host }] : await resolve(host);
    if (!found.length) throw problem('ENOTFOUND');
    if (found.some(one => isIP(one.address) === 4 && FAKE.check(one.address))) throw problem('FAKE');
    if (found.some(one => isPrivate(one.address))) throw problem('PRIVATE');
    return (found.find(one => isIP(one.address) === 4) || found[0]).address;
  }
  const straight = (host, port) => new Promise((ok, bad) => {
    const socket = track(net.connect({ host, port }));
    const timer = setTimeout(() => { bad(problem('ETIMEDOUT')); socket.destroy(); }, CONNECT_TIMEOUT);
    socket.once('connect', () => { clearTimeout(timer); ok(socket); });
    socket.once('error', error => { clearTimeout(timer); bad(error); });
  });
  const through = (host, port) => new Promise((ok, bad) => {
    const target = `${isIP(host) === 6 ? `[${host}]` : host}:${port}`;
    const asking = http.request({ host: upstream.host, port: upstream.port, method: 'CONNECT', path: target, agent: false, timeout: CONNECT_TIMEOUT, headers: { host: target, ...upstream.headers } });
    asking.on('connect', (answer, socket, head) => {
      track(socket);
      socket.setTimeout(0);
      if (answer.statusCode !== 200) { socket.destroy(); return bad(problem('EUPSTREAM')); }
      if (head.length) socket.unshift(head);
      ok(socket);
    });
    asking.on('response', answer => { answer.destroy(); bad(problem('EUPSTREAM')); });
    asking.on('timeout', () => asking.destroy(problem('ETIMEDOUT')));
    asking.on('error', bad);
    asking.end();
  });
  async function dial(url, fallbackPort) {
    const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    try {
      const checked = await address(host);
      return await (upstream ? through : straight)(checked, Number(url.port || fallbackPort));
    } catch (error) {
      if (['PRIVATE', 'FAKE'].includes(error.code)) refused.set(host, error.code); else failed.set(host, error.code || error.message);
      throw error;
    }
  }

  const server = http.createServer(async (request, response) => {
    let socket;
    try {
      const url = new URL(request.url);
      if (url.protocol !== 'http:') throw problem('EPROTO');
      socket = await dial(url, 80);
      const headers = {};
      for (const [name, value] of Object.entries(request.headers)) if (!HOP.has(name)) headers[name] = value;
      const onward = http.request({ createConnection: () => socket, method: request.method, path: url.pathname + url.search, headers: { ...headers, connection: 'close' }, setHost: false }, answer => {
        answer.on('error', () => response.destroy());
        // 对方的状态码或响应头不合法时这里会抛错：只断这一个请求，不能让整个采集跟着退出
        try { response.writeHead(answer.statusCode, Object.fromEntries(Object.entries(answer.headers).filter(([name]) => !HOP.has(name)))); }
        catch { onward.destroy(); response.destroy(); return; }
        answer.pipe(response);
      });
      onward.on('error', () => response.destroy());
      onward.on('close', () => { if (!response.headersSent) response.destroy(); }); // 对方要换协议（101）之类没有正常回应的，不留着干等
      response.on('close', () => onward.destroy());
      request.pipe(onward);
    } catch { socket?.destroy(); response.destroy(); }
  });
  server.on('connect', async (request, client, head) => {
    track(client);
    try {
      const socket = await dial(new URL(`http://${request.url}`), 443);
      if (client.destroyed) return socket.destroy();
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) socket.write(head);
      socket.pipe(client).pipe(socket);
      socket.on('close', () => client.destroy());
      client.on('close', () => socket.destroy());
    } catch (error) { client.end(`HTTP/1.1 ${['PRIVATE', 'FAKE'].includes(error.code) ? '403 Forbidden' : '502 Bad Gateway'}\r\n\r\n`); }
  });
  server.on('connection', track);
  server.on('clientError', (_error, socket) => socket.destroy());
  await new Promise((ok, bad) => { server.once('error', bad); server.listen(0, '127.0.0.1', ok); });
  return { server: `http://127.0.0.1:${server.address().port}`, refused, failed, viaUpstream: Boolean(upstream),
    close: () => new Promise(ok => { server.close(() => ok()); for (const socket of open) socket.destroy(); }) };
}
