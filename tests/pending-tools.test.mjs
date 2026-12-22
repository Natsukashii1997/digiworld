// #181：常浩 2026-12-17 选定再纳入的五个新工具，侧栏先开位置、标「待定」，点进去是占位页。
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {PAGES, NEW_TOOLS, PENDING_TOOLS, TOOLSET_NAV, MATURITY, page, resolveRoute, visiblePages, isHidden} from '../src/pages.js';

const out=join(import.meta.dirname,'../test-results/pending-tools');await mkdir(out,{recursive:true});
await build({absWorkingDir:join(import.meta.dirname,'..'),entryPoints:['src/PendingTool.jsx'],outfile:join(out,'PendingTool.mjs'),bundle:true,platform:'node',format:'esm',packages:'external',loader:{'.css':'empty'},logLevel:'silent'});
const {PendingToolPage,PENDING_DETAIL}=await import(pathToFileURL(join(out,'PendingTool.mjs')));

test('五个新工具按常浩给的编号排，在侧栏单独一组；没立项的标待定',()=>{
  assert.deepEqual(NEW_TOOLS.map(id=>page(id).label),['设计灵感采集器','超级剪贴板','AI 文件整理器','万物悬浮窗','AI 划词助手']);
  // 12-18（#185）：AI 划词助手立项接入，不再待定；组名去掉「·待定」。
  // 12-21（#195）：超级剪贴板接入；12-22（#199）：剩下三个一起接入，没有待定的了。
  assert.deepEqual(PENDING_TOOLS,[]);
  for(const id of NEW_TOOLS){assert.equal(page(id).maturity,'ready',id);assert.notEqual(page(id).stage,'待定',id);}
  const group=TOOLSET_NAV.find(g=>g.heading==='新工具');
  assert.deepEqual(group.items,NEW_TOOLS);
  assert.equal(MATURITY.pending,'待定');
  for(const id of PENDING_TOOLS)assert.equal(page(id).maturity,'pending',id);
  // 五个新工具（含已接入的划词助手）在工具集布局下都可见、可跳转。
  for(const id of NEW_TOOLS){
    assert.equal(isHidden(id),false,id);
    assert.equal(resolveRoute(id).route,id,id);
  }
  // 工具集下编号接在设置之后，设置仍是 05。
  assert.deepEqual(NEW_TOOLS.map(id=>page(id).code),['06','07','08','09','10']);
  assert.equal(page('settings').code,'05');
  // 驾驶舱布局下不出现，恢复路径不受影响。
  for(const id of NEW_TOOLS)assert.equal(visiblePages('cockpit').some(p=>p.id===id),false,id);
});

test('占位页留给以后的新工具，如实写待定：没立项、没开发，参考项目注明未选定',()=>{
  assert.deepEqual(Object.keys(PENDING_DETAIL),PENDING_TOOLS,'占位详情和待定清单一一对应');
  const detail={split:'分工',refs:'某项目',note:'边界'};
  for(const id of NEW_TOOLS){
    const html=renderToStaticMarkup(React.createElement(PendingToolPage,{id,detail}));
    assert.match(html,new RegExp(`<h1[^>]*>${PAGES.find(p=>p.id===id).title}</h1>`),id);
    assert.match(html,/待定/,id);
    assert.match(html,/还没立项，也还没开发/,id);
    assert.match(html,/不代表选定/,id);
    assert.doesNotMatch(html,/<button|<input|<form/,id);
  }
});

test('AI 划词助手 12-18 做进桌面应用后不再走占位页（页面见 selection-assistant.test.mjs）',()=>{
  assert.equal(PENDING_DETAIL.selection,undefined);
  assert.equal(PENDING_TOOLS.includes('selection'),false);
  assert.equal(page('selection').stage,'桌面应用 · Apple 翻译（本机）');
  // 定稿只做翻译：导语不写解释、改写、提问。
  assert.doesNotMatch(page('selection').lead,/解释|改写|提问/);
});
