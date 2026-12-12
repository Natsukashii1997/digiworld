// 正式 tests 候选：全部 mkdtemp 合成目录、纯内存或元数据桩；零真实能力/网络/私人数据。
// 可直接复制为 tests/review-guard-regressions.test.mjs；不改变旧断言，不增加超时。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createCapabilitySettings} from '../server/capability-settings.mjs';
import {createCapabilitiesHttp} from '../server/capabilities-http.mjs';
import {pendingItems} from '../src/pending.js';
import {seed} from '../src/store.js';
async function temp(t){const base=await fs.realpath(await fs.mkdtemp(join(tmpdir(),'guiji-guard-regression-')));t.after(()=>fs.rm(base,{recursive:true,force:true}));return base;}
test('授权设置onBeforeApply await期间预览过期：不落授权prepared且仍全部关闭',async t=>{
 const directory=await temp(t);let now=0;const repository={directory,withSnapshot:async(_o,fn)=>fn({})},settings=createCapabilitySettings(repository,{clock:()=>now,onBeforeApply:async()=>{now+=300001;}}),p=await settings.preview({capability:'agent',enabled:true,options:{}});
 await assert.rejects(()=>settings.apply({token:p.token,operationId:p.operationId,confirmed:true}));assert.equal((await settings.get('agent')).enabled,false);assert.equal((await settings.history()).items.length,0);
});
test('统一HTTP白名单拒绝继承constructor与未开放能力，不接触宿主',async()=>{
 const service=createCapabilitiesHttp({directory:'/synthetic-unused'});for(const method of ['POST','GET'])for(const path of ['/api/capabilities/constructor/keys','/api/capabilities/unrecognized/status'])await assert.rejects(()=>service.dispatch(path,method,{synthetic:'value'}),e=>e.status===404);
});

function pendingState(){return{...seed(),assets:[],notes:[{id:'already-written',text:'合成旧记',at:'2026-10-01T00:00:00.000Z'},{id:'new-pending',text:'合成新记',at:'2026-10-04T00:00:00.000Z'}],knowledgeTasks:[],revisionCandidates:[],profileProposals:[]};}
const pending=(receipts,nightV2Reports={loaded:true,items:[]})=>pendingItems(pendingState(),{items:[],loaded:true},{items:[],loaded:true},{},undefined,receipts,{nightV2Reports});
for(const scenario of ['尚未读取','读取失败'])test(`批准取消随手记回执${scenario}的待处理来源，原记录仍保留`,()=>{
 const items=pending({loaded:false,noteIds:[],...(scenario==='读取失败'?{error:'合成读取失败'}:{})});assert(!items.some(i=>i.id==='notes-local'||i.id==='notes-receipts-unknown'));assert.equal(pendingState().notes.length,2);
});
test('批准取消已成功读取回执的随手记待处理来源，成功回执不制造任务',()=>{
 assert(!pending({loaded:true,noteIds:['already-written']}).some(i=>i.id==='notes-local'));
});
test('v2 晨报编号匹配分诊规则：在共享 pendingItems 里可见并归需要决定',()=>{
 const item=pending({loaded:true,noteIds:['already-written','new-pending']},{loaded:true,items:[{runId:'synthetic-morning',nightDate:'2026-10-04',readyAt:'2026-10-04T08:00:00.000Z',decisionPending:true}]}).find(i=>i.kind==='夜巡');assert(item);assert.equal(item.id,'night-v2-morning-synthetic-morning');assert.equal(item.triage,'需要决定');assert.equal(item.to,'night');assert.equal(item.foundAt,'2026-10-04T08:00:00.000Z');
});
