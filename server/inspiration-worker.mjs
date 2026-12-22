// 设计灵感采集器的子进程（#199）：用 dembrandt（MIT）打开一个公开网页，量出配色、字体、间距，截一张首屏。
// 单独一个进程：浏览器卡住时父进程能连它一起结束。联网只有浏览器一条路，全部经 public-proxy.mjs 核对地址。
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { isIP } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { startPublicProxy } from './public-proxy.mjs';

const entry = import.meta.resolve('dembrandt');
// 判断内网地址的函数没列进包的对外出口，按路径取；版本在 package.json 里钉死，升级时由测试核对还在不在。
const lib = name => import(new URL(`./lib/${name}.js`, entry));
const spinner = new Proxy({ text: '' }, { get: (target, key, self) => key in target ? target[key] : () => self });

// dembrandt 会替访客点「接受 Cookie」、年龄确认、弹窗里的「继续」（实测把登录页的第三方登录也点了）。
// 采集只是看，不替任何人点同意：它要送进网页执行的脚本里，凡是带点击的整段不送；Cookie 弹窗只是藏起来，不算同意也不算拒绝。
export function neverClick(page) {
  for (const [proto, nothing] of [[Object.getPrototypeOf(page.mainFrame()), () => null], [Object.getPrototypeOf(page), () => []]]) {
    if (!Object.hasOwn(proto, 'evaluate')) throw new Error('浏览器接口变了，没法保证不点击');
    const evaluate = proto.evaluate;
    if (evaluate.lookOnly) continue;
    proto.evaluate = function (script, ...rest) { return /\bclick\b/.test(String(script)) ? Promise.resolve(nothing()) : evaluate.call(this, script, ...rest); };
    proto.evaluate.lookOnly = true;
  }
}
export function hideConsent() {
  const hide = () => {
    const style = document.createElement('style');
    style.textContent = `#onetrust-consent-sdk, #CybotCookiebotDialog, #CybotCookiebotDialogBodyUnderlay, .qc-cmp2-container, #usercentrics-root, #usercentrics-cmp-ui,
      [id^="sp_message_container"], #truste-consent-track, .truste_overlay, .truste_box_overlay, .osano-cm-window, .cky-consent-container, .cky-overlay,
      #cookiebanner, .cookiebanner, #cookie-banner, .cookie-banner, #cookie-consent, .cookie-consent, .cc-window, #didomi-host, .fc-consent-root { display: none !important; }`;
    document.head?.append(style);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hide, { once: true }); else hide();
}

/** 盯着主页面最后停在哪：最终网址（含 # 后面）、状态码、标题、是不是摆着密码框。关页面之前看一眼。 */
export function watchPage(context, seen) {
  const newPage = context.newPage.bind(context), close = context.close.bind(context);
  let page;
  context.newPage = async () => {
    page = await newPage();
    neverClick(page);
    const main = request => { try { return request.isNavigationRequest() && request.frame() === page.mainFrame(); } catch { return false; } };
    page.on('request', request => { if (main(request)) seen.asked = request.url(); });
    page.on('response', response => { if (main(response.request())) seen.status = response.status(); });
    return page;
  };
  context.close = async () => {
    try {
      seen.url = page.url();
      Object.assign(seen, await Promise.race([page.evaluate(() => ({ title: document.title.slice(0, 200),
        password: [...document.querySelectorAll('input[type=password]')].some(field => field.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && field.getBoundingClientRect().width > 0) })),
      new Promise(resolve => setTimeout(resolve, 3000, {}))]));
    } catch { /* 页面已经没了：按已知的判断 */ }
    return close();
  };
}

/** 被出口拦下的原因。平时靠代理上网的，本机直接解析可能拿到错的内网地址：别一口咬定对方是内网。 */
export const refusedCode = (reason, host, viaUpstream) => reason === 'FAKE' ? 'fake' : viaUpstream && !isIP(host.replace(/^\[|\]$/g, '')) ? 'resolved' : 'address';

export async function extract(url, { env = process.env } = {}) {
  const [{ extractBranding }, { generateDesignMd }, { isPrivateAddress }] = await Promise.all([import('dembrandt/extractors'), import('dembrandt/markdown'), lib('public-fetch')]);
  // dembrandt 在浏览器读不到图片时会改由本进程去下载，绕开浏览器那条路：整个关掉，配色少一个图标来源而已
  globalThis.fetch = async () => { throw new Error('采集只经浏览器联网'); };
  const { chromium } = createRequire(entry)('playwright-core');
  if (!existsSync(chromium.executablePath())) return { ok: false, code: 'browser' };
  let guard;
  try { guard = await startPublicProxy({ isPrivate: isPrivateAddress, env }); } catch { return { ok: false, code: 'proxy' }; }
  const folder = await mkdtemp(join(tmpdir(), 'digiworld-inspiration-')), seen = { url, asked: url };
  let browser;
  try {
    browser = await chromium.launch({ headless: true, proxy: { server: guard.server, bypass: '<-loopback>' }, args: ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp'] });
    const open = browser.newContext.bind(browser);
    browser.newContext = async options => { const context = await open(options); await context.addInitScript(hideConsent); watchPage(context, seen); return context; };
    const shot = join(folder, 'page.jpg');
    const data = await extractBranding(url, spinner, browser, { navigationTimeout: 60_000, screenshotPath: shot, reveal: false, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
    return { ok: true, result: { ...summary(data, generateDesignMd(data, {})), url: seen.url, httpStatus: seen.status ?? data.meta?.httpStatus ?? null, title: seen.title || '', password: Boolean(seen.password) },
      image: (await readFile(shot)).toString('base64') };
  } catch (error) {
    const host = (() => { try { return new URL(seen.asked).hostname; } catch { return ''; } })();
    const why = guard.failed.get(host), detail = String(error?.message || error).split('\n')[0].slice(0, 300);
    if (guard.refused.has(host)) return { ok: false, code: refusedCode(guard.refused.get(host), host, guard.viaUpstream) };
    return { ok: false, code: 'open', viaUpstream: guard.viaUpstream, detail: ['ENOTFOUND', 'EAI_AGAIN'].includes(why) ? 'net::ERR_NAME_NOT_RESOLVED' : detail };
  } finally {
    await browser?.close().catch(() => {});
    await guard.close();
    await rm(folder, { recursive: true, force: true });
  }
}

export function summary(data, designMd) {
  const fonts = new Map();
  for (const style of data.typography?.styles || []) {
    if (!style.family) continue;
    const font = fonts.get(style.family) || { family: style.family, sizes: [], weights: [] };
    const size = String(style.size || '').split(' ')[0];
    if (size && !font.sizes.includes(size)) font.sizes.push(size);
    if (style.weight && !font.weights.includes(String(style.weight))) font.weights.push(String(style.weight));
    fonts.set(style.family, font);
  }
  return {
    url: data.url, siteName: String(data.siteName || ''), httpStatus: data.meta?.httpStatus ?? null,
    colors: (data.colors?.palette || []).map(c => ({ hex: String(c.normalized || c.color), count: c.count || 0 })).filter(c => /^#[0-9a-f]{6,8}$/i.test(c.hex)).slice(0, 14),
    fonts: [...fonts.values()].slice(0, 8).map(f => ({ ...f, sizes: f.sizes.slice(0, 8), weights: f.weights.slice(0, 6) })),
    spacing: (data.spacing?.commonValues || []).map(v => String(v.px)).slice(0, 12),
    radius: (data.borderRadius?.values || []).map(v => String(v.value)).filter(v => /^\S+$/.test(v)).slice(0, 8),
    designMd,
  };
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  // 父进程没了也不留在后台：到点自己结束，浏览器跟着断开
  setTimeout(() => process.exit(1), 150_000).unref();
  const { url } = JSON.parse(await text(process.stdin));
  // dembrandt 会往标准输出打字：正式结果单独走文件描述符 1，其余全改到标准错误
  console.log = console.info = (...args) => console.error(...args);
  const reply = JSON.stringify(await extract(url));
  process.stdout.write(reply, () => process.exit(0));
}
