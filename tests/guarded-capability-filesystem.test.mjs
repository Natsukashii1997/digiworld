// 从 capability-services.test.mjs 原样搬来（#165）：那份测试随模型能力实现删除，这一条测的是夜巡、常驻、Vault 仍在用的
// 受保护文件系统和配置日志，与模型无关。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {guardCapabilityFilesystem} from '../server/guarded-capability-filesystem.mjs';
import {createConfigJournal} from '../server/config-journal.mjs';
const base=dirname(fileURLToPath(import.meta.url));
async function fixture(fn){const directory=await fs.mkdtemp(join(base,'fixture-services-'));await fs.chmod(directory,0o700);try{await fn(directory);}finally{await fs.rm(directory,{recursive:true,force:true});}}
test('持久留痕在文件handle await中撤权：guard挡住writeFile/rename，不造回滚完成',()=>fixture(async directory=>{
 const enabled={value:true};let writes=0,renames=0;const source=new Proxy(fs,{get(target,key){if(key==='open')return async(...args)=>{const h=await target.open(...args);if(args[1]==='wx')return new Proxy(h,{get(handle,method){if(method==='stat')return async()=>{const s=await handle.stat();enabled.value=false;return s;};if(method==='writeFile')return async(...items)=>{writes++;return handle.writeFile(...items);};return typeof handle[method]==='function'?handle[method].bind(handle):handle[method];}});return h;};if(key==='rename')return async(...args)=>{renames++;return target.rename(...args);};return typeof target[key]==='function'?target[key].bind(target):target[key];}}),guard=async()=>{if(!enabled.value)throw new Error('synthetic closed');},journal=createConfigJournal(directory,{filesystem:guardCapabilityFilesystem(source,guard),folder:'fixture-guarded-ledger',label:'合成',validate:r=>r});await assert.rejects(journal.prepare({id:randomUUID()}));assert.equal(writes,0);assert.equal(renames,0);assert.equal((await journal.list()).length,0);
}));
