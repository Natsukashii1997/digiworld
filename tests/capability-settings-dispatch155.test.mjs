// 仅随机端口+本次 owned temp root；launchctl/CLI 全部桩。模型钥匙串的用例随实现删除（#165），这里只留能力授权设置的 HTTP 用例。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {startServer} from '../server/http.mjs';
import {seed} from '../src/store.js';
const confirm=p=>({token:p.token,operationId:p.operationId,confirmed:true});
async function setup(t){
 const counts={host:0},deny=async()=>{counts.host++;throw new Error('不允许真实宿主调用');};
 const directory=await fs.mkdtemp(join(await fs.realpath(tmpdir()),'guiji-keychain155-'));await fs.chmod(directory,0o700);
 const app=await startServer({directory,port:0,discovery:{daemonEnvironment:()=>({}),daemonCurrentPid:90071,daemonRuntimeCodeRevision:'0'.repeat(64),nightRunProcess:deny,nightProxyFactory:deny,nightInspectStoppedProcess:deny,daemonLaunchctl:deny,daemonPortOccupied:deny}});t.after(async()=>{await app.close();await fs.rm(directory,{recursive:true,force:true});});await app.repository.write(seed(),{initialize:true});
 const session=await(await fetch(app.url+'/api/session',{headers:{'x-workbench-client':'1'}})).json();
 async function call(s,input){const r=await fetch(app.url+'/api'+s,{method:input===undefined?'GET':'POST',headers:{'x-workbench-token':session.token,'content-type':'application/json'},...input===undefined?{}:{body:JSON.stringify(input)}});return{status:r.status,body:await r.json()};}
 return{...app,call,counts,async authorize(){const p=await call('/capabilities/settings/preview',{capability:'model',enabled:true,options:{budgetMicrosUsd:100000}});assert.equal(p.status,200);assert.equal((await call('/capabilities/settings/apply',confirm(p.body))).body.status,'verified');return p.body;}};
}
test('HTTP授权已确认预览重复410，原ID查询verified且授权历史恰一条',async t=>{const a=await setup(t),p=await a.authorize();const second=await a.call('/capabilities/settings/apply',confirm(p));assert.equal(second.status,410);assert.equal(second.body.error,'预览已失效，请重新预览');assert.equal((await a.call('/capabilities/settings/check',{operationId:p.operationId})).body.status,'verified');assert.equal((await a.call('/capabilities/settings/history')).body.items.length,1);assert.equal(a.counts.host,0);});
