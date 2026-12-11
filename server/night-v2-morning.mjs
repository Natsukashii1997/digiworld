// 夜巡 v2 已下线（#111），晨报生成已删（#159）。这里只读已生成的晨报：列表、单份晨报和产物视图。
// 正式入口从未接入产物回读器，所以产物视图只核对锁定来源和回执，不给出产物正文。构造时不做宿主读写。
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { createLocalCapabilityState } from './local-capability-state.mjs';

const SCHEMA = 'night-v2-morning-ledger';
const clone = value => structuredClone(value);
const jsonHash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail = (code, message, status = 409) => { const error = new Error(message);
  error.code = code; error.status = status; throw error; };
const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/.test(value);
const validRunId = value => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
const receiptPattern = /^night-v2-artifact:[A-Za-z0-9._-]{1,96}$/;
const hashPattern = /^[a-f0-9]{64}$/;
const blank = () => ({ schema: SCHEMA, reports: [] });

function validateLedger(value) {
  if (!value || value.schema !== SCHEMA || !Array.isArray(value.reports) || value.reports.length > 300 ||
    value.reports.some(item => !validRunId(item.runId) || !Number.isSafeInteger(item.revision) ||
      item.revision < 1 || item.report?.schema !== 'night-v2-morning'))
    fail('INVALID_MORNING_LEDGER', '夜巡 v2 晨报记录无效');
  return value;
}

function slotReceipt(slot) {
  return [...slot.logs].reverse().find(log => log.outputReceipt)?.outputReceipt ?? null;
}

function publicReport(report) {
  const copy = clone(report);
  delete copy._fingerprint;
  delete copy._sourceHash;
  for (const slot of copy.slots) delete slot._outputReceipt;
  return copy;
}

function listing(report) {
  return { reportId: report.reportId, runId: report.runId, nightDate: report.nightDate,
    readyAt: report.readyAt, generatedAt: report.generatedAt, status: report.status,
    revision: report.revision, counts: clone(report.counts),
    quotaEstimatePercent: report.quotaEstimatePercent, decisionPending: true };
}

export function createNightV2Morning({ directory, readRunSource } = {}) {
  if (typeof directory !== 'string' || !directory || typeof readRunSource !== 'function')
    fail('INVALID_MORNING_SERVICE', '晨报需要独立记录目录与锁定夜巡读取器');
  directory = realpathSync(directory);
  const ledger = createLocalCapabilityState(directory, { folder: 'night-v2-morning', initial: blank(),
    validateValue: validateLedger, clock: () => Date.now() });
  const readLedger = async () => (await ledger.read()).value;
  const current = (state, runId) => [...state.reports].reverse().find(item => item.runId === runId);

  async function list() {
    const state = await readLedger();
    const latest = new Map();
    for (const item of state.reports) latest.set(item.runId, item.report);
    return { schema: 'night-v2-morning-list', items: [...latest.values()]
      .sort((a, b) => b.readyAt.localeCompare(a.readyAt)).map(listing) };
  }

  async function read({ runId } = {}) {
    if (!validRunId(runId)) fail('REPORT_NOT_FOUND', '晨报编号无效', 404);
    const item = current(await readLedger(), runId);
    if (!item) fail('REPORT_NOT_FOUND', '晨报尚未生成', 404);
    return publicReport(item.report);
  }

  async function output({ runId, slotId } = {}) {
    if (!validRunId(runId) || !validId(slotId)) fail('OUTPUT_NOT_FOUND', '产物编号无效', 404);
    const item = current(await readLedger(), runId);
    const projected = item?.report.slots.find(slot => slot.slotId === slotId);
    if (!projected) fail('OUTPUT_NOT_FOUND', '产物尚未生成', 404);
    if (projected.validation.status !== 'valid' || !projected._outputReceipt)
      return { schema: 'night-v2-output-view', runId, slotId,
        validation: clone(projected.validation), output: null };
    let source;
    try { source = await readRunSource({ runId }); }
    catch { return { schema: 'night-v2-output-view', runId, slotId,
      validation: { status: 'unknown', issues: ['锁定夜巡来源不可回读'] }, output: null }; }
    const slot = source?.slots?.find(row => row.slotId === slotId);
    if (!slot || source.planHash !== item.report.planHash ||
      jsonHash(source) !== item.report._sourceHash ||
      JSON.stringify(slotReceipt(slot)) !== JSON.stringify(projected._outputReceipt))
      return { schema: 'night-v2-output-view', runId, slotId,
        validation: { status: 'unknown', issues: ['锁定夜巡来源已变化'] }, output: null };
    const receipt = projected._outputReceipt;
    return { schema: 'night-v2-output-view', runId, slotId, validation: { status: 'unknown',
      issues: [receiptPattern.test(receipt.artifactRef) && hashPattern.test(receipt.sha256) ?
        '应用产物回读器不可用' : '产物引用或 SHA-256 回执无效'] }, output: null };
  }

  return { list, read, output };
}
