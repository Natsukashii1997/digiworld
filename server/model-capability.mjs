// 模型能力已下线（2026-11-20 写接口回 410），凭据、连接测试、单书生成、读取与回滚的实现已删（#165）。
// 这里只读：授权状态与主库里的模型选择、本机模型操作历史。构造和查看都不碰钥匙串、网络和书籍正文。
import {createConfigJournal} from './config-journal.mjs';
import {createCapabilityOperationJournal} from './capability-operation-journal.mjs';
// 登记过的官方端点；旧主库里存的提供方只认这两个。
const MODEL_ORIGINS=Object.freeze({anthropic:'https://api.anthropic.com',openai:'https://api.openai.com'});
export function createModelCapability(repository,{settings,adapters={},clock=Date.now}={}){
 const filesystem=adapters.capabilityFilesystem;
 const journal=createCapabilityOperationJournal(repository.directory,{createConfigJournal,now:()=>new Date(clock()).toISOString(),...filesystem?{filesystem}:{}});
 return{
  async status(){
   const gate=await settings.get('model'),intent=(await repository.read())?.model||{};
   // 凭据是否仍在钥匙串里不再核验：写入和测试都已下线。
   return{enabled:gate.enabled,generation:gate.generation,provider:intent.provider||'',model:intent.model||'',
    hasCredential:null,credentialStatus:'凭据状态待用户点击核验',endpoint:Object.hasOwn(MODEL_ORIGINS,intent.provider||'')?MODEL_ORIGINS[intent.provider]:'',supportedProviders:Object.keys(MODEL_ORIGINS)};
  },
  async history(){
   return(await journal.list()).filter(row=>row.record.capability==='model').map(row=>({
    operationId:row.record.id,action:row.record.action,at:row.record.at,provider:row.record.metadata.provider,model:row.record.metadata.model,
    status:row.phase==='rolled_back'?'rolled_back':row.receipt?.status||(row.executionStarted?'unknown':'not_started'),outputArtifactRef:row.receipt?.outputArtifactRef||'',
    usage:row.receipt?.usage||null,costMicrosUsd:row.receipt?.costMicrosUsd??null,costSource:row.receipt?.costSource||null,
    priceSource:row.record.metadata.priceSource||null,priceAsOf:row.record.metadata.priceAsOf||null,billedCost:null}));
  },
 };
}
