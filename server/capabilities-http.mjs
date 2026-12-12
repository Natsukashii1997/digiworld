// 能力统一路由：方法白名单，工厂零宿主调用。夜巡 v1 的定时器随实现删除（#161）；模型能力只剩查看（#165）。
import {createCapabilitySettings} from './capability-settings.mjs';
import {createModelCapability} from './model-capability.mjs';
import {createNightCapability} from './night-capability.mjs';
import {createDaemonCapability} from './daemon-capability.mjs';
import {createVaultWrite} from './vault-write.mjs';
import {failure} from './repository.mjs';
export function createCapabilitiesHttp(repository,{adapters={},clock}={}){
 const settings=createCapabilitySettings(repository,{clock,filesystem:adapters.capabilityFilesystem});
 const model=createModelCapability(repository,{settings,adapters,clock});const night=createNightCapability(repository,{settings,adapters,clock});
 const daemon=createDaemonCapability(repository,{settings,adapters,clock});
 const vault=createVaultWrite(repository,{settings,adapters:{filesystem:adapters.capabilityFilesystem}});
 const identifier=(v,key='operationId')=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==1||typeof v[key]!=='string')throw failure('仅接受明确操作编号',400);return v[key];};
 const empty=v=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length)throw failure('该操作不接受额外字段',400);};
 const get={settings:{status:()=>settings.read(),history:()=>settings.history()},model:{status:()=>model.status(),history:async()=>({items:await model.history()})},night:{status:()=>night.status(),history:async()=>({items:await night.history()}),targets:()=>night.targets(),'morning-reports':()=>night.morningReports(),'draft-history':()=>night.draftHistory()},daemon:{status:()=>daemon.status(),history:()=>daemon.history()},vault:{status:()=>vault.status(),history:()=>vault.history(),'pending-notes':()=>vault.pendingNotes()}};
 const post={settings:{preview:v=>settings.preview(v),apply:v=>settings.apply(v),check:v=>settings.check(identifier(v)),'rollback-preview':v=>settings.rollbackPreview(identifier(v)),rollback:v=>settings.rollback(v)},night:{stop:v=>{empty(v);return night.stop();}},daemon:{inspect:v=>{empty(v);return daemon.inspect();},preview:v=>daemon.preview(v),apply:v=>daemon.apply(v),check:v=>daemon.check(identifier(v)),'rollback-preview':v=>daemon.rollbackPreview(identifier(v)),rollback:v=>daemon.rollback(v)}};

return{settings,async dispatch(path,method,input){const match=path.match(/^\/api\/capabilities\/([a-z]+)\/([a-z-]+)$/);if(!match)return null;const table=method==='GET'?get:method==='POST'?post:null,handler=table?.[match[1]]?.[match[2]];if(!table||!Object.hasOwn(table,match[1])||!Object.hasOwn(table[match[1]],match[2])||typeof handler!=='function')throw failure('能力接口未开放',404);try{return{value:await handler(input)};}catch(e){if(e.code==='PREVIEW_EXPIRED'&&['settings','model','daemon'].includes(match[1]))throw Object.assign(failure('预览已失效，请重新预览',410),{operationNotStarted:true});if(e.status)throw e;if(['CONFIRM_REQUIRED','INVALID_ACTION','INVALID_CONNECTION','INVALID_INPUT','INVALID_OPERATION','INVALID_PURPOSE','INVALID_LIMIT','INVALID_TASK','INVALID_WINDOW','INVALID_BUDGET','UNSUPPORTED_PROVIDER'].includes(e.code))throw Object.assign(failure('输入或确认无效，请核对本次预览',400),{operationNotStarted:true});if(['PREVIEW_EXPIRED','PREVIEW_LIMIT','PLAN_CHANGED','TARGET_CHANGED','SOURCE_CHANGED','SOURCE_UNKNOWN','CONNECTION_MISSING','BUDGET_EXCEEDED','BUDGET_UNKNOWN','COST_UNKNOWN','PRICE_CHANGED','UNKNOWN_RESULT','WRONG_OPERATION','OUTPUT_UNKNOWN','APPROVAL_MISSING','OUTSIDE_WINDOW','TASKS_MISSING','PROCESS_STOP_UNKNOWN','REPORT_UNKNOWN','ROLLBACK_UNAVAILABLE','UNSUPPORTED_AGENT','KEYCHAIN_UNAVAILABLE'].includes(e.code))throw failure('能力操作被拒绝，请核对授权、来源或原操作记录；未自动重试',409);throw e;}}};
}
