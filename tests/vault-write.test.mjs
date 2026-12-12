// 仅在 canonical mkdtemp 下操作；零真实Vault/配置/凭据/外网。Vault 写入已下线（#163），只剩只读视图。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {createVaultWrite} from '../server/vault-write.mjs';
import {knowledgeRootIdentity} from '../server/knowledge-files.mjs';
async function fixture(t,extra={}){
 const raw=await fs.mkdtemp(join(tmpdir(),'guiji-vault-write-')),root=await fs.realpath(raw),vault=join(root,'synthetic-vault'),data=join(root,'synthetic-data');
 await fs.mkdir(vault);await fs.mkdir(data);await fs.mkdir(join(vault,'随手记'));await fs.mkdir(join(vault,'个人上下文'));
 const stat=await fs.lstat(vault),source={id:'source-synthetic',name:'合成知识源',kind:'obsidian',root:vault,identity:knowledgeRootIdentity(vault,stat),generation:'source-gen-1'};
 const note={id:'note-1',text:'## 合成随手记\n\n保留原文字节 English🙂\n',at:'2026-10-04T00:00:00.000Z',format:'md1'};
 const state={revision:1,notes:[note],connections:{knowledgeSources:[source]},profileProposals:[],knowledgeZones:{rules:[{pattern:'个人上下文/**',zone:'profile'}]}};
 let configuration={enabled:false,generation:'initial',options:{sourceId:source.id,notesFolder:'随手记',profileFolders:['个人上下文']}};
 const settings={get:async name=>{assert.equal(name,'vault');return structuredClone(configuration);}};
 const repo={directory:data,read:async()=>structuredClone(state)};
 const service=createVaultWrite(repo,{settings,adapters:extra});
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 return {service,enable:()=>configuration={...configuration,enabled:true,generation:randomUUID()}};
}
test('Vault默认关；status/history/pending-notes零目标读取',async t=>{
 const f=await fixture(t,{filesystem:new Proxy(fs,{get(target,key){if(['lstat','realpath','open','readFile'].includes(key))return async(...args)=>{if(String(args[0]).includes('synthetic-vault'))throw new Error('禁止自动目标读取');return target[key](...args);};return target[key];}})});
 assert.equal((await f.service.status()).enabled,false);assert.deepEqual((await f.service.history()).items,[]);
 f.enable();assert.equal((await f.service.status()).enabled,true);assert.deepEqual((await f.service.history()).items,[]);
 assert.deepEqual((await f.service.pendingNotes()).noteIds,[]);
});
