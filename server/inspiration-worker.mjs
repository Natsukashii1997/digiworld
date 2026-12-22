// 设计灵感采集器的子进程（#199）：用 dembrandt（MIT）打开一个公开网页，量出配色、字体、间距，截一张首屏。
// 单独一个进程：浏览器卡住时父进程能连它一起结束。所有请求都经 dembrandt 自带的防护代理，网页带不到本机和内网地址。
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';

const entry = import.meta.resolve('dembrandt');
// 防护代理没列进包的对外出口，按路径取；版本在 package.json 里钉死，升级时由测试核对还在不在。
const lib = name => import(new URL(`./lib/${name}.js`, entry));
const spinner = new Proxy({ text: '' }, { get: (target, key, self) => key in target ? target[key] : () => self });

// dembrandt 会替访客点「接受 Cookie」、年龄确认、弹窗里的「继续」（实测把登录页的第三方登录也点了）。
// 采集只是看，不替任何人点同意：程序触发的点击全部作废，常见的 Cookie 弹窗只是藏起来，不算同意也不算拒绝。
export function lookOnly() {
  HTMLElement.prototype.click = function () {};
  const hide = () => {
    const style = document.createElement('style');
    style.textContent = `#onetrust-consent-sdk, #CybotCookiebotDialog, #CybotCookiebotDialogBodyUnderlay, .qc-cmp2-container, #usercentrics-root, #usercentrics-cmp-ui,
      [id^="sp_message_container"], #truste-consent-track, .truste_overlay, .truste_box_overlay, .osano-cm-window, .cky-consent-container, .cky-overlay,
      #cookiebanner, .cookiebanner, #cookie-banner, .cookie-banner, #cookie-consent, .cookie-consent, .cc-window, #didomi-host, .fc-consent-root { display: none !important; }`;
    document.head?.append(style);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hide, { once: true }); else hide();
}

export async function extract(url) {
  const [{ extractBranding }, { generateDesignMd }, guards, { refusedTarget, refusedHop }] = await Promise.all([
    import('dembrandt/extractors'), import('dembrandt/markdown'), lib('guard-proxy'), lib('public-fetch')]);
  const { chromium } = createRequire(entry)('playwright-core');
  if (!existsSync(chromium.executablePath())) return { ok: false, code: 'browser' };
  if (await refusedTarget(url)) return { ok: false, code: 'address' };
  const guard = await guards.startGuardProxy({ local: false });
  const folder = await mkdtemp(join(tmpdir(), 'digiworld-inspiration-'));
  let browser;
  try {
    const { proxy, args } = guards.guardLaunch(guard);
    browser = await chromium.launch({ headless: true, proxy, args });
    const open = browser.newContext.bind(browser);
    browser.newContext = async options => { const context = await open(options); await context.addInitScript(lookOnly); return context; };
    const shot = join(folder, 'page.jpg');
    const data = await extractBranding(url, spinner, browser, { navigationTimeout: 60_000, screenshotPath: shot, reveal: false, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
    if (await refusedHop(data.url, url)) return { ok: false, code: 'address' };
    return { ok: true, result: summary(data, generateDesignMd(data, {})), image: (await readFile(shot)).toString('base64') };
  } catch (error) {
    const message = String(error?.message || error);
    return { ok: false, code: guards.guardReason(guard, url, message) && guard.refused.size ? 'address' : 'open', detail: message.split('\n')[0].slice(0, 300) };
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
  const { url } = JSON.parse(await text(process.stdin));
  // dembrandt 会往标准输出打字：正式结果单独走文件描述符 1，其余全改到标准错误
  console.log = console.info = (...args) => console.error(...args);
  const reply = JSON.stringify(await extract(url));
  process.stdout.write(reply, () => process.exit(0));
}
