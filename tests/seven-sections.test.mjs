import test from 'node:test';
import assert from 'node:assert/strict';
import {PAGES, resolveRoute, LAYERS} from '../src/pages.js';
// 常浩 2026-11-07（#74）：体系·只读（世界总览、项目空间、Agent、规则）+ 我的素材·可写（资产仓库、个人收藏、随手记、逆向工程），设置沉底。
// 常浩 2026-12-17（小工具合集）：末尾加提示词、磁盘清理两页；驾驶舱九页保留（隐藏不删）。
// 同日（#181）：再加五个待定新工具的占位页，按常浩给的编号排在最后。
const ids=['home','projects','agents','rules','assets','learning','notes','references','settings','prompts','diskslim','inspiration','clipboard','organizer','overlay','selection'];
test('九个页面按用户顺序提供导航与搜索',()=>{
 assert.deepEqual(PAGES.map(p=>p.id),ids);
 assert.deepEqual(PAGES.map(p=>p.label),['世界总览','项目空间','Agent','规则','资产仓库','个人收藏','随手记','逆向工程','设置','提示词','磁盘清理','设计灵感采集器','超级剪贴板','AI 文件整理器','万物悬浮窗','AI 划词助手']);
 for(const id of ids)assert.equal(resolveRoute(id).route,id);
 for(const layer of LAYERS)for(const id of layer.pages)assert(ids.includes(id));
});
test('撤下页面及夜巡深链返回首页，焚决旧链接落到资产仓库 Prompt 页（#93）',()=>{
 for(const id of ['inbox','health','collab','night','knowledge','calendar','aihot','history','night/morning/demo','night/report/demo/slot','night/morning/%','unknown'])assert.deepEqual(resolveRoute(id),{route:'home',anchor:null},id);
 assert.deepEqual(resolveRoute('scrolls','cockpit'),{route:'assets',anchor:null,filter:'Prompt'});
 assert.deepEqual(resolveRoute('scrolls','toolset'),{route:'prompts',anchor:null});
});
