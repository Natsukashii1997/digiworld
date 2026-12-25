// #190 AI 划词助手 v2：划词翻译、译文替换做进数码世界桌面应用（Apple 翻译本机完成），不再依赖外部 Easydict。
// 网页部分（#selection 状态页、#/translate 结果小窗）用合成数据渲染；原生部分只做源码静态核对，真机由常浩验收。
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { selfTestRows } from '../src/settings-selftest.js';
import { createAiAccess } from '../server/ai-access.mjs';
import { openRepository } from '../server/repository.mjs';
import { startServer } from '../server/http.mjs';
import { seed } from '../src/store.js';
import { desktopAppProbe, desktopAppPaths } from '../server/desktop-app.mjs';

const root = join(import.meta.dirname, '..');
const out = join(root, 'test-results/selection-assistant'); await fs.mkdir(out, { recursive: true });
async function load(entry, name) {
  await build({ absWorkingDir: root, entryPoints: [entry], outfile: join(out, name), bundle: true, platform: 'node', format: 'esm',
    packages: 'external', loader: { '.css': 'empty' }, logLevel: 'silent' });
  return import(pathToFileURL(join(out, name)));
}
const { SelectionView, SelectionAssistantPage, statusRows, askNative, latestOnly, STEPS, PACK_HINT } = await load('src/SelectionAssistant.jsx', 'SelectionAssistant.mjs');
const { PopupView } = await load('src/TranslatePopup.jsx', 'TranslatePopup.mjs');
const { AiAccessPanel } = await load('src/AiAccessPanel.jsx', 'AiAccessPanel.mjs');
const swift = async name => fs.readFile(join(root, 'desktop/app-shell', name), 'utf8');

const STATUS = { shell: true, enabled: true, accessibility: true, languagePacks: { 'zh-en': 'installed', 'en-zh': 'installed' }, loginItem: 'enabled', build: 'abc1234' };
const view = read => renderToStaticMarkup(React.createElement(SelectionView, { read: { run() {}, error: '', ...read } }));

test('页面：两个场景只写怎么点，不再提 Easydict、截图翻译、快捷键；写明 Apple 翻译在本机完成', () => {
  assert.deepEqual(STEPS.map(s => s.id), ['read', 'reply']);
  assert.deepEqual(STEPS.find(s => s.id === 'reply').how, ['在输入框里选中自己写的中文', '点小图标，小窗出英文', '点「替换」，原地换成英文']);
  assert.deepEqual(STEPS.find(s => s.id === 'read').how, ['在任意应用里选中文字', '旁边浮出数码世界小图标', '点一下，小窗出中文']);
  const html = view({ status: STATUS, inShell: true });
  // 不出现外部应用、砍掉的功能、快捷键，也不回到占位页的未立项、候选文案。
  const BANNED = /Easydict|截图|快捷键|⌥|Option|剪贴板翻译|还没立项|候选参考|不代表选定|PopClip|解释|改写|提问|尚未实施/;
  assert.doesNotMatch(html, BANNED);
  assert.match(html, /Apple 翻译，在本机完成，文字不出这台电脑/);
  assert.match(html, /「替换」只在选中时光标在输入框里才出现/);
  assert.match(html, /鼠标划过图标不翻译，点了才翻译/);
  assert.match(html, /选中的文字先用辅助功能读取，不经剪贴板/);
  assert.match(html, /辅助功能读不到的应用（如微信），点了图标才对原应用发一次「拷贝」取字，取完把剪贴板按原样还原/, '#193 拷贝兜底写明');
  assert.match(html, /这类应用只给复制、不给替换/);
  assert.match(html, /期间你自己复制的新内容不会被覆盖/);
  const page = renderToStaticMarkup(React.createElement(SelectionAssistantPage));
  assert.match(page, /<h1[^>]*>AI 划词助手<\/h1>/);
  assert.match(page, /选中文字点一下就翻译，输入框里的中文一键换成英文。/);
  assert.doesNotMatch(page, BANNED);
  assert.doesNotMatch(view({ status: null, inShell: false }), BANNED);
});

test('状态：桌面应用报来的每一项如实显示；缺权限给授权按钮，缺语言包给下载位置；网页里打开说明要用桌面应用', () => {
  assert.deepEqual(statusRows(STATUS), [['划词翻译', '开着'], ['辅助功能权限', '已授权'], ['中文 → 英文语言包', '已下载'], ['英文 → 中文语言包', '已下载'], ['开机自动打开', '已开']]);
  const lacking = { ...STATUS, enabled: false, accessibility: false, languagePacks: { 'zh-en': 'supported', 'en-zh': 'unsupported' }, loginItem: 'requiresApproval' };
  assert.deepEqual(statusRows(lacking).map(r => r[1]), ['关着', '没授权（划词取不到字）', '没下载', '系统不支持', '等你在系统设置「登录项」里允许']);
  assert.deepEqual(statusRows({}).map(r => r[1]).slice(2), ['读不到', '读不到', '读不到']);
  const html = view({ status: lacking, inShell: true });
  assert.match(html, /授权辅助功能/);
  assert.match(html, /href="x-apple\.systempreferences:com\.apple\.preference\.security\?Privacy_Accessibility"/);
  assert.match(html, /打开划词翻译/);
  // 叫法照系统设置「翻译语言」列表；英语美国、英国任一种都行（12-18 本机实测只下英国英语也能翻）
  assert.equal(PACK_HINT, '系统设置 → 通用 → 语言与地区 → 翻译语言，下载「中文（普通话，简体）」和「英语」（美国或英国都行）');
  assert.ok(html.includes(PACK_HINT));
  assert.match(html, /href="x-apple\.systempreferences:com\.apple\.Localization-Settings\.extension"/, '没下载的给下载入口');
  assert.match(html, /系统不支持 Apple 翻译的这个方向/);
  const oldMac = view({ status: { ...STATUS, languagePacks: { 'zh-en': 'unsupported', 'en-zh': 'unsupported' } }, inShell: true });
  assert.doesNotMatch(oldMac, /Localization-Settings|下载「中文/, '系统不支持时不叫人去下载');
  assert.match(oldMac, /要 macOS 26 或更新/);
  const ok = view({ status: STATUS, inShell: true });
  assert.doesNotMatch(ok, /授权辅助功能|下载「中文/);
  assert.match(ok, /关掉划词翻译/);
  const loading = view({ status: null, inShell: true });
  assert.match(loading, /role="status">正在读取桌面应用的状态…/, '桌面应用里第一次读取时给提示，不留空卡片');
  assert.doesNotMatch(loading, /用桌面应用打开这一页/);
  const browser = view({ status: null, inShell: false });
  assert.match(browser, /用桌面应用打开这一页，才看得到状态/);
  assert.match(view({ status: null, inShell: true, error: '读不到桌面应用的状态' }), /role="alert">读不到桌面应用的状态/);
});

test('页面请求乱序：先点「关掉」、早先的「读取」后回来，只认最后发出的那次', async () => {
  const order = latestOnly();
  const shown = [];
  const run = async (reply, delay) => {
    const mine = order.start();
    await new Promise(r => setTimeout(r, delay));
    if (order.isLatest(mine)) shown.push(reply);
  };
  await Promise.all([run('读取：开着', 30), run('关掉：关着', 5)]);
  assert.deepEqual(shown, ['关掉：关着']);
});

test('页面消息：网页里没有 dwNative 返回 null；桌面应用里把动作原样交给外壳', async () => {
  assert.equal(await askNative(), null);
  const sent = [];
  globalThis.window = { webkit: { messageHandlers: { dwNative: { postMessage: async m => { sent.push(m); return STATUS; } } } } };
  try {
    assert.deepEqual(await askNative('requestAccessibility'), STATUS);
    assert.deepEqual(await askNative(), STATUS);
    assert.deepEqual(sent, [{ action: 'requestAccessibility' }, { action: 'status' }]);
  } finally { delete globalThis.window; }
});

test('结果小窗（2026-12-22 方案 B v2）：译完给复制；只有输入框里选中才给「替换」；出错不给替换和复制；不显示 Apple 翻译字样；右上轻关闭', () => {
  const render = (data, copied) => renderToStaticMarkup(React.createElement(PopupView, { data, copied, onAction() {} }));
  assert.equal(render(null), '');
  const loading = render({ state: 'loading', source: 'Hello', canReplace: true });
  assert.match(loading, /is-loading/);
  assert.match(loading, /正在翻译…/);
  assert.doesNotMatch(loading, />替换</);
  const done = render({ state: 'done', source: '今晚七点开会', result: 'Meeting at 7 pm tonight.', from: '中文', to: '英文', canReplace: true });
  assert.match(done, /Meeting at 7 pm tonight\./);
  assert.match(done, />中文<[\s\S]*>英文</);
  assert.doesNotMatch(done, /Apple 翻译/);
  assert.match(done, />替换</);
  assert.match(done, />复制</);
  assert.match(done, /aria-label="关闭"/);
  assert.match(render({ state: 'done', source: 'a', result: 'b', from: '英文', to: '中文', canReplace: true }, true), />已复制</);
  const readOnly = render({ state: 'done', source: 'Hello', result: '你好', from: '英文', to: '中文', canReplace: false });
  assert.doesNotMatch(readOnly, />替换</);
  assert.match(readOnly, /is-soft-pri/);
  const failed = render({ state: 'error', source: 'Hello', message: '没下载语言包', canReplace: true });
  assert.match(failed, /role="alert">没下载语言包/);
  assert.doesNotMatch(failed, />替换<|>复制</);
  assert.match(failed, /aria-label="关闭"/);
  // 替换没成：照旧显示译文、能复制，不再给替换，写明原因（第 4 轮 P2-10）
  const notice = render({ state: 'done', source: '开会', result: 'meeting', notice: '这个输入框没法确认粘贴结果，没有自动替换；可以点「复制」后自己粘贴。', canReplace: false });
  assert.match(notice, /meeting/);
  assert.match(notice, /role="alert">这个输入框没法确认粘贴结果/);
  assert.match(notice, />复制</);
  assert.doesNotMatch(notice, />替换</);
  assert.doesNotMatch(notice, /Apple 翻译/);
  assert.doesNotMatch(notice, /undefined/);
});

test('入口：#/translate 只渲染结果小窗，不起整套应用；侧栏写明在桌面应用里、用 Apple 翻译', async () => {
  const main = await fs.readFile(join(root, 'src/main.jsx'), 'utf8');
  assert.match(main, /location\.hash==='#\/translate'\?<TranslatePopup\/>/);
  const { PAGES } = await import(pathToFileURL(join(root, 'src/pages.js')));
  const page = PAGES.find(p => p.id === 'selection');
  assert.equal(page.stage, '桌面应用 · Apple 翻译（本机）');
  assert.doesNotMatch(page.lead, /截图|解释|改写|提问/);
});

test('桌面外壳源码：没有第三方依赖，取字先用辅助功能、读不到时点了图标才拷贝，替换先核对再写回，翻译只走系统 Translation 不联网，不搬 Easydict 代码；常驻与权限说明齐全', async () => {
  const pkg = await swift('Package.swift');
  assert.doesNotMatch(pkg, /\.package\(url:/, '不再引入第三方包');
  assert.match(pkg, /testTarget\(name: "DigitalWorldCoreTests"/);
  await assert.rejects(swift('Package.resolved'), /ENOENT/, '没有第三方依赖就没有锁文件');
  const files = ['main.swift', 'Selection.swift', 'ResultPanel.swift', 'Translator.swift', 'Resident.swift', 'AXText.swift'];
  const sources = await Promise.all(files.map(f => swift(`Sources/DigitalWorld/${f}`)));
  const core = await Promise.all(['LanguageDirection.swift', 'Gates.swift', 'ClipboardBorrow.swift', 'Replace.swift'].map(f => swift(`Sources/DigitalWorldCore/${f}`)));
  const all = [...sources, ...core].join('\n');
  assert.doesNotMatch(all, /URLSession|NSURLConnection|https?:\/\/(?!127\.0\.0\.1:5178\/)/, '原生部分不自己联网：只有本机页面地址的默认值');
  assert.doesNotMatch(all, /\bEZ[A-Z]\w+|Easydict|SelectedTextKit|PasteboardManager|menuAction/, '不复制 Easydict（GPL-3.0）代码，也不走菜单拷贝取字');
  assert.doesNotMatch(core.join('\n'), /import AppKit/, '判定逻辑不碰 AppKit，便于单测');
  assert.match(all, /TranslationSession\(installedSource: installedSource, target: installedTarget\)/);
  assert.match(all, /catch where TranslationError\.notInstalled ~= error/, '按正式错误类型判断没下语言包');
  assert.match(all, /LanguageVariants\.pick\(/, '只下了某一种英语（如英国）也用得上');
  assert.match(all, /kAXSelectedTextAttribute/);
  assert.match(all, /prepareForNewContents\(with: \.currentHostOnly\)/, '借用剪贴板的临时内容只在本机');
  assert.doesNotMatch(all, /\.postToPid\(/, '#214 Chromium 系应用不认只发给进程的 ⌘V');
  assert.match(all, /PasteGate\.abortReason\(target: \{ recheck\(target\) \}[\s\S]*?owned: \{ borrow\.stillOwned\(ticket\) \}\) \?\? keyboardReason\(target\.pid\) \{[\s\S]*?\n        \}\n        KeyPost\.pasteToFrontmost\(\)/, '发 ⌘V 前最后核对原应用在前台、选区没变、剪贴板归自己、键盘没被别的窗口占着');
  assert.match(all, /if recheck, case \.unknown = outcome, AXText\.chromiumLike\(pid: pid\)[\s\S]{0,160}return lookAgain\(/, '#214 看早了先再看一次，不急着走拷贝');
  assert.match(all, /near: \{ \[downPoint\] in AXText\.near\(downPoint, \$0\.element\) \}/, '#214 从输入框外沿的留白起拖也认');
  assert.match(all, /class ResultWebView: WKWebView \{\s*override func acceptsFirstMouse\(for event: NSEvent\?\) -> Bool \{ true \}/, '#214 小窗第一下点击就按到按钮');
  assert.match(all, /web = ResultWebView\(/, '#214 结果小窗用上它');
  assert.doesNotMatch(all, /DispatchQueue\.main\.async[^\n]*(trustChanged|relaunch)\(/, '#214 从主队列任务里发起重启会卡死');
  assert.match(all, /if ranUntrusted, installed, !relaunching \{ relaunch\(\) \}/, '#214 运行中才拿到授权：重启后才读得到别的应用');
  assert.match(all, /until \/usr\/bin\/open [^\n]*\/bin\/sleep 0\.5; done/, '#214 刚退出时打开会报 -600：失败要再试，否则退了就没回来');
  assert.match(all, /panel\.orderOut\(nil\)\s*let tx = ReplaceTransaction\(epoch: book\.epoch\)[\s\S]{0,120}writeWhenBack\(/, '#214 先收小窗，等键盘回到原输入框再核对和写');
  assert.match(all, /guard let reason = self\.recheck\(target\) \?\? self\.keyboardReason\(target\.pid\) else \{ return self\.write\(target, result: result, tx: tx\) \}/, '#214 核对通过才写');
  assert.match(all, /if tries > 1, self\.held\.ticket == ticket, self\.keyboardReason\(target\.pid\) != nil \{/, '#214 键盘还没回到原窗口：等一会儿再试，次数有上限');
  assert.match(all, /if AXText\.chromiumLike\(pid: pid\) \{ downChain = AXText\.chain\(at: downPoint, pid: pid\) \}/, '#214 Chromium 系应用抬起后按原坐标重新命中');
  assert.match(all, /!chromiumLike\(pid: target\.pid\) else \{ return \.notWritten \}/, '#214 Chromium 系应用直接写回是假成功，改走剪贴板');
  assert.match(all, /guard NSWorkspace\.shared\.frontmostApplication\?\.processIdentifier == pid else \{ borrow\.cancelCopy\(ticket\); return done\(nil, [^\n]*\) \}\n\s*KeyPost\.copyToFrontmost\(\)/, '#193 发 ⌘C 前最后核对原应用仍在前台');
  assert.match(all, /downPid = AXText\.pidUnderPointer\(downPoint, excluding: selfPid\)/, '#193 原应用按鼠标所在的窗口认');
  assert.match(all, /Gesture\.offersCopy\(outcome, textCursor: textCursor/, '#211 辅助功能没读到时，按在文字光标上才浮出图标');
  assert.match(all, /let textCursor = Gesture\.onText\(atDown: downTextCursor, wasInBackground: background/, '#211 前台应用只认按下那一刻的光标');
  assert.equal(all.match(/(?<!func )offerCopy\(pid: pid, at: point\)/g).length, 2, '#211 走拷贝兜底只有两处');
  assert.doesNotMatch(all, /^(?!.*offersCopy).*(?<!func )offerCopy\(pid: pid/m, '#211 每一处都先过文字光标这一关');
  assert.match(all, /extend: event\.modifierFlags\.contains\(\.shift\)/, '#193 Shift 点击扩展选区也算');
  assert.match(all, /case let \.copy\(pid\):[\s\S]*?frontmostApplication\?\.processIdentifier == pid[\s\S]*?result\.translateByCopy\(pid: pid, near: origin\)/, '点了图标、原应用仍在前台才拷贝');
  assert.match(all, /guard !Gesture\.windowMoved\(down: downWindow, up: AXText\.windowFrame\(pid: pid\)\) else \{ return \}/, '拖窗口不浮出图标');
  assert.match(all, /switch borrow\.beginCopy\(\)/, '拷贝取字经同一套剪贴板借用');
  assert.match(all, /guard AXText\.enableManualAccessibility\(pid: pid\) else \{\n\s*if Gesture\.offersCopy\([^\n]*\{ offerCopy\(pid: pid, at: point\) \}\n\s*return/, '打不开辅助功能树（飞书）、按在文字上就走拷贝兜底');
  assert.match(all, /\[\.notRegistered, \.notFound\]\.contains\(SMAppService\.mainApp\.status\)/, '#193 没登记过报 notFound 也登记开机自启');
  assert.match(all, /ReplaceCheck\.verify\(saved: target/, '替换前核对原输入框和选区');
  assert.match(all, /book\.takeReplaceable\(id: id\)/, '替换按请求编号取，取出即作废');
  assert.match(all, /generation\.isCurrent\(ticket\)/, '异步取字回来先核对批次');
  assert.match(all, /webViewWebContentProcessDidTerminate/, '小窗页面进程被杀后重载');
  assert.match(all, /AXText\.manual\.shouldTry\(pid: pid, chromiumLike: AXText\.chromiumLike\(pid: pid\)\)/, '只对 Chromium / Electron 系应用打开辅助功能树');
  assert.match(all, /kAXStringForRangeParameterizedAttribute/, '替换后只读原位置那一小段核对');
  assert.doesNotMatch(all, /value\([^)]*kAXValueAttribute\)/, '不读整个输入框的值');
  assert.match(all, /case \.notWritten:\s*pasteFallback/, '只有明确没写进去才改走剪贴板');
  assert.match(all, /loader\.shouldRetry\(navigation: n\)/, '旧的重试定时器不重载');
  assert.match(all, /URLQueryItem\(name: "nav", value: String\(n\)\)/, '每次加载把导航编号带给页面');
  assert.match(all, /guard let nav = body\["nav"\] as\? Int else \{ return \}/, '不带导航编号的就绪不算');
  assert.match(all, /loader\.ready\(navigation: nav, currentId:/, '只认当前导航的就绪');
  assert.match(all, /owned: \{ borrow\.stillOwned\(ticket\) \}/, '借好后、发 ⌘V 前再核对所有权');
  assert.match(all, /tx\.mayNotify\(currentEpoch: book\.epoch\)/, '替换的异步提示不覆盖新请求');
  assert.match(all, /case \.attributeUnsupported, \.illegalArgument: return \.rejected/, '只有明确拒收才算没写');
  assert.doesNotMatch(all, /abandon/, '没确认收下就不丢备份');
  assert.match(all, /guard AXText\.confirmable\(target, result: result\) else/, '读不回原位置、或写前写后分不清的输入框不走剪贴板');
  assert.match(all, /PasteWait\.step\(owned: borrow\.stillOwned\(ticket\)/, '等待只在确认、放手、原应用退出或交给用户时结束');
  assert.match(all, /if selection\.result\.hasPendingClipboard \{/, '菜单栏能选还原或保留');
  assert.match(all, /add\(failed \? "重试还原替换前的剪贴板" : "还原替换前的剪贴板", #selector\(restoreClipboard\)\)/);
  assert.match(all, /guard resident\.selection\.result\.settleBeforeQuit\(\) else \{ return \.terminateCancel \}/, '退出前了结借用，还原失败再问');
  assert.match(all, /if QuitRules\.tucks\(sender: quitSender\) \{ tuckAway\(\); return \.terminateCancel \}[\s\S]*settleBeforeQuit\(\) else/, '程序坞发来的退出只收起窗口，不先问剪贴板（#245）');
  assert.match(all, /PasteGate\.abortReason\(target: \{ recheck\(target\) \},\s*distinguishable: \{ AXText\.confirmable\(target, result: result\) \}/, '发 ⌘V 前再核一次分不分得清');
  assert.match(all, /重试还原替换前的剪贴板/, '还原失败后菜单给重试');
  assert.match(all, /AXText\.manual\.reset\(\)/, '关掉划词时清空进程记录');
  assert.match(all, /url\.fragment = "\/translate"/);
  assert.match(all, /replaceTarget: nil, near: NSPoint\(x: 200, y: 700\)/, '--try-translate 没有真实选区，不给替换');
  assert.match(all, /applicationShouldTerminateAfterLastWindowClosed\(_ app: NSApplication\) -> Bool \{ false \}/);
  assert.match(all, /\.contains\(SMAppService\.mainApp\.status\) \{[^\n]*\n\s*setLogin\(true\)/, '没登记过（notRegistered 或 notFound）才自动登记，失败下次再试');
  const buildScript = await swift('build.sh');
  assert.match(buildScript, /swift build -c release --package-path/);
  assert.match(buildScript, /<key>NSAccessibilityUsageDescription<\/key>/);
});

test('构建产物不进仓库：桌面外壳的 .build 目录被忽略、没有被跟踪的文件', () => {
  const ignored = spawnSync('git', ['check-ignore', '-q', 'desktop/app-shell/.build/x'], { cwd: root });
  assert.equal(ignored.status, 0, '.build 要在 .gitignore 里');
  const tracked = spawnSync('git', ['ls-files', '--', 'desktop/app-shell/.build', 'desktop/app-shell/.swiftpm'], { cwd: root, encoding: 'utf8' });
  assert.equal(tracked.status, 0);
  assert.equal(tracked.stdout.trim(), '', '不能有已跟踪的构建产物');
});

test('结果小窗按钮消息带请求编号；没数据时不带编号', async () => {
  const { actionMessage, readyMessage } = await load('src/TranslatePopup.jsx', 'TranslatePopup2.mjs');
  assert.deepEqual(readyMessage('?nav=3'), { action: 'ready', nav: 3 }, '就绪消息带回外壳给的导航编号');
  assert.deepEqual(readyMessage(''), { action: 'ready', nav: null });
  assert.deepEqual(readyMessage('?nav=abc'), { action: 'ready', nav: null });
  assert.deepEqual(actionMessage('replace', { id: 7, state: 'done' }), { action: 'replace', id: 7 });
  assert.deepEqual(actionMessage('close', null), { action: 'close', id: undefined });
});

const MAC = process.platform === 'darwin';
test('桌面应用身份交给系统 plutil 认：注释、嵌套、根数组、值是数组、截断、缺值、夹杂元素、收尾后多余内容、二进制都报 null', { skip: MAC ? false : '不是 macOS：没有 /usr/bin/plutil' }, async t => {
  const { plutilBundleId } = await import('../server/desktop-app.mjs');
  const dir = await fs.mkdtemp(join(tmpdir(), 'plutil-synthetic-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const head = '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0">';
  const ID = '<key>CFBundleIdentifier</key><string>cn.personal-ai-workbench.app</string>';
  const read = async (name, body) => { await fs.writeFile(join(dir, name), body); return plutilBundleId(join(dir, name)); };
  assert.equal(await read('ok', `${head}<dict><key>LSUIElement</key><true/>${ID}</dict></plist>`), 'cn.personal-ai-workbench.app');
  assert.equal(await read('okNewline', `${head}<dict>${ID}</dict></plist>\n`), 'cn.personal-ai-workbench.app', '结尾换行照常');
  const bad = {
    comment: `${head}<dict><!-- ${ID} --></dict></plist>`,
    nested: `${head}<dict><key>O</key><dict>${ID}</dict></dict></plist>`,
    rootArray: `${head}<array><dict>${ID}</dict></array></plist>`,
    arrayValue: `${head}<dict><key>CFBundleIdentifier</key><array><string>cn.personal-ai-workbench.app</string></array></dict></plist>`,
    truncated: `${head}<dict>${ID}`,
    danglingKey: `${head}<dict>${ID}<key>Other</key></dict></plist>`,
    trueInside: `${head}<dict><key>CFBundleIdentifier</key><string>cn.personal-<true/>ai-workbench.app</string></dict></plist>`,
    before: `<array/>${head}<dict>${ID}</dict></plist>`,
    emptyRoot: `${head}<dict/></plist>`,
    trailingDict: `${head}<dict>${ID}</dict></plist><dict>${ID}</dict>`,
    trailingLt: `${head}<dict>${ID}</dict></plist><`,
    twoPlists: `${head}<dict>${ID}</dict></plist>${head}<dict>${ID}</dict></plist>`,
    binary: 'bplist00\u0000\u0001',
  };
  for (const [name, body] of Object.entries(bad)) assert.equal(await read(name, body), null, `${name} 应认不出`);
  assert.equal(await plutilBundleId(join(dir, 'none')), null, '文件不存在');
});

test('设置页「AI 接入」一行：写明在线 AI 由谁来做（#199）；桌面应用装了写明 Apple 翻译（本机），没装、核实不了分别如实标', async () => {
  const state = { connections: {}, revision: 1 };
  const ai = async desktop => createAiAccess({ readState: async () => ({}), modelStatus: async () => ({}), modelHistory: async () => [],
    probes: { claude: async () => false, codex: async () => false, desktop: async () => desktop } }).status();
  const row = selfTestRows({ state, ai: await ai(true) }).find(r => r.id === 'ai');
  assert.equal(row.label, 'AI 接入');
  assert.equal(row.mark, 'ok');
  assert.equal(row.result, '在线 AI 由 Claude Code 来做 · AI 文件整理器 → Claude Code（Claude Code 未安装）；AI 划词助手 → 数码世界桌面应用（桌面应用已安装 · Apple 翻译（本机），文字不出本机）');
  const absent = selfTestRows({ state, ai: await ai(false) }).find(r => r.id === 'ai');
  assert.equal(absent.mark, 'idle');
  assert.match(absent.result, /（桌面应用未安装）/);
  const unsure = selfTestRows({ state, ai: await ai(null) }).find(r => r.id === 'ai');
  assert.equal(unsure.mark, 'unknown');
  assert.match(unsure.result, /（安装状态未知）/);
  const thrown = await createAiAccess({ readState: async () => ({}), modelStatus: async () => ({}), modelHistory: async () => [],
    probes: { claude: async () => false, codex: async () => false, desktop: async () => { throw new Error('读不了'); } } }).status();
  assert.equal(thrown.features.find(f => f.id === 'selection').installed, null, '探测出错算不知道');
  assert.equal(selfTestRows({ state, ai: null }).find(r => r.id === 'ai').mark, 'loading');
  assert.equal(selfTestRows({ state, ai: { error: '断了' } }).find(r => r.id === 'ai').mark, 'unknown');
  assert.equal(selfTestRows({ state }).some(r => r.id === 'ai'), false);
});

const PLIST = id => `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${id}</string></dict></plist>`;
// 非 macOS 上没有 plutil：用只认本测试 PLIST() 原样格式的读取替身（其余一律认不出，和 plutil 对畸形文件的结果一致）；macOS 上用真的 plutil。
const strictRead = async path => {
  const text = await fs.readFile(path, 'utf8').catch(() => null);
  const m = text?.match(/^<\?xml version="1\.0" encoding="UTF-8"\?><plist version="1\.0"><dict><key>CFBundleIdentifier<\/key><string>([^<]+)<\/string><\/dict><\/plist>$/);
  return m ? m[1] : null;
};
const { plutilReader } = await import('../server/desktop-app.mjs');
const { execFile: execFileCb } = await import('node:child_process');
// 记下调用了哪些命令：macOS 上转给真的 plutil，其他系统按 strictRead 的规则答
const calls = [];
const recordingRun = async (file, args) => {
  calls.push(file);
  if (MAC) return new Promise((ok, no) => execFileCb(file, args, (e, out) => e ? no(e) : ok(out)));
  const id = await strictRead(args.at(-1));
  if (!id) throw new Error('Could not extract value');
  return `${id}\n`;
};
const READ_ID = plutilReader(recordingRun);
async function fakeApp(dir, plist) {
  await fs.mkdir(join(dir, '数码世界.app/Contents'), { recursive: true });
  if (plist !== undefined) await fs.writeFile(join(dir, '数码世界.app/Contents/Info.plist'), plist);
}

test('桌面应用探测：按 Bundle ID 认身份；空包、残留目录认不出算不知道；同名别的应用不算；系统目录残留时继续找个人目录', async t => {
  const root = await fs.mkdtemp(join(tmpdir(), 'desktop-app-synthetic-'));
  t.after(async () => { await fs.chmod(join(root, 'locked'), 0o755).catch(() => {}); await fs.rm(root, { recursive: true, force: true }); });
  const probe = name => ({ home: join(root, name, 'home'), systemApps: join(root, name, 'Applications'), readId: READ_ID });
  assert.deepEqual(desktopAppPaths('/h', '/A'), ['/A/数码世界.app', '/h/Applications/数码世界.app']);
  // 两处都没有：没装
  const none = probe('none'); await fs.mkdir(none.home, { recursive: true });
  assert.equal(await desktopAppProbe(none)(), false);
  // 个人目录里是本外壳：装了
  const mine = probe('mine'); await fakeApp(join(mine.home, 'Applications'), PLIST('cn.personal-ai-workbench.app'));
  assert.equal(await desktopAppProbe(mine)(), true);
  // 只装在系统「应用程序」目录里：同样算装了
  const system = probe('system'); await fakeApp(system.systemApps, PLIST('cn.personal-ai-workbench.app')); await fs.mkdir(system.home, { recursive: true });
  assert.equal(await desktopAppProbe(system)(), true);
  // 系统目录残留空包（无 Info.plist）、个人目录是本外壳：继续找到，算装了
  const residue = probe('residue'); await fakeApp(residue.systemApps); await fakeApp(join(residue.home, 'Applications'), PLIST('cn.personal-ai-workbench.app'));
  assert.equal(await desktopAppProbe(residue)(), true);
  // 只有空包：认不出身份，不知道
  const empty = probe('empty'); await fakeApp(empty.systemApps); await fs.mkdir(empty.home, { recursive: true });
  calls.length = 0;
  assert.equal(await desktopAppProbe(empty)(), null);
  assert.deepEqual(calls, [], '空包没有 Info.plist：不调用任何命令');
  // Info.plist 里没有 Bundle ID（比如空 plist）：不知道
  const blank = probe('blank'); await fakeApp(blank.systemApps, '<plist/>'); await fs.mkdir(blank.home, { recursive: true });
  assert.equal(await desktopAppProbe(blank)(), null);
  // 同名别的应用（例如 Safari 网页应用）：不冒充装了
  const foreign = probe('foreign'); await fakeApp(foreign.systemApps, PLIST('com.apple.Safari.WebApp.ABC')); await fs.mkdir(foreign.home, { recursive: true });
  assert.equal(await desktopAppProbe(foreign)(), false);
  // 没配置：不读宿主机
  assert.equal(await desktopAppProbe(undefined)(), null);
  assert.equal(await desktopAppProbe({})(), null);
  // 目录读不了：不知道
  const locked = join(root, 'locked'), lockedHome = join(root, 'home2');
  await fakeApp(locked, PLIST('cn.personal-ai-workbench.app')); await fs.mkdir(lockedHome, { recursive: true });
  await fs.chmod(locked, 0o000);
  try { assert.equal(await desktopAppProbe({ home: lockedHome, systemApps: locked, readId: READ_ID })(), null); }
  finally { await fs.chmod(locked, 0o755); }
});

test('桌面应用身份：Bundle ID 去掉首尾空白、按 Apple 规定不分大小写比较；空白或含非法字符的认不出', async t => {
  const { inspectApp } = await import('../server/desktop-app.mjs');
  const dir = await fs.mkdtemp(join(tmpdir(), 'bundle-id-case-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const app = join(dir, '数码世界.app');
  await fs.mkdir(join(app, 'Contents'), { recursive: true });
  const as = id => inspectApp(app, async () => id);
  assert.equal(await as('cn.personal-ai-workbench.app'), 'ours');
  assert.equal(await as('CN.Personal-AI-Workbench.APP'), 'ours', '大小写不同也是同一个');
  assert.equal(await as('  cn.personal-ai-workbench.app\n'), 'ours', '首尾空白去掉');
  assert.equal(await as('   '), 'unsure', '全是空白：认不出');
  assert.equal(await as('cn.personal ai/workbench'), 'unsure', '含非法字符：认不出');
  assert.equal(await as('com.apple.Safari'), 'foreign');
  assert.equal(await as(null), 'unsure');
});

test('HTTP 接线：正式入口配 desktopApp 时，AI 接入里划词一项按探测如实报已安装', async t => {
  const directory = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'selection-http-wired-')));
  const home = join(directory, 'home');
  await fakeApp(join(home, 'Applications'), PLIST('cn.personal-ai-workbench.app'));
  const repository = await openRepository(join(directory, 'data'));
  await repository.write(seed(), { initialize: true });
  await repository.close();
  const app = await startServer({ directory: join(directory, 'data'), port: 0, staticRoot: join(root, 'dist'),
    discovery: { defaultRoots: () => [], desktopApp: { home, systemApps: join(directory, 'none'), readId: READ_ID },
      aiAccessProbes: { claude: async () => false, codex: async () => false } } });
  t.after(async () => { await app.close(); await fs.rm(directory, { recursive: true, force: true }); });
  const session = await (await fetch(app.url + '/api/session', { headers: { 'x-workbench-client': '1' } })).json();
  calls.length = 0;
  const ai = await (await fetch(app.url + '/api/ai-access', { headers: { 'x-workbench-token': session.token } })).json();
  const selection = ai.features.find(f => f.id === 'selection');
  assert.equal(selection.installed, true);
  assert.equal(selection.state, '桌面应用已安装 · Apple 翻译（本机），文字不出本机');
  assert.deepEqual([...new Set(calls)], ['/usr/bin/plutil'], '探测只调用 plutil，不跑别的命令');
});

test('HTTP：旧的 Easydict 状态接口已删；AI 接入里的划词一项不读本机、不调用 AI', async t => {
  const directory = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'selection-http-synthetic-')));
  const repository = await openRepository(directory);
  await repository.write(seed(), { initialize: true });
  await repository.close();
  const app = await startServer({ directory, port: 0, staticRoot: join(root, 'dist'),
    discovery: { defaultRoots: () => [], aiAccessProbes: { claude: async () => false, codex: async () => false } } });
  t.after(async () => { await app.close(); await fs.rm(directory, { recursive: true, force: true }); });
  const session = await (await fetch(app.url + '/api/session', { headers: { 'x-workbench-client': '1' } })).json();
  const headers = { 'x-workbench-token': session.token };
  assert.equal((await fetch(app.url + '/api/selection-assistant', { headers })).status, 404);
  const write = await fetch(app.url + '/api/selection-assistant', { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: '{}' });
  assert.notEqual(write.status, 200);
  const ai = await (await fetch(app.url + '/api/ai-access', { headers })).json();
  assert.equal(ai.callsAi, true, '#199 起文件整理器调用在线 AI');
  const selection = ai.features.find(f => f.id === 'selection');
  assert.equal(selection.executor, 'Apple 翻译（macOS 自带，本机）');
  assert.equal(selection.installed, null, '测试服务没配桌面应用探测：不读宿主机，报不知道');
  assert.equal(selection.state, '安装状态未知');
});

test('AI 接入三处一致：清单、docs/AI接入.md、设置抽屉都写明执行方、本机完成、剪贴板借用与不保存；抽屉读失败给原因和重试', async () => {
  const ai = await createAiAccess({ readState: async () => ({}), modelStatus: async () => ({}), modelHistory: async () => [],
    probes: { claude: async () => false, codex: async () => false, desktop: async () => true } }).status();
  const feature = ai.features.find(f => f.id === 'selection');
  const detail = await fs.readFile(join(root, 'docs/AI接入.md'), 'utf8');
  const row = detail.split('\n').find(line => line.startsWith('| AI 划词助手'));
  const panel = renderToStaticMarkup(React.createElement(AiAccessPanel, { ai, onRetry() {}, onOpen() {} }));
  // 切换位置（菜单栏图标、#selection 页）、系统要求、替换怎么写回，三处都要写到
  for (const fact of ['Apple 翻译（macOS 自带，本机）', '不调用在线 AI', '辅助功能', '不读整个输入框', '不经剪贴板', '只在本机', '不保存文字和译文',
    '菜单栏图标、#selection 页', 'macOS 26', '直接写回', '剪贴板没被别人改过才还原', '点了图标才对原应用发一次「拷贝」取字']) {
    assert.ok(Object.values(feature).join(' ').includes(fact), `清单缺 ${fact}`);
    assert.ok(row.includes(fact), `docs/AI接入.md 缺 ${fact}`);
    assert.ok(panel.includes(fact), `抽屉缺 ${fact}`);
  }
  for (const text of [row, Object.values(feature).join(' '), panel]) assert.doesNotMatch(text, /Easydict|截图|外部应用|它自己的设置|SelectedTextKit|菜单「拷贝」，剪贴板随即还原/);
  assert.match(panel, /在线 AI 由谁来做/);
  assert.match(panel, /另有 5 项功能已下线/);
  for (const label of ['谁来做', '在哪切换', '怎么接', '读什么', '写到哪', '留痕']) assert.match(panel, new RegExp(`<dt>${label}</dt>`));
  const failed = renderToStaticMarkup(React.createElement(AiAccessPanel, { ai: { error: '连接断了' }, onRetry() {} }));
  assert.match(failed, /AI 接入登记读取失败：连接断了/);
  assert.match(failed, /重新读取/);
  assert.match(renderToStaticMarkup(React.createElement(AiAccessPanel, { ai: null })), /正在读取 AI 接入登记/);
});
