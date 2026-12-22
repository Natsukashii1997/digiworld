// 2026-12-22 划词翻译真机反馈的回归：原生外壳接线（判定逻辑的单测在 SelectionFixTests.swift）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = join(import.meta.dirname, '..');
const swift = name => fs.readFile(join(root, 'desktop/app-shell/Sources/DigitalWorld', name), 'utf8');
const loadPopup = async () => {
  const outfile = join(root, 'test-results/selection-fix/TranslatePopup.mjs');
  await build({ absWorkingDir: root, entryPoints: ['src/TranslatePopup.jsx'], outfile, bundle: true, platform: 'node', format: 'esm',
    packages: 'external', loader: { '.css': 'empty' }, logLevel: 'silent' });
  return import(pathToFileURL(outfile));
};

test('拷贝取字：到点之前读不到文字继续等，到点才判定不是文字；日志只记剪贴板类型', async () => {
  const panel = await swift('ResultPanel.swift');
  assert.match(panel, /borrow\.claimCopy\(ticket, giveUp: expired\)/);
  assert.match(panel, /NSLog\("数码世界划词：拷贝后没有文字，剪贴板类型 %@", types\.joined/);
  assert.match(await swift('AXText.swift'), /func plainText\(\) -> String\? \{\s*if let text = board\.string\(forType: \.string\)/, '某个类型读不出不连累纯文字');
  assert.match(panel, /if let ticket = copying \{\s*copying = nil\s*_ = borrow\.claimCopy\(ticket\)\s*if borrow\.end\(ticket\)/, '等文字时退出，先把剪贴板放回去');
});

test('翻译方向：短词接系统英语拼写词典', async () => {
  assert.match(await swift('Translator.swift'), /Set\(words\.filter\(isEnglishWord\)\)[\s\S]*LanguageDirection\.decide\(text, isEnglish: known\.contains\)/);
});

test('翻译服务刚被拉起时语言包会短暂报「没装」：再试几次才提示没下载', async () => {
  const code = await swift('Translator.swift');
  assert.match(code, /for attempt in 0\.\.<coldStartTries \{\s*if attempt > 0 \{ try\? await Task\.sleep/);
  assert.match(code, /catch where TranslationError\.notInstalled ~= error \{\s*continue/);
  assert.match(code, /\}\s*return \.failed\(packHint\(source, target\)\)/);
});

test('多行译文按原文的换行还原，显示、复制和替换用同一份', async () => {
  assert.match(await swift('Translator.swift'), /return \.done\(text: LineBreaks\.restore\(source: text, result: response\.targetText\)/);
});

test('无边框小窗能接收键盘（Esc 关闭），弹出时不抢焦点', async () => {
  const panel = await swift('ResultPanel.swift');
  assert.match(panel, /class ResultWindow: NSPanel \{\s*override var canBecomeKey: Bool \{ true \}/);
  assert.match(panel, /panel = ResultWindow\(/);
  assert.doesNotMatch(panel, /panel\.makeKey/, '弹出小窗不拿键盘焦点');
});

test('Esc 关闭带上当前请求的编号：外壳只认当前请求', async () => {
  const { escapeToClose } = await loadPopup();
  const sent = [], latest = { current: null };
  const onKey = escapeToClose(latest, message => sent.push(message));
  latest.current = { id: 7 };
  onKey({ key: 'Escape' });
  latest.current = { id: 8 };
  onKey({ key: 'Enter' });
  onKey({ key: 'Escape' });
  assert.deepEqual(sent, [{ action: 'close', id: 7 }, { action: 'close', id: 8 }]);
});

test('多行译文照样分行', async () => {
  const css = await fs.readFile(join(root, 'src/selection-assistant.css'), 'utf8');
  assert.match(css.match(/\.tp-out \{[^}]*\}/)[0], /white-space: pre-line/);
});
