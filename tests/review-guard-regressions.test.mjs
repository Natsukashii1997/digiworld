// 正式 tests 候选：全部 mkdtemp 合成目录、纯内存或元数据桩；零真实能力/网络/私人数据。
// 可直接复制为 tests/review-guard-regressions.test.mjs；不改变旧断言，不增加超时。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createCapabilitySettings} from '../server/capability-settings.mjs';
import {createCapabilitiesHttp} from '../server/capabilities-http.mjs';
async function temp(t){const base=await fs.realpath(await fs.mkdtemp(join(tmpdir(),'guiji-guard-regression-')));t.after(()=>fs.rm(base,{recursive:true,force:true}));return base;}
test('授权设置onBeforeApply await期间预览过期：不落授权prepared且仍全部关闭',async t=>{
 const directory=await temp(t);let now=0;const repository={directory,withSnapshot:async(_o,fn)=>fn({})},settings=createCapabilitySettings(repository,{clock:()=>now,onBeforeApply:async()=>{now+=300001;}}),p=await settings.preview({capability:'agent',enabled:true,options:{}});
 await assert.rejects(()=>settings.apply({token:p.token,operationId:p.operationId,confirmed:true}));assert.equal((await settings.get('agent')).enabled,false);assert.equal((await settings.history()).items.length,0);
});
test('统一HTTP白名单拒绝继承constructor与未开放能力，不接触宿主',async()=>{
 const service=createCapabilitiesHttp({directory:'/synthetic-unused'});for(const method of ['POST','GET'])for(const path of ['/api/capabilities/constructor/keys','/api/capabilities/unrecognized/status'])await assert.rejects(()=>service.dispatch(path,method,{synthetic:'value'}),e=>e.status===404);
});
