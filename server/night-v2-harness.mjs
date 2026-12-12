// 夜巡 v2 已下线（#111），执行与编排的实现已删（#159）。这里只剩查看和收尾本机执行记录：
// 今晚状态、请求停止，以及给晨报和早上动作用的锁定来源。正式入口从未接入执行适配器，
// 停止时如果当前插槽还在执行或准备中，查不到原进程，只能记为未知。构造时不做宿主读写。
import { realpathSync } from 'node:fs';
import { nightV2Of } from '../src/night-v2-model.js';
import { createLocalCapabilityState } from './local-capability-state.mjs';

const SCHEMA = 'night-v2-ledger';
const STATUS_SCHEMA = 'night-v2-status';
const terminal = new Set(['completed', 'stopped', 'interrupted', 'global-redline']);
const clone = value => structuredClone(value);
const fail = (code, message) => { const error = new Error(message); error.code = code;
  error.status = code === 'RUN_NOT_FOUND' ? 404 : 409; throw error; };
const blank = () => ({ schema: SCHEMA, preview: null, approval: null, run: null, history: [] });

function validateLedger(value) {
  if (!value || value.schema !== SCHEMA || !Array.isArray(value.history) || value.history.length > 400 ||
    !Object.hasOwn(value, 'preview') || !Object.hasOwn(value, 'approval') || !Object.hasOwn(value, 'run'))
    fail('INVALID_LEDGER', '夜巡 v2 本机执行记录无效');
  return value;
}

function publicStatus(run, planRevision, now) {
  if (!run) return { schema: STATUS_SCHEMA, runId: null, nightDate: null, status: 'planning',
    planRevision, serverNow: now.toISOString(), recheckUntil: null, canRecheck: false,
    checks: { passed: 0, total: 0, items: [] }, currentSlotId: null, slots: [],
    quotaEstimatePercent: null, stopRequestedAt: null };
  return { schema: STATUS_SCHEMA, runId: run.id, nightDate: run.nightDate, status: run.status,
    planRevision: run.planRevision, serverNow: now.toISOString(), recheckUntil: run.recheckUntil,
    canRecheck: run.status === 'blocked' && now.getTime() < Date.parse(run.recheckUntil),
    checks: clone(run.checks), currentSlotId: run.currentSlotId,
    slots: run.slots.map(slot => ({ slotId: slot.slotId, chipId: slot.chipId, status: slot.status,
      round: slot.round, maxRounds: slot.maxRounds, startedAt: slot.startedAt, endedAt: slot.endedAt })),
    quotaEstimatePercent: run.quotaEstimatePercent, stopRequestedAt: run.stopRequestedAt };
}

function morningSourceOf(run, approval) {
  if (!run || !approval || run.planHash !== approval.planHash)
    fail('MORNING_SOURCE_UNKNOWN', '夜巡锁定计划或执行记录不可回读');
  return { schema: 'night-v2-morning-source', runId: run.id, nightDate: run.nightDate,
    runStatus: run.status, planHash: run.planHash, planRevision: run.planRevision,
    window: clone(approval.plan.window), quotaEstimatePercent: run.quotaEstimatePercent,
    checks: { passed: run.checks.passed, total: run.checks.total },
    stopRequestedAt: run.stopRequestedAt,
    slots: run.slots.map(slot => {
      const locked = approval.plan.slots.find(item => item.id === slot.slotId);
      if (!locked) fail('MORNING_SOURCE_UNKNOWN', '夜巡锁定插槽不可回读');
      return { slotId: slot.slotId, chipId: slot.chipId,
        chipRevision: locked.chipRevision, projectId: locked.projectId,
        chip: { id: locked.chipId, code: locked.code, name: locked.template.name,
          color: locked.template.color, icon: locked.template.icon,
          output: locked.template.output, executor: locked.executor, reviewer: locked.reviewer },
        goal: locked.goal, acceptance: clone(locked.acceptance), outputKind: locked.template.output,
        status: slot.status, round: slot.round, maxRounds: slot.maxRounds,
        startedAt: slot.startedAt, endedAt: slot.endedAt,
        branch: slot.worktree?.branch ?? null, lastGreenSha: slot.lastGreenSha,
        wipSha: slot.wipSha, firstFailure: clone(slot.firstFailure), fromWhere: slot.fromWhere,
        logs: slot.logs.map(log => ({ round: log.round, at: log.at, status: log.status,
          reason: log.reason, acceptanceMet: log.acceptanceMet,
          greenSha: log.greenSha, wipSha: log.wipSha,
          outputReceipt: clone(log.outputReceipt ?? null),
          outputReceiptIssue: log.outputReceiptIssue ?? null })) };
    }) };
}

export function createNightV2Harness({ directory, readWorkspace } = {}) {
  if (typeof directory !== 'string' || !directory || typeof readWorkspace !== 'function')
    fail('INVALID_HARNESS', '夜巡 v2 需要独立记录目录与工作台读取器');
  directory = realpathSync(directory);
  const ledger = createLocalCapabilityState(directory, { folder: 'night-v2-ledger', initial: blank(),
    validateValue: validateLedger, clock: () => Date.now() });
  const read = async () => (await ledger.read()).value;
  async function write(transform, action, targetRef = '') {
    for (let attempt = 0; attempt < 3; attempt++) {
      const before = await ledger.read();
      const after = transform(clone(before.value));
      try { return (await ledger.write(after, { expectedSha256: before.sha256, action, targetRef })).value; }
      catch (error) { if (!/已变化/.test(String(error.message)) || attempt === 2) throw error; }
    }
  }
  const view = async () => {
    const state = await read();
    let revision = state.run?.planRevision ?? null;
    try { revision = nightV2Of(await readWorkspace()).revision; } catch { /* 停止入口仍必须可用。 */ }
    return { ...publicStatus(state.run, revision, new Date()), executionMode: 'disabled' };
  };

  async function morningSource({ runId } = {}) {
    const state = await read();
    if (state.run?.id === runId && state.approval?.planHash === state.run.planHash)
      return morningSourceOf(state.run, state.approval);
    const archived = state.history.find(item => item.runId === runId);
    if (archived?.source) return clone(archived.source);
    fail('RUN_NOT_FOUND', '找不到可回读的夜巡锁定记录');
  }
  async function listMorningSources() {
    const state = await read();
    const items = state.history.filter(item => item.source).map(item => clone(item.source));
    if (state.run && state.approval?.planHash === state.run.planHash &&
      !items.some(item => item.runId === state.run.id))
      items.push(morningSourceOf(state.run, state.approval));
    return { schema: 'night-v2-morning-sources', items };
  }
  async function stop({ runId } = {}) {
    const current = await read();
    if (!current.run || current.run.id !== runId) fail('RUN_NOT_FOUND', '找不到今晚夜巡');
    if (!current.run.stopRequestedAt) await write(value => {
      if (value.run?.id !== runId) fail('RUN_NOT_FOUND', '找不到今晚夜巡');
      const at = new Date().toISOString();
      value.run.stopRequestedAt = at;
      if (!terminal.has(value.run.status)) {
        const slot = value.run.slots.find(item => item.slotId === value.run.currentSlotId);
        if (slot?.roundInFlight || slot?.prepareInFlight) {
          value.run.status = slot.status = 'unknown';
          slot.fromWhere = '停止时进程或 worktree 状态未知，需先查询';
        } else {
          value.run.status = 'stopped'; value.run.currentSlotId = null;
          if (slot && ['running', 'paused', 'preparing'].includes(slot.status)) {
            slot.status = 'interrupted'; slot.endedAt = at;
          }
        }
      }
      return value;
    }, 'stop-request', runId);
    return view();
  }
  return { status: view, morningSource, listMorningSources, stop };
}
