// #181：常浩 2026-12-17 选定再纳入的五个新工具，侧栏先开位置、标「待定」，点进去是占位页。
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {PAGES, PENDING_TOOLS, TOOLSET_NAV, MATURITY, page, resolveRoute, visiblePages, isHidden} from '../src/pages.js';

const out=join(import.meta.dirname,'../test-results/pending-tools');await mkdir(out,{recursive:true});
await build({absWorkingDir:join(import.meta.dirname,'..'),entryPoints:['src/PendingTool.jsx'],outfile:join(out,'PendingTool.mjs'),bundle:true,platform:'node',format:'esm',packages:'external',loader:{'.css':'empty'},logLevel:'silent'});
const {PendingToolPage,PENDING_DETAIL}=await import(pathToFileURL(join(out,'PendingTool.mjs')));

test('五个新工具按常浩给的编号排，在侧栏单独一组，标待定',()=>{
  assert.deepEqual(PENDING_TOOLS.map(id=>page(id).label),['设计灵感采集器','超级剪贴板','AI 文件整理器','万物悬浮窗','AI 划词助手']);
  const group=TOOLSET_NAV.find(g=>g.heading==='新工具·待定');
  assert.deepEqual(group.items,PENDING_TOOLS);
  assert.equal(MATURITY.pending,'待定');
  for(const id of PENDING_TOOLS){
    assert.equal(page(id).maturity,'pending',id);
    assert.equal(isHidden(id),false,id);
    assert.equal(resolveRoute(id).route,id,id);
  }
  // 工具集下编号接在设置之后，设置仍是 05。
  assert.deepEqual(PENDING_TOOLS.map(id=>page(id).code),['06','07','08','09','10']);
  assert.equal(page('settings').code,'05');
  // 驾驶舱布局下不出现，恢复路径不受影响。
  for(const id of PENDING_TOOLS)assert.equal(visiblePages('cockpit').some(p=>p.id===id),false,id);
});

test('占位页如实写待定：没立项、没开发，参考项目注明未选定',()=>{
  // AI 划词助手 2026-12-18 已立项（#183），单独核对，见下一条。
  for(const id of PENDING_TOOLS.filter(id=>id!=='selection')){
    assert.ok(PENDING_DETAIL[id],id);
    const html=renderToStaticMarkup(React.createElement(PendingToolPage,{id}));
    assert.match(html,new RegExp(`<h1[^>]*>${PAGES.find(p=>p.id===id).title}</h1>`),id);
    assert.match(html,/待定/,id);
    assert.match(html,/还没立项，也还没开发/,id);
    assert.match(html,/不代表选定/,id);
    assert.doesNotMatch(html,/<button|<input|<form/,id);
  }
});

test('AI 划词助手已立项：写明 PRD 已定稿、尚未实施和选定的引擎，不再说没立项',()=>{
  assert.equal(page('selection').maturity,'pending');
  assert.equal(page('selection').stage,'已立项 · 尚未实施');
  assert.doesNotMatch(page('selection').lead,/解释|改写|提问/);
  const html=renderToStaticMarkup(React.createElement(PendingToolPage,{id:'selection'}));
  assert.match(html,/待定/);
  assert.match(html,/已立项，PRD 已定稿，尚未实施/);
  assert.match(html,/选定的引擎/);
  assert.match(html,/Easydict/);
  assert.match(html,/2026-12-18-AI划词助手-PRD\.md/);
  assert.doesNotMatch(html,/还没立项|不代表选定|候选参考|PopClip|解释、改写/);
  assert.doesNotMatch(html,/<button|<input|<form/);
});
