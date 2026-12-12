// 夜巡 v1 已下线（#111），登记、批准、运行与回滚的实现已删（#161）。这里只读本机夜巡记录：
// 授权状态与草稿、操作历史、目标、待处理晨报、草稿历史。正式入口从没有一次夜巡能启动，
// 所以停止时没有运行中的任务。构造时不读写宿主。
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createConfigJournal} from './config-journal.mjs';
import {createLocalCapabilityState} from './local-capability-state.mjs';
import {createCapabilityOperationJournal} from './capability-operation-journal.mjs';
const sha=v=>createHash('sha256').update(v).digest('hex');
const fail=m=>{throw Object.assign(new Error(m),{code:'NIGHT_SCOPE_UNVERIFIED'});};
const relativeFile=p=>typeof p==='string'&&p.length<=400&&!p.startsWith('/')&&!/[\\\x00-\x1f\x7f]/.test(p)&&p.split('/').every(s=>s&&s!=='.'&&s!=='..'&&!s.startsWith('.')&&!/^(?:node_modules|credentials?|secrets?|sessions?)$/i.test(s))&&!/(?:^|\/)(?:credentials?|secrets?)\.[^/]*$/i.test(p);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
function validateState(v){if(!exact(v,['draft','bindings','morningReports'])||!Array.isArray(v.bindings)||v.bindings.length>20||!Array.isArray(v.morningReports)||v.morningReports.length>366||v.draft!==null&&(!exact(v.draft,['time','end','tasks'])||!Array.isArray(v.draft.tasks)))fail('夜巡本机状态无效');for(const b of v.bindings)if(!exact(b,['id','projectId','projectPath','programPath','programIdentity','projectIdentity','version','files'])||!Array.isArray(b.files)||b.files.length<1||b.files.length>200||b.files.some(f=>!exact(f,['id','path'])||!relativeFile(f.path)))fail('夜巡绑定记录无效');}
const DEFAULT_DRAFT={time:'23:00',end:'07:00',tasks:[]};
export function createNightCapability(repository,{settings,adapters={},clock=Date.now}={}){
 const filesystem=adapters.capabilityFilesystem||fs;
 const local=createLocalCapabilityState(repository.directory,{folder:'night-local-state',initial:{draft:null,bindings:[],morningReports:[]},validateValue:validateState,clock,filesystem});
 const journal=adapters.nightJournal||createCapabilityOperationJournal(repository.directory,{createConfigJournal,filesystem,now:()=>new Date(clock()).toISOString()});
 return{
  async status(){
   const gate=await settings.get('night'),draft=(await local.read()).value.draft||DEFAULT_DRAFT;
   // 不读Agent目录、private会话、钥匙串、CLI版本。显示缓存草稿与本机回执。
   return{enabled:gate.enabled,generation:gate.generation,options:gate.options,draft,draftSha256:sha(JSON.stringify({draft,options:gate.options})),
    running:[],requiredAgent:'Claude Code >=2.1.286 + macOS Seatbelt',budgetMeaning:'USD执行停止阈值；账单未核验'};
  },
  async stop(){return{stopRequested:true,running:[]};},
    async history() {
      const rows=(await journal.list()).filter(row=>row.record.capability==="night");
      return rows.map(row=>{const parent=row.record.action==="task"?rows.find(r=>r.record.id===row.record.metadata.sourceRef):row;
        return{operationId:row.record.id,action:row.record.action,targetRef:row.record.targetRef,at:row.record.at,startedAt:row.startedAt||null,
          nightDate:parent?.record.action==="night-run"?parent.record.targetRef.slice(6):null,taskId:row.record.metadata.taskId||null,
          agentTargetId:row.record.metadata.targetId||null,projectId:row.record.metadata.projectId||null,sourceOperationId:row.record.metadata.sourceRef||null,
          ...row.receipt,stopped:row.processStopped||row.receipt?.stopped===true,status:row.phase==="rolled_back"?"rolled_back":row.receipt?.status||(row.executionStarted?"unknown":"not_started"),durationMs:row.receipt?.durationMs??null,process:row.process};});
    },
  async targets(){const value=(await local.read()).value;return{items:value.bindings.map(b=>({id:b.id,projectId:b.projectId,projectPath:b.projectPath,programPath:b.programPath,version:b.version,files:b.files,adoption:'待真实执行验收'}))};},
  async morningReports(){return{items:(await local.read()).value.morningReports};},
  async draftHistory(){const rows=await local.history();let previous=null;const items=[];for(const row of rows){if(JSON.stringify(row.after.draft)!==JSON.stringify(previous)){items.push({operationId:row.id,at:row.at,draft:row.after.draft,previousDraft:previous});previous=row.after.draft;}}return{items};},
 };
}
