import {randomUUID} from 'node:crypto';import {failure} from './repository.mjs';import {readLocalSkill} from './skill-files.mjs';
const keys=(input,allowed)=>{if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!allowed.includes(k))||allowed.some(k=>!Object.hasOwn(input,k)))throw failure('Skill 更新请求格式无效');};
const sourceValue=source=>source.kind==='local'?source.fingerprint:source.versionId;
const recordValue=record=>record.sourceKind==='local'?record.sourceFingerprint:record.sourceVersionId;
// Skill 来源更新：只核对来源有没有新内容。确认采用从 2026-11-20 起回 410，实现随 #167 删除；
// 主库里已有的 skillSourceAdoptions 照旧参与核对（最后一次采用作为基线）、照旧能校验和随备份导入。
// 核对返回的令牌原来给确认采用用，现在只是原样保留的返回字段；5 分钟内最多发 20 个的上限照旧。
export function createSkillSourceUpdates(repository,{clock=Date.now,localReader=path=>readLocalSkill([path],path)}={}){
 const issued=new Map(),TTL=300000;
 const prune=()=>{for(const [token,expires]of issued)if(expires<=clock())issued.delete(token);};
 function findAsset(state,assetId){const asset=state?.assets?.find(a=>a.id===assetId&&a.type==='Skill');if(!asset||asset.archived)throw failure('Skill 不存在或已归档，请刷新核对',404);return asset;}
 async function readSource(asset,state){
  const origin=asset.origin;
  if(origin?.kind==='local'){
   const source=await localReader(origin.location);
   if(source.location!==origin.location||typeof source.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(source.fingerprint))throw failure('来源位置或指纹无法核验',409);
   return{kind:'local',location:source.location,fingerprint:source.fingerprint,title:source.name||asset.versions.at(-1).title};
  }
  if(origin?.kind==='derived'){
   const source=state.assets.find(a=>a.id===origin.assetId&&a.type==='Skill'),version=source?.versions.at(-1);
   if(!version||source.archived)throw failure('来源资产已缺失或归档，不能核验当前版本',409);
   return{kind:'derived',assetId:source.id,versionId:version.id,number:source.versions.length,title:version.title};
  }
  throw failure('没有结构化来源，更新情况待接入数据',409);
 }
 return{
  async check(input){
   keys(input,['assetId']);const state=await repository.read(),asset=findAsset(state,input.assetId);
   let source;try{source=await readSource(asset,state);}catch(e){return{assetId:asset.id,status:'unavailable',reason:e.status?e.message:'无法安全读取来源，更新情况待接入数据'};}
   const last=(state.skillSourceAdoptions||[]).filter(r=>r.assetId===asset.id).at(-1),baseline=last?recordValue(last):asset.origin.kind==='local'?asset.origin.fingerprint:asset.origin.versionId;
   const changed=sourceValue(source)!==baseline;prune();if(issued.size>=20)throw failure('更新预览过多，请稍后重新核验',409);
   const token=randomUUID(),expires=clock()+TTL;issued.set(token,expires);
   return{assetId:asset.id,status:changed?'updated':'current',source,baseline,lastAdoption:last||null,token,revision:state.revision,expiresAt:new Date(expires).toISOString()};
  },
 };
}
