// Vault 写入记录的只读视图：写入动作已下线（2026-11-20，#163 删实现），这里只剩 status、history、pending-notes，
// 读能力设置和本机 scoped-text 日志里的旧记录；不读 Vault。
import nativeFs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createScopedTextJournal} from './scoped-text-journal.mjs';
import {createConfigJournal} from './config-journal.mjs';
const sha=v=>createHash('sha256').update(v).digest('hex');
const fail=(code,message,status=409)=>{throw Object.assign(new Error(message),{code,status});};
const identifier=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v);
const parseRef=ref=>{try{const a=JSON.parse(ref);if(!Array.isArray(a)||a.length!==7||a[0]!=='vault'||!['note','profile'].includes(a[1])||!identifier(a[2])||!identifier(a[3])||typeof a[4]!=='string'||typeof a[5]!=='string'||!/^[a-f0-9]{64}$/.test(a[6]))throw 0;return a;}catch{fail('INVALID_TARGET','受控Vault目标无效');}};
export function createVaultWrite(repository,{settings,adapters={}}){
 const filesystem=adapters.filesystem||nativeFs;
 let journalBinding=null;
 async function localJournal(){
  const root=repository.directory,before=await filesystem.lstat(root),canonical=await filesystem.realpath(root),identity=[before.dev,before.ino,before.birthtimeMs].join(':');
  if(!before.isDirectory()||before.isSymbolicLink()||journalBinding&&(journalBinding.identity!==identity||journalBinding.path!==canonical))fail('JOURNAL_UNSAFE','工作台操作日志目录身份已变化',503);
  const after=await filesystem.lstat(root);if(after.isSymbolicLink()||[after.dev,after.ino,after.birthtimeMs].join(':')!==identity)fail('JOURNAL_UNSAFE','日志目录核验期间变化',503);
  if(!journalBinding)journalBinding={identity,path:canonical,journal:createScopedTextJournal(canonical,{createConfigJournal,filesystem})};
  return journalBinding.journal;
 }
 const journal=Object.fromEntries(['appliedReceipt','rolledBackReceipt','history'].map(k=>[k,async(...args)=>(await localJournal())[k](...args)]));
 async function stored(){const state=await repository.read();if(!state)fail('WORKSPACE_MISSING','请先初始化工作台');return state;}
 return {
  async status(){const configuration=await settings.get('vault'),state=await stored();return {enabled:configuration.enabled,generation:configuration.generation,options:configuration.options,
   sources:(state.connections?.knowledgeSources||[]).filter(s=>s.kind==='obsidian').map(s=>({id:s.id,name:s.name})),contract:'仅用户动作核验指定目标；不自动读Vault。'};},
  async pendingNotes(){const state=await stored(),rows=await journal.history(),matching=new Set();for(const row of rows){if(row.capability!=='vault')continue;const [,kind,sourceId,id,,generation]=parseRef(row.targetRef);if(kind!=='note')continue;const source=state.connections?.knowledgeSources?.find(s=>s.id===sourceId),note=state.notes?.find(n=>n.id===id);if(!source||source.generation!==generation||!note||row.afterSha256!==sha(note.text)||await journal.rolledBackReceipt(row.operationId))continue;const applied=await journal.appliedReceipt(row.operationId);if(applied?.sha256===row.afterSha256)matching.add(id);}return{loaded:true,noteIds:[...matching],basis:'仅本机当前正文匹配的写入回执；未重新读取Vault，不代表目标未被外部修改'};},
  async history(){const rows=(await journal.history()).filter(r=>r.capability==='vault');return {items:rows.map(row=>{const [,kind,sourceId,id,path]=parseRef(row.targetRef);return {operationId:row.operationId,kind,sourceId,recordId:id,path,beforeSha256:row.beforeSha256,afterSha256:row.afterSha256,at:row.at};})};},
 };
}
