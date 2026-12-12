import test from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { openRepository } from '../server/repository.mjs';
import { createReverseRunner } from '../server/reverse-runner.mjs';
import { createReaProcess, registeredVersion } from '../server/reverse-process.mjs';
import { visitJson } from '../server/reverse-json.mjs';
import { seed } from '../src/store.js';
import { createSpecimen } from '../src/reverse-recipe.js';
import {terminated,waitTerminated,processIdentity,killIdentified} from './process-terminated.mjs';

const execute = createReaProcess({ command: process.execPath, prefix: [fileURLToPath(new URL('./fake-rea.mjs',import.meta.url))], killGraceMs:30 });
async function setup(name='target', options={}) {
  const directory = await realpath(await mkdtemp(join(tmpdir(),'reverse-runner-'))), path=join(directory,name+'.asar');
  await writeFile(path,'synthetic');
  const repository=await openRepository(directory), input=seed();
  const record=createSpecimen({type:'FN',target:{kind:'electron',path,feature:'copy',authorized:true,clues:['clipboard']}});
  input.reverseRecords=[record]; await repository.write(input,{initialize:true});
  let runner=await createReverseRunner({repository,execute,...options});
  return {directory,path,record,repository,get runner(){return runner;},
    async reopen(){await runner.close();runner=await createReverseRunner({repository,execute,...options});},
    async close(){await runner.close();await repository.close();await rm(directory,{recursive:true,force:true});}};
}

test('服务重启将遗留running中断，不执行REA',async()=>{
  const app=await setup();try{
    await app.repository.updateReverse(records=>records.map(r=>({...r,reaRuns:[{id:'crash',status:'running',startedAt:new Date().toISOString(),version:'6.4.0',target:r.material.target,log:[],sequence:0,truncated:false}]})));
    await app.reopen();assert.equal((await app.runner.query({recordId:app.record.id})).run.status,'interrupted');
  }finally{await app.close();}
});
test('注册版本必须两端固定且一致',()=>{
  assert.equal(registeredVersion({identity:{cli_package_version:'6.4.0'}}).version,null);
});
test('流式JSON跨块/超大字符串/数组计数，格式损坏拒绝',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'rea-json-'));try{
    const file=join(dir,'input.json');await writeFile(file,JSON.stringify({long:'a'.repeat(200000),list:[{a:[1,2]},3],tail:'中\\n'}));
    const seen=[];await visitJson(file,(path,value,type)=>seen.push([path.join('.'),value,type]));assert.ok(seen.some(x=>x[0]==='list'&&x[1]===2));assert.ok(seen.some(x=>x[0]==='long'&&x[1]===null));
    for(const raw of ['{"x":[1,]}','{"x":"\\uZZZZ"}','{"x":1} trailing','{"x":','{"x":NaN}']){await writeFile(file,raw);await assert.rejects(visitJson(file,()=>{}),undefined,raw);}
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('磁盘写入失败停止子进程并清晰分类',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'rea-disk-'));try{await assert.rejects(execute('6.4.0',['analyze-javascript-application','slow.asar'],join(dir,'absent','out.json')),e=>e.kind==='disk');}finally{await rm(dir,{recursive:true,force:true});}
});

// 应用内停止取证的入口随启动一起删除（#165）；进程树清理仍由 REA 更新、版本检查和预检的中止共用，这里直接驱动 REA 进程并中止。
// 单条超时防止停止逻辑回退时 app.close() 无限等待：超时时 node 中止 t.signal。兜底不依赖被测的停止逻辑：按记下的身份直接强杀假REA leader 与孙进程
// （否则它们占着资源，测试文件仍不退出），并删临时目录。用例正常结束时 t.signal 也会中止，所以 app.close() 返回后才摘掉监听；卡在 app.close() 里超时仍会清理。
test('中止后leader已退出仍清理忽略TERM的孙进程',{timeout:60000}, async(t)=>{
 const app=await setup('tree');let pid;const owned=[];const onTimeout=()=>{owned.forEach(killIdentified);rm(app.directory,{recursive:true,force:true,maxRetries:5}).catch(()=>{});};t.signal.addEventListener('abort',onTimeout,{once:true});try{
  // 等 pid 按截止时间而非固定次数；孙进程装好忽略TERM的处理器后才写pid（见 fake-rea.mjs）。
  const controller=new AbortController(),running=execute('6.4.0',['analyze-javascript-application',app.path,'--integrity-policy','record-and-continue'],join(app.directory,'tree-output.json'),{signal:controller.signal});
  const settled=running.then(()=>assert.fail('中止后不应成功'),error=>error);
  // leader 一写出 pid 就登记身份，不等孙进程：孙进程起不来或没写 pid 时，超时兜底也能杀掉 leader 所在进程组（含没登记的孙进程）。
  // 读到 pid 与登记成功分开记：ps 某次没取到身份时下一轮照样重试；读到孙进程 pid 后，再给没登记上的最多 2 秒补登记。
  const seen=new Set(),own=async(file,group)=>{const p=Number(await readFile(file,'utf8').catch(()=>''))||undefined;if(p&&!seen.has(file)){const id=processIdentity(p,group);if(id){owned.push(id);seen.add(file);}}return p;};
  const leaderFile=app.path+'.leader.pid',childFile=app.path+'.pid';
  for(const deadline=Date.now()+30000;!pid&&Date.now()<deadline;){await own(leaderFile,true);pid=await own(childFile);if(!pid)await delay(20);}
  for(const deadline=Date.now()+2000;pid&&seen.size<2&&Date.now()<deadline;){await own(leaderFile,true);await own(childFile);if(seen.size<2)await delay(20);}
  assert.ok(pid,'30秒内未读到孙进程pid');assert.equal(terminated(pid),false);
  controller.abort(Object.assign(new Error('合成中止'),{kind:'stopped'}));await settled;
  assert.equal(await waitTerminated(pid),true,'停止后孙进程仍在运行');
 }finally{await app.close();t.signal.removeEventListener('abort',onTimeout);if(pid)try{process.kill(pid,'SIGKILL');}catch{}}
});
test('大于70KiB且exit1的doctor通过取证status；1MiB以上也遵守统一边界',async()=>{
 for(const bytes of [72*1024,2*1024*1024]){
  const large=createReaProcess({command:process.execPath,prefix:[fileURLToPath(new URL('./fake-rea.mjs',import.meta.url)),'--doctor-bytes='+bytes]});
  const app=await setup('doctor-large',{execute:large});try{
   assert.equal((await app.runner.status()).version,'6.4.0');
  }finally{await app.close();}
 }
});

test('doctor超8MiB明确拒绝，坏JSON和无identity的exit1不能被放行',async()=>{
 for(const [flag,expected] of [['--doctor-bytes='+8*1024*1024,/超过读取上限/],['--doctor-invalid',/REA 退出 1/],['--doctor-missing-identity',/REA 退出 1/]]){
  const invalid=createReaProcess({command:process.execPath,prefix:[fileURLToPath(new URL('./fake-rea.mjs',import.meta.url)),flag]});
  const app=await setup('doctor-invalid',{execute:invalid});try{await assert.rejects(app.runner.status(),expected);}finally{await app.close();}
 }
});

