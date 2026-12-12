// 逆向取证：查看运行记录、停止、目标检查、网站预检、切换任务包版本、REA 版本检查。
// 应用内启动 REA / AI 逆推的接口已下线（2026-11-20 回 410），启动与执行的实现已删（#165）；
// 服务重启时仍把旧记录里遗留的「运行中」标成中断。
import {packTargetMatches} from '../src/reverse-ai.js';
import { mkdir, lstat, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { checkReverseTarget } from './reverse-target.mjs';
import { validateReverseTarget } from '../src/reverse-recipe.js';
import { createReaProcess, REA_METADATA_BYTES, REA_BOOTSTRAP_VERSION, registeredVersion, reaError, readRegisteredDoctor } from './reverse-process.mjs';
import {precheckBrowserTarget} from './reverse-precheck.mjs';

const id = value => { if (!/^[A-Za-z0-9_-]{1,100}$/.test(value || '')) throw reaError('input', '无效记录或请求编号'); return value; };
async function privateDir(path) {
  await mkdir(path, { mode: 0o700 }).catch(e => { if (e.code !== 'EEXIST') throw e; });
  const s = await lstat(path); if (!s.isDirectory() || s.isSymbolicLink()) throw reaError('disk', 'REA 证据目录身份无效');
}
export async function createReverseRunner({ repository, execute = createReaProcess(), clock = Date.now,
  precheckTimeoutMs = 15000, getVersion, doctorVersion = () => REA_BOOTSTRAP_VERSION, externalBusy = () => false } = {}) {
  const root = join(repository.directory, 'reverse-evidence');
  let starting = false, closed = false, startController, startSettled, settleStart;
  const stamp = () => new Date(clock()).toISOString();
  const state = await repository.read();
  if (state?.reverseRecords?.some(r => r.reaRuns?.some(x => x.status === 'running'))) {
    await repository.updateReverse(records => records.map(r => !r.reaRuns ? r : ({ ...r, reaRuns: r.reaRuns.map(x => x.status !== 'running' ? x :
      { ...x, status: 'interrupted', finishedAt: stamp(), error: { kind: 'interrupted', code: '', message: '服务重启，取证已中断；未自动重跑' } }) })));
  }
  async function status({ signal: parentSignal } = {}) {
    await privateDir(root); const folder = join(root, 'diagnostics'); await privateDir(folder);
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(reaError('timeout', 'REA 版本检查超时')), 30000);
    try {
      const raw = await readRegisteredDoctor(async version => {
        const output = join(folder, randomUUID() + '.json');
        const returned = await execute(version, ['doctor'], output, {offline:true, signal:parentSignal ? AbortSignal.any([parentSignal,controller.signal]) : controller.signal});
        const s=await lstat(output);if(s.size>REA_METADATA_BYTES)throw reaError('version','REA doctor输出超过读取上限');
        return returned || JSON.parse(await readFile(output,'utf8'));
      },doctorVersion());
      return registeredVersion(raw);
    } finally { clearTimeout(timer); }
  }

  async function check(input) {
    // Preserve the original endpoint's lstat-only contract.
    const checked = await checkReverseTarget(input);
    if (!checked.exists || checked.kind === 'app' && !checked.appAsarExists) return checked;
    // 再查一遍：检查期间目标消失或 app.asar 被移走仍报错。检查编号照旧返回，启动接口下线后没有人再读它。
    const again = await checkReverseTarget({ path: input.path });
    if (!again.exists || again.kind === 'app' && !again.appAsarExists) throw reaError('target', '目标或 app.asar 不存在，请重新检查路径');
    return { ...checked, checkId: randomUUID() };
  }
  async function query({ recordId, runId } = {}) {
    const r = (await repository.read())?.reverseRecords?.find(r => r.id === recordId);
    if (!r) throw reaError('input', '参照物不存在');
    const run = (runId ? r.reaRuns?.find(x => x.id === runId) : r.reaRuns?.at(-1)) || null;
    let rawAvailable = false;
    if (run) { try { rawAvailable = (await lstat(join(root, id(recordId), id(run.id), (run.executor&&run.executor!=='rea'?'events.jsonl':'analysis.json')))).isFile(); } catch { /* excluded from backups */ } }
    return { run, rawAvailable, persistencePending: false, busy: starting };
  }
  const probeWeb = (target,signal) => precheckBrowserTarget(target,{directory:root,execute,getVersion:getVersion||status,signal,timeoutMs:precheckTimeoutMs});
  async function precheck({recordId,expectedRevision}) {
    id(recordId);const state=await repository.read(),record=state?.reverseRecords?.find(r=>r.id===recordId&&!r.deletedAt);
    if(!record)throw reaError('input','参照物不存在');
    if(state.revision!==expectedRevision)throw Object.assign(reaError('conflict','记录已变化，请刷新后重试'),{status:409});
    const target=validateReverseTarget(record.material?.target,record.type);
    if(target.kind!=='web')throw reaError('input','网站预检仅支持网站目标');
    if(closed||starting||externalBusy())throw Object.assign(reaError('busy','已有取证或更新正在运行'),{status:409});
    starting=true;startController=new AbortController();startSettled=new Promise(resolve=>{settleStart=resolve;});
    try{const result=await probeWeb(target,startController.signal);if((await repository.read()).revision!==expectedRevision)throw Object.assign(reaError('conflict','记录在预检期间变化，请刷新后重试'),{status:409});return {...result,recordId,revision:state.revision};}
    finally{starting=false;settleStart();}
  }
  return { query, check, status, precheck,
    async selectVersion({recordId,versionId,expectedRevision}){
      id(recordId);id(versionId);if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0)throw reaError('input','切换版本需要当前revision');
      if(!(await repository.read())?.reverseRecords?.some(r=>r.id===recordId&&!r.deletedAt))throw reaError('input','参照物不存在');
      if(starting||externalBusy())throw Object.assign(reaError('busy','运行中不可切换任务包版本'),{status:409});
      return repository.updateReverse(records=>records.map(r=>{
        if(r.id!==recordId)return r;
        if(starting||externalBusy())throw Object.assign(reaError('busy','运行中不可切换任务包版本'),{status:409});
        const v=r.packVersions?.find(v=>v.id===versionId);
        if(r.deletedAt||!v||!packTargetMatches(v,r.material?.target))throw reaError('input','该版本不属于当前参照目标');
        return {...r,activePackVersionId:v.id};
      }),{expectedRevision});
    }, get busy() { return starting; },
    // 应用内已不能启动取证，没有运行中的任务可停；返回这次运行的记录。
    async stop({ recordId, runId }) { return query({ recordId, runId }); },
    async close() { closed = true; if (starting) { startController.abort(reaError('interrupted', '服务关闭，启动中断')); await startSettled; } },
  };
}
