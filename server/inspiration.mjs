// 设计灵感采集器（#199）：贴一个公开网址，拿回首屏截图、配色、字体、间距和给 AI 用的 DESIGN.md。
// 不调用 AI。结果先只放内存给页面看，点「存进 Design 资产」才由页面走现有的效果图和工作区接口保存。
import { isIP } from 'node:net';
import { join } from 'node:path';
import { createJobs } from './jobs.mjs';
import { runChild } from './run-child.mjs';
import { withSystemProxy } from './system-proxy.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const LOCAL = '只能采集公开网页，本机和内网地址不行';
const LOGIN = /(^|[/.#!])(log-?in|log-?on|sign-?in|sso|passport|auth|oauth2?|account\/begin)([/.?#]|$)|^(accounts?|id|identity)\./i;
const LOGIN_TITLE = /^\s*(log ?in|sign ?in|登录|登陆|用户登录|请登录|請登入|登入)(?![a-z])/i;
const isLogin = url => LOGIN.test(url.hostname + url.pathname + url.hash);

export function publicUrl(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw || raw.length > 2000) throw fail('请贴一个网址');
  let url;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[^/]+:\d+(\/|$)/.test(raw) ? raw : `https://${raw}`); } catch { throw fail('这不是有效的网址'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw fail('只支持 http 和 https 网址');
  if (url.username || url.password) throw fail('网址里不能带账号密码');
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  // 直接写 IP 的一律不收：公开网站用不着，省得逐段判断内网
  if (isIP(host) || !host.includes('.') || /\.(local|localhost|internal|lan|home|arpa)$/i.test(host)) throw fail(LOCAL);
  url.hash = '';
  return url.href;
}

const REASON = {
  address: `${LOCAL}。`,
  fake: '本机的代理软件给这个网站用了虚拟地址，核对不了它真实在哪，没有打开。',
  resolved: '本机把这个网站解析到了内网地址，没有打开。它可能真是内网网站；也可能本机解析不准，平时要靠代理才打得开，这种网站采集不了。',
  proxy: '本机设的代理用不了（只支持 HTTP 代理），没有打开。',
  browser: '采集用的浏览器还没装好。在项目目录运行 npx playwright-core install chromium，再试一次。',
};
const VIA = ' 这台电脑走代理上网，而采集时域名在本机解析，也可能是解析不准，这种网站采集不了。';
export function explainOpen(detail = '') {
  if (/ERR_NAME_NOT_RESOLVED/.test(detail)) return '找不到这个网站，检查一下网址有没有写错。';
  if (/timeout/i.test(detail)) return '网页一分钟没打开，可能网络不通或网站太慢。';
  if (/ERR_CERT/.test(detail)) return '这个网站的安全证书有问题，没有打开。';
  if (/ERR_|refused|reset/i.test(detail)) return '网页打不开，可能网络不通，或者对方拒绝了访问。';
  return `没采到：${detail || '原因不明'}`;
}

// 打开了但不是想要的那一页：不给半成品。
export function pageProblem(result, requested) {
  if ([401, 403].includes(result.httpStatus)) return `网站不让访问（${result.httpStatus}），可能要登录，或者拦了自动打开的浏览器。`;
  if (result.httpStatus >= 400) return `网站返回错误（${result.httpStatus}），没有采集。`;
  // 最后停下的那一页也要是公开网址，规则和入口一样
  try { publicUrl(result.url); } catch { return `网页跳到了别处：${LOCAL}。`; }
  const landed = new URL(result.url), asked = new URL(requested);
  if (!isLogin(asked) && (isLogin(landed) || result.password || LOGIN_TITLE.test(result.title || ''))) return '这个网页要登录才能看，第一版不支持。';
  if (!result.colors.length || !result.fonts.length) return '网页打开了，但没量到配色和字体，可能是空白页或要先通过人机验证。';
  return null;
}

export async function runWorker(url, signal) {
  const run = await runChild(process.execPath, [join(import.meta.dirname, 'inspiration-worker.mjs')], {
    env: await withSystemProxy(), cwd: import.meta.dirname, input: JSON.stringify({ url }), timeoutMs: 120_000, signal });
  if (run.reason === 'timeout') throw fail('两分钟还没采完，已经停下。这个网页可能太重，换一页试试。');
  try { return JSON.parse(run.stdout); } catch { throw fail('采集程序意外退出，请再试一次。'); }
}

export function createInspiration({ worker = runWorker } = {}) {
  const jobs = createJobs({ keep: 4 });
  return {
    start(input) {
      const url = publicUrl(input?.url);
      return jobs.start('extract', async signal => {
        const reply = await worker(url, signal);
        if (!reply.ok) throw fail(REASON[reply.code] || explainOpen(reply.detail) + (reply.viaUpstream ? VIA : ''));
        const problem = pageProblem(reply.result, url);
        if (problem) throw fail(problem);
        const { title, password, ...kept } = reply.result;
        return { ...kept, requested: url, image: reply.image, at: new Date().toISOString() };
      });
    },
    job: id => jobs.get(id),
    cancel: id => jobs.cancel(id),
    close: () => jobs.close(),
  };
}
