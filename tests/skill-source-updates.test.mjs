// Skill 来源更新：确认采用已下线（2026-11-20 起回 410，#167 删实现）。留下的核对、主库里已有采用记录的校验与备份合并照旧。
// 采用记录不再由服务写出，这里按原写法的字段手写一条，经备份导入（唯一还能追加它的入口）放进主库。
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {openRepository} from '../server/repository.mjs';import {createSkillSourceUpdates} from '../server/skill-source-updates.mjs';import {validateState,validateHistory} from '../server/schema.mjs';import {mergeBackup} from '../server/merge.mjs';import {seed,makeAsset,current,revise} from '../src/store.js';
const files=[{path:'SKILL.md',data:'---\nname: synthetic-source\n---\n测试',text:true,mode:0o644}],AT='2026-10-04T08:00:00.000Z';
function assets(){const parent=makeAsset({type:'Skill',title:'合成来源',files}),old=current(parent),source=revise(parent,{content:'新版',files});const child={...makeAsset({type:'Skill',title:'合成个人版',files}),origin:{kind:'derived',assetId:parent.id,versionId:old.id}};const local={...makeAsset({type:'Skill',title:'本机来源合成',files}),origin:{kind:'local',location:'/synthetic/skill',fingerprint:'a'.repeat(64),capturedAt:AT}};return{source,child,local};}
async function fixture(fn){const dir=await mkdtemp(join(tmpdir(),'wb-adoption-synthetic-')),repo=await openRepository(dir);try{const {source,child,local}=assets();await repo.write(seed(),{initialize:true});await repo.updateAssets(()=>[source,child,local],{expectedRevision:(await repo.read()).revision});await fn({repo,source,child,local});}finally{await repo.close();await rm(dir,{recursive:true,force:true});}}
const adoption=(child,source,id='adopted-1')=>({id,assetId:child.id,assetVersionId:current(child).id,sourceKind:'derived',sourceAssetId:source.id,sourceVersionId:current(source).id,at:AT});
async function adopt(repo,record){const state=await repo.read(),backup={...state,skillSourceAdoptions:[...(state.skillSourceAdoptions||[]),record]};const preview=await repo.previewImport(backup);return repo.importBackup(backup,preview.token);}
test('来源更新：派生来源出新版提示更新；已有采用记录作为基线，核对不写主库',()=>fixture(async({repo,source,child})=>{
 const service=createSkillSourceUpdates(repo,{localReader:()=>assert.fail('派生来源不得读取本机文件')});const before=await repo.read(),preview=await service.check({assetId:child.id});assert.equal(preview.status,'updated');assert.equal(preview.source.versionId,current(source).id);assert.equal(preview.lastAdoption,null);assert.deepEqual(await repo.read(),before);
 const record=adoption(child,source),state=await adopt(repo,record);assert.deepEqual(state.skillSourceAdoptions,[record]);
 const after=await service.check({assetId:child.id});assert.deepEqual([after.status,after.baseline,after.lastAdoption],['current',current(source).id,record]);assert.deepEqual(await repo.read(),state);
}));
test('来源更新：本机来源显式安全注入，只读一次；请求多字段拒绝',()=>fixture(async({repo,local})=>{
 let calls=0;const service=createSkillSourceUpdates(repo,{localReader:async location=>{calls++;assert.equal(location,'/synthetic/skill');return{location,fingerprint:'b'.repeat(64),name:'合成源'};}});
 assert.equal(calls,0);const preview=await service.check({assetId:local.id});assert.equal(calls,1);assert.deepEqual([preview.status,preview.baseline,preview.source.title],['updated','a'.repeat(64),'合成源']);
 await assert.rejects(service.check({assetId:local.id,path:'/arbitrary'}),/请求格式/);
 const moved=createSkillSourceUpdates(repo,{localReader:async()=>({location:'/elsewhere',fingerprint:'b'.repeat(64)})});assert.deepEqual(await moved.check({assetId:local.id}),{assetId:local.id,status:'unavailable',reason:'来源位置或指纹无法核验'});
}));
test('来源更新：来源归档、个人版归档如实报告；5 分钟内最多发 20 个令牌',()=>fixture(async({repo,source,child})=>{
 let clock=Date.parse(AT);const service=createSkillSourceUpdates(repo,{clock:()=>clock});
 for(let i=0;i<20;i++)assert.equal((await service.check({assetId:child.id})).status,'updated');
 await assert.rejects(service.check({assetId:child.id}),{status:409,message:/更新预览过多/});clock+=300001;assert.equal((await service.check({assetId:child.id})).status,'updated');
 const before=await repo.read();await repo.updateAssets(a=>a.map(item=>item.id===source.id?{...item,archived:true}:item),{expectedRevision:before.revision});const missing=await service.check({assetId:child.id});assert.equal(missing.status,'unavailable');assert.equal(missing.token,undefined);
 const after=await repo.read();await repo.updateAssets(a=>a.map(item=>item.id===child.id?{...item,archived:true}:item),{expectedRevision:after.revision});await assert.rejects(service.check({assetId:child.id}),{status:404});
}));
test('采用记录：schema旧库兼容、非法字段拒绝、普通写入不能伪造/改写/删历史',()=>fixture(async({repo,source,child})=>{
 assert.doesNotThrow(()=>validateState(seed()));const record=adoption(child,source),state=await adopt(repo,record);
 const forged={...state,skillSourceAdoptions:[...state.skillSourceAdoptions,{...record,id:'forged'}]};assert.throws(()=>validateHistory(state,forged),/专用操作/);await assert.rejects(repo.write(forged),/专用操作/);
 for(const next of [{...state,skillSourceAdoptions:[]},{...state,skillSourceAdoptions:[{...record,at:'2026-10-05T08:00:00.000Z'}]}])assert.throws(()=>validateHistory(state,next,{allowSkillSourceAdoptions:true}),/历史不可/);
 assert.throws(()=>validateState({...state,skillSourceAdoptions:[{...record,installed:true}]}),/字段/);assert.throws(()=>validateState({...state,skillSourceAdoptions:[{...record,sourceAssetId:'wrong'}]}),/来源版本/);
}));
test('采用记录：备份只追加并保留顺序，同ID冲突不导入',()=>fixture(async({repo,source,child})=>{
 const record=adoption(child,source),state=await adopt(repo,record);
 const copy={...state,skillSourceAdoptions:[{...record,id:'backup-copy'}]};const merged=mergeBackup(state,copy);assert.equal(merged.summary.skillSourceAdoptionsAdded,1);assert.deepEqual(merged.state.skillSourceAdoptions,[record,copy.skillSourceAdoptions[0]]);assert.doesNotThrow(()=>validateHistory(state,merged.state,{allowSkillSourceAdoptions:true}));
 const conflict={...state,skillSourceAdoptions:[{...record,at:'2026-10-05T08:00:00.000Z'}]};assert.throws(()=>mergeBackup(state,conflict),/存在冲突/);assert.deepEqual((await repo.read()).skillSourceAdoptions,state.skillSourceAdoptions);
}));
