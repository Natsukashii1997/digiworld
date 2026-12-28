// 桌面外壳划词判定逻辑（desktop/app-shell/Sources/DigitalWorldCore，issue 190）的 Swift 单测，只能在 macOS 上跑。
// CI 是 Ubuntu：这里明确跳过并写明原因，不冒充跑过；本机 npm test 会跑。
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const mac = process.platform === 'darwin' && spawnSync('/usr/bin/xcrun', ['--find', 'swift'], { encoding: 'utf8' }).status === 0;

test('DigitalWorldCore 单测：翻译方向、语言包变体、取字批次、请求编号、替换核对、写回结果、取字顺序、辅助功能树、剪贴板借用、小窗重载、剪贴板历史（#195）、悬浮窗（#199）', { skip: mac ? false : '不是 macOS 或没有 Swift 工具链：原生单测只能在 Mac 上跑', timeout: 600000 }, () => {
  const run = spawnSync('/usr/bin/xcrun', ['swift', 'test', '--package-path', join(root, 'desktop/app-shell'),
    '--scratch-path', join(root, 'work/app-shell/spm-test')], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = `${run.stdout}\n${run.stderr}`;
  assert.equal(run.status, 0, out.slice(-4000));
  assert.match(out, /Test run with \d+ tests? (in \d+ suites? )?passed/);
  for (const suite of ['LanguageDirectionTests', 'LanguageVariantTests', 'GestureTests', 'ReplaceCheckTests', 'RequestBookTests', 'PanelLoaderTests', 'AppCopyTests', 'ClipboardBorrowTests', 'WriteCheckTests', 'CaptureTests', 'ManualAccessibilityTests', 'PasteCheckTests', 'ReplaceTransactionTests', 'ReplaceTextTests', 'PasteAmbiguityTests', 'PasteWaitTests', 'PasteGateTests', 'PendingClipboardTests', 'CopyGrabTests', 'AnyAppGestureTests', 'ClipSkipTests', 'ClipCaptureTests', 'ClipWatchTests', 'ClipStoreTests', 'OverlayTests', 'WheelTests', 'FrontTests', 'QuitTests', 'ClipImageTests', 'ReconnectTests']) {
    assert.match(out, new RegExp(`Suite ${suite} passed`), `${suite} 没跑或没过`);
  }
});
