// 受控执行（T06 候选）已下线（#111）：启动、人工门、产物回收的实现已删（#157）。
// 这里只剩查看和收尾旧记录：list、status、check、stop。正式入口从未接入执行适配器，
// 所以运行中的旧记录查不到原进程，一律记为未知，禁止重放。构造时不做任何宿主读写。
import { createLocalCapabilityState } from './local-capability-state.mjs';

const ID = /^[A-Za-z0-9_-]{1,100}$/;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const SHA = /^[a-f0-9]{64}$/;
const STATES = new Set(['ready', 'starting', 'running', 'awaiting_gate', 'stopping', 'stopped', 'cancelled',
  'completed', 'failed', 'unknown']);
const STEP_STATES = new Set(['pending', 'ready', 'starting', 'running', 'verified', 'failed',
  'stopped', 'cancelled', 'unknown']);
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const clone = value => structuredClone(value);
const stamp = clock => new Date(clock()).toISOString();
const fail = (code, message, status = 409) => {
  throw Object.assign(new Error(message), { code, status });
};
const line = (value, max) => typeof value === 'string' && value.trim() &&
  value.length <= max && !/[\x00-\x1f\x7f-\x9f]/.test(value);
const text = (value, max) => typeof value === 'string' && value.trim() &&
  value.length <= max && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(value);

function validateControlledPlan(plan) {
  if (!exact(plan, ['schema', 'projectId', 'targetId', 'taskKind', 'goal',
    'acceptance', 'budget', 'steps']) || plan.schema !== 1 ||
    !ID.test(plan.projectId || '') || !ID.test(plan.targetId || '') ||
    plan.taskKind !== 'verification' || !text(plan.goal, 1000) ||
    !Array.isArray(plan.acceptance) || plan.acceptance.length < 1 ||
    plan.acceptance.length > 5 || plan.acceptance.some(item => !text(item, 300)) ||
    !exact(plan.budget, ['maxMinutesPerStep', 'maxTurnsPerStep']) ||
    !Number.isSafeInteger(plan.budget.maxMinutesPerStep) || plan.budget.maxMinutesPerStep < 1 ||
    plan.budget.maxMinutesPerStep > 60 || !Number.isSafeInteger(plan.budget.maxTurnsPerStep) ||
    plan.budget.maxTurnsPerStep < 1 || plan.budget.maxTurnsPerStep > 12 ||
    !Array.isArray(plan.steps) || ![1, 2].includes(plan.steps.length))
    fail('PLAN_INVALID', '受控任务须有单目标、逐条验收和每步预算', 400);
  for (const [index, step] of plan.steps.entries())
    if (!exact(step, ['id', 'goal', 'acceptance']) || step.id !== `step-${index + 1}` ||
      !text(step.goal, 1000) || !Array.isArray(step.acceptance) ||
      step.acceptance.length < 1 || step.acceptance.length > 5 ||
      step.acceptance.some(item => !text(item, 300)))
      fail('PLAN_INVALID', '每一步都须有明确目标和可核验验收标准', 400);
  return plan;
}

function validateLedger(value) {
  if (!exact(value, ['schema', 'runs', 'closedIds']) ||
    value.schema !== 'controlled-execution-v1' || !Array.isArray(value.runs) ||
    value.runs.length > 10 || !Array.isArray(value.closedIds) ||
    value.closedIds.length > 100 || new Set(value.closedIds).size !== value.closedIds.length ||
    value.closedIds.some(id => !UUID.test(id)) ||
    Buffer.byteLength(JSON.stringify(value)) > 512 * 1024)
    fail('LEDGER_INVALID', '受控执行本机记录无效或已满', 503);
  const ids = new Set();
  for (const run of value.runs) {
    if (!run || !UUID.test(run.id || '') || ids.has(run.id) ||
      !STATES.has(run.status) || !SHA.test(run.planHash || '') ||
      !SHA.test(run.target?.identity || '') || !SHA.test(run.adapterIdentity || '') ||
      !Array.isArray(run.steps) || run.steps.length !== run.plan?.steps?.length ||
      !Number.isSafeInteger(run.currentStep) || run.currentStep < 0 ||
      run.currentStep >= run.steps.length || !line(run.authGeneration, 100))
      fail('LEDGER_INVALID', '受控执行本机记录无效', 503);
    validateControlledPlan(run.plan);
    ids.add(run.id);
    for (const step of run.steps) if (!STEP_STATES.has(step.status))
      fail('LEDGER_INVALID', '受控执行步骤状态无效', 503);
  }
  if (value.closedIds.some(id => ids.has(id)))
    fail('LEDGER_INVALID', '受控执行编号状态冲突', 503);
  return value;
}

const UNAVAILABLE = { enabled: false, executionMode: 'disabled', productionReady: false,
  reason: '真实执行适配器与本任务独立授权未接入，不能启动' };

export function createControlledExecution({ directory, clock = Date.now } = {}) {
  if (typeof directory !== 'string' || !directory)
    fail('SERVICE_INVALID', '受控执行需要独立本机记录目录', 503);
  const ledger = createLocalCapabilityState(directory, {
    folder: 'controlled-execution-ledger',
    initial: { schema: 'controlled-execution-v1', runs: [], closedIds: [] },
    validateValue: validateLedger, clock,
  });
  const read = async () => (await ledger.read()).value;
  const runOf = (value, id) => {
    const run = value.runs.find(item => item.id === id);
    if (!run) fail('RUN_NOT_FOUND', '找不到此受控执行编号', 404);
    return run;
  };
  const runId = (input, message) => {
    if (!exact(input, ['runId']) || !UUID.test(input.runId || '')) fail('REQUEST_INVALID', message, 400);
    return input.runId;
  };
  async function update(transform, action, targetRef) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const before = await ledger.read();
      const after = transform(clone(before.value));
      try { return (await ledger.write(after, { expectedSha256: before.sha256,
        action, targetRef })).value; }
      catch (error) {
        if (!/已变化/.test(String(error.message)) || attempt === 2) throw error;
      }
    }
  }
  function finishStep(run, status, reason) {
    const step = run.steps[run.currentStep];
    step.status = status; step.finishedAt = stamp(clock);
    step.result = { status, acceptanceMet: false, reason };
  }
  // 查不到原进程（从未接入进程探测）：运行中的记录只能记为未知，不重放。
  const markUnknown = id => update(value => {
    const run = runOf(value, id);
    if (!['running', 'stopping'].includes(run.status)) return value;
    run.status = 'unknown';
    finishStep(run, 'unknown', '进程查询能力不可用；禁止重放');
    return value;
  }, 'mark-unknown', id);

  const service = {
    async list() {
      const value = await read();
      return { items: value.runs.map(clone), closedIds: [...value.closedIds], capabilities: { ...UNAVAILABLE } };
    },
    async status(input) {
      const id = runId(input, '运行编号无效');
      const value = await read(), run = value.runs.find(item => item.id === id);
      return run ? { status: run.status, run: clone(run) } :
        { status: value.closedIds.includes(id) ? 'not_started' : 'unknown' };
    },
    async check(input) {
      const id = runId(input, '查询编号无效');
      let run = runOf(await read(), id);
      if (run.status === 'starting') {
        run = runOf(await update(value => {
          const current = runOf(value, id);
          if (current.status !== 'starting') return value;
          current.status = 'cancelled';
          finishStep(current, 'cancelled', '启动准备未完成且没有原进程；已安全取消');
          return value;
        }, 'cancel-before-launch', id), id);
        return { status: run.status, run: clone(run), processStatus: 'not-launched' };
      }
      if (['running', 'stopping'].includes(run.status)) run = runOf(await markUnknown(id), id);
      return { status: run.status, run: clone(run) };
    },
    async stop(input) {
      const id = runId(input, '停止编号无效');
      const value = await update(value => {
        const run = runOf(value, id);
        if (['completed', 'failed', 'stopped', 'cancelled'].includes(run.status)) return value;
        if (!run.stopRequestedAt) run.stopRequestedAt = stamp(clock);
        if (run.status === 'running' || run.status === 'unknown') run.status = 'stopping';
        else if (run.status === 'starting') {
          run.status = 'cancelled';
          finishStep(run, 'cancelled', '执行者调用前已取消');
        } else if (run.status !== 'stopping') run.status = 'cancelled';
        return value;
      }, 'stop-request', id);
      const run = runOf(value, id);
      return run.status === 'stopping' ? service.check({ runId: id }) : { status: run.status, run: clone(run) };
    },
  };
  return service;
}
