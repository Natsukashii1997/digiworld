// 夜巡 v2 已下线（#111），早上动作的预览与执行已删（#159）。这里只读回旧动作的结果：
// 单条查询、决定列表与分支积压。结果还不明的旧动作，查询时按原规则收尾：
// 续跑和建议转写回读主库里是否已有对应的插槽或便签；合并与丢弃没有分支适配器，记为未知；
// 白天跟进直接记为已转出。构造时不做宿主读写。
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { createLocalCapabilityState } from './local-capability-state.mjs';
import { nightV2Of } from '../src/night-v2-model.js';

const SCHEMA = 'night-v2-actions-ledger';
const FINISHED = new Set(['merged', 'dispatched', 'queued', 'discarded', 'saved',
  'preview_acknowledged', 'conflict', 'not_started']);
const RUN_ID = /^[a-f0-9-]{36}$/;
const OPERATION_ID = /^[a-f0-9-]{36}$/;
const NEW_SLOT_ID = /^resume-[a-f0-9]{24}$/;
const SOURCE_SLOT_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;
const SHA = /^[a-f0-9]{7,64}$/;
const BRANCH = /^night\/[A-Za-z0-9._/-]{1,120}$/;
const SLOT_ID = SOURCE_SLOT_ID;
const clone = value => structuredClone(value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const error = (code, message, status = 409) => { const e = new Error(message);
  e.code = code; e.status = status; throw e; };
const blank = () => ({ schema: SCHEMA, operations: [] });

function validateLedger(value) {
  if (!value || value.schema !== SCHEMA || !Array.isArray(value.operations) ||
    value.operations.length > 500 || value.operations.some(op =>
      !op || !RUN_ID.test(op.id) || !['action', 'suggestion'].includes(op.type) ||
      !['previewed', 'executing', 'unknown', ...FINISHED].includes(op.status) ||
      !op.lock || !RUN_ID.test(op.lock.runId) || !SLOT_ID.test(op.lock.slotId)))
    error('INVALID_ACTION_LEDGER', '夜巡早上动作记录无效', 503);
  return value;
}

function clockDate(clock) {
  const date = new Date(clock());
  if (!Number.isFinite(date.getTime())) error('INVALID_CLOCK', '夜巡早上动作时间无效');
  return date;
}

function decisionOf(op) {
  const result = op.result;
  return { schema: 'night-v2-action-result', operationId: op.id,
    action: op.type === 'action' ? op.lock.action : `suggestion:${op.lock.target}`,
    runId: op.lock.runId, slotId: op.lock.slotId,
    status: result?.status ?? (op.status === 'previewed' ? 'not_started' : op.status),
    at: result?.at ?? null,
    ...(result?.mergeSha ? { mergeSha: result.mergeSha } : {}),
    ...(result?.retainUntil ? { retainUntil: result.retainUntil } : {}),
    ...(result?.targetId ? { targetId: result.targetId } : {}) };
}

// 下面两段照搬原主库写回器（night-v2-workspace-actions.mjs）的查询分支：只读主库，判定写回是否已落地。
function validateContinuationInput(operationId, newSlotId, source) {
  if (!OPERATION_ID.test(operationId ?? '') || !NEW_SLOT_ID.test(newSlotId ?? '') ||
    !source || !RUN_ID.test(source.runId ?? '') || !SOURCE_SLOT_ID.test(source.slotId ?? '') ||
    !/^[A-Za-z0-9_-]{1,100}$/.test(source.projectId ?? '') ||
    !BRANCH.test(source.branch ?? '') || !SHA.test(source.lastGreenSha ?? '') ||
    !SOURCE_SLOT_ID.test(source.chipId ?? '') || typeof source.goal !== 'string' ||
    !Array.isArray(source.acceptance) || !source.acceptance.length)
    error('CONTINUATION_INVALID', '续跑写入来源无效');
}

function noteText(source, target, text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 5000 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text))
    error('SUGGESTION_INVALID', '建议正文无效');
  const content = text.trim().replace(/[\r\n]+/g, ' ');
  const provenance = `来源：夜巡 ${source.runId} / ${source.slotId} · ${source.section} 第 ${source.index + 1} 条`;
  return target === 'pending' ? `- [ ] ${content}\n${provenance}` : `${content}\n${provenance}`;
}

function continuationResult(state, { operationId, newSlotId, source }) {
  validateContinuationInput(operationId, newSlotId, source);
  const expected = { runId: source.runId, slotId: source.slotId, projectId: source.projectId,
    branch: source.branch, lastGreenSha: source.lastGreenSha, operationId };
  const slot = nightV2Of(state).slots.find(item => item.id === newSlotId);
  if (!slot) return { status: 'not_started' };
  if (!same(slot.continueFrom, expected) || slot.projectId !== source.projectId || slot.chipId !== source.chipId)
    return { status: 'unknown' };
  return { status: 'queued', targetId: slot.id };
}

function suggestionResult(state, { operationId, source, target, text }) {
  if (!OPERATION_ID.test(operationId ?? '') ||
    !RUN_ID.test(source?.runId ?? '') || !SOURCE_SLOT_ID.test(source?.slotId ?? '') ||
    !['learning', 'project', 'cognition'].includes(source?.section) ||
    !Number.isSafeInteger(source?.index) || source.index < 0 ||
    !['note', 'pending'].includes(target))
    error('SUGGESTION_INVALID', '建议写回范围无效');
  const noteId = `nightv2_${operationId.replaceAll('-', '')}`;
  const body = noteText(source, target, text);
  const note = state.notes.find(item => item.id === noteId);
  if (!note) return { status: 'not_started' };
  if (note.text !== body || (target === 'pending' ? note.format !== 'md1' : !!note.format))
    return { status: 'unknown' };
  return { status: 'saved', targetId: noteId };
}

export function createNightV2Actions({ directory, harness, repository, clock = Date.now } = {}) {
  if (typeof directory !== 'string' || !directory || typeof harness?.morningSource !== 'function' ||
    typeof repository?.read !== 'function')
    error('INVALID_ACTION_SERVICE', '夜巡早上动作缺少本机记录与锁定来源', 503);
  directory = realpathSync(directory);
  const ledger = createLocalCapabilityState(directory, { folder: 'night-v2-actions', initial: blank(),
    validateValue: validateLedger, clock: () => clockDate(clock).getTime() });
  const now = () => clockDate(clock);
  const read = async () => (await ledger.read()).value;
  const opById = (state, id) => state.operations.find(item => item.id === id);
  async function write(transform, action, targetRef = '') {
    for (let attempt = 0; attempt < 3; attempt++) {
      const prior = await ledger.read();
      const next = transform(clone(prior.value));
      try { return (await ledger.write(next, { expectedSha256: prior.sha256, action, targetRef })).value; }
      catch (e) { if (!/已变化/.test(String(e.message)) || attempt === 2) throw e; }
    }
  }
  // 回读主库判定；读不到或输入不合规都按结果不明处理，不重放。
  async function settle(operationId, inspect) {
    let value;
    try { value = inspect(await repository.read()); }
    catch { return markUnknown(operationId); }
    if (value.status === 'not_started') return finish(operationId, { status: 'not_started' });
    if (value.status === 'unknown') return markUnknown(operationId);
    return finish(operationId, { status: value.status, targetId: value.targetId });
  }

  async function sources() {
    if (typeof harness.listMorningSources !== 'function')
      error('SOURCES_UNAVAILABLE', '夜巡跨夜锁定来源不可回读，不能判断分支积压', 503);
    const value = await harness.listMorningSources();
    const items = Array.isArray(value) ? value : value?.items;
    if (!Array.isArray(items)) error('SOURCES_UNAVAILABLE', '夜巡跨夜来源结果无效', 503);
    return items;
  }

  async function countUnresolvedBranches({ projectId } = {}) {
    if (typeof projectId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(projectId))
      error('PROJECT_INVALID', '项目编号无效', 400);
    const [all, state] = await Promise.all([sources(), read()]);
    const latestByBranch = new Map();
    for (const source of all) {
      for (const slot of source?.slots ?? []) {
        if (slot.projectId !== projectId || !slot.branch) continue;
        // 续跑沿原 branch 跨夜出现多次；积压按物理分支计，不按运行次数计。
        const key = `${projectId}:${slot.branch}`;
        const prior = latestByBranch.get(key);
        const observedAt = Date.parse(slot.endedAt ?? slot.startedAt ?? '');
        if (!prior || source.nightDate > prior.nightDate ||
          (source.nightDate === prior.nightDate && observedAt > prior.observedAt))
          latestByBranch.set(key, { nightDate: source.nightDate, observedAt,
            runId: source.runId, slotId: slot.slotId, branch: slot.branch });
      }
    }
    let count = 0;
    for (const latest of latestByBranch.values()) {
      const settled = state.operations.some(op => op.type === 'action' &&
        op.lock.projectId === projectId && op.lock.branch === latest.branch &&
        ['merged', 'discarded'].includes(op.result?.status) &&
        ((op.lock.runId === latest.runId && op.lock.slotId === latest.slotId) ||
          (Number.isFinite(latest.observedAt) &&
            Date.parse(op.result.at ?? '') >= latest.observedAt)));
      if (!settled) count++;
    }
    return count;
  }

  async function countUnresolvedBranches({ projectId } = {}) {
    if (typeof projectId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(projectId))
      error('PROJECT_INVALID', '项目编号无效', 400);
    const [all, state] = await Promise.all([sources(), read()]);
    const latestByBranch = new Map();
    for (const source of all) {
      for (const slot of source?.slots ?? []) {
        if (slot.projectId !== projectId || !slot.branch) continue;
        // 续跑沿原 branch 跨夜出现多次；积压按物理分支计，不按运行次数计。
        const key = `${projectId}:${slot.branch}`;
        const prior = latestByBranch.get(key);
        const observedAt = Date.parse(slot.endedAt ?? slot.startedAt ?? '');
        if (!prior || source.nightDate > prior.nightDate ||
          (source.nightDate === prior.nightDate && observedAt > prior.observedAt))
          latestByBranch.set(key, { nightDate: source.nightDate, observedAt,
            runId: source.runId, slotId: slot.slotId, branch: slot.branch });
      }
    }
    let count = 0;
    for (const latest of latestByBranch.values()) {
      const settled = state.operations.some(op => op.type === 'action' &&
        op.lock.projectId === projectId && op.lock.branch === latest.branch &&
        ['merged', 'discarded'].includes(op.result?.status) &&
        ((op.lock.runId === latest.runId && op.lock.slotId === latest.slotId) ||
          (Number.isFinite(latest.observedAt) &&
            Date.parse(op.result.at ?? '') >= latest.observedAt)));
      if (!settled) count++;
    }
    return count;
  }

  async function finish(opId, result) {
    const state = await write(value => {
      const op = opById(value, opId);
      if (!op) error('ACTION_NOT_FOUND', '早上动作编号不存在', 404);
      if (FINISHED.has(op.status)) return value;
      op.status = result.status;
      op.result = { ...result, at: now().toISOString() };
      return value;
    }, 'action-result', opId);
    return decisionOf(opById(state, opId));
  }

  async function markUnknown(opId) {
    const state = await write(value => {
      const op = opById(value, opId);
      if (op && !FINISHED.has(op.status)) op.status = 'unknown';
      return value;
    }, 'action-unknown', opId);
    return decisionOf(opById(state, opId));
  }

  async function query({ operationId } = {}) {
    const op = opById(await read(), operationId);
    if (!op || op.type !== 'action') error('ACTION_NOT_FOUND', '早上动作编号不存在', 404);
    if (FINISHED.has(op.status) || op.status === 'previewed') return decisionOf(op);
    if (op.lock.action === 'day') return finish(operationId, { status: 'dispatched',
      targetId: `night-day-${digest([op.lock.runId, op.lock.slotId]).slice(0, 20)}` });
    if (op.lock.action === 'continue') return settle(operationId, state => continuationResult(state, { operationId,
      source: op.lock, newSlotId: `resume-${digest([op.lock.runId, op.lock.slotId]).slice(0, 24)}` }));
    return markUnknown(operationId);
  }

  async function decisions({ runId } = {}) {
    if (runId !== undefined && !RUN_ID.test(runId)) error('RUN_NOT_FOUND', '夜巡编号无效', 404);
    const [state, all] = await Promise.all([read(), sources()]);
    const items = state.operations.filter(op => op.type === 'action' &&
      (!runId || op.lock.runId === runId) && op.status !== 'previewed').map(op => ({
      runId: op.lock.runId, slotId: op.lock.slotId, action: op.lock.action,
      status: decisionOf(op).status, operationId: op.id, at: op.result?.at ?? op.startedAt,
      ...(op.result?.retainUntil ? { retainUntil: op.result.retainUntil } : {}) }));
    const projects = [...new Set(all.flatMap(source => source.slots?.map(slot => slot.projectId) ?? [])
      .filter(Boolean))];
    const backlog = [];
    for (const projectId of projects) {
      const count = await countUnresolvedBranches({ projectId });
      backlog.push({ projectId, count, blocked: count >= 3 });
    }
    return { schema: 'night-v2-decisions', items, backlog };
  }

  async function suggestionQuery({ operationId } = {}) {
    const op = opById(await read(), operationId);
    if (!op || op.type !== 'suggestion') error('ACTION_NOT_FOUND', '建议转写编号不存在', 404);
    if (FINISHED.has(op.status) || op.status === 'previewed') return decisionOf(op);
    return settle(operationId, state => suggestionResult(state,
      { operationId, source: op.lock, target: op.lock.target, text: op.lock.text }));
  }

  return { query, decisions, suggestionQuery };
}
