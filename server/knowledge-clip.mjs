import { createConfigJournal } from './config-journal.mjs';
import { failure } from './repository.mjs';

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const LOCATION = '工作台本机主库 · 知识待整理候选';
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const instant = value => typeof value === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value));
const reject = (message, status = 400) => { throw failure(message, status); };
const knownNotStarted = id => ({ operationId: id, status: 'not_started', closed: true,
  message: '本机待查编号已封闭；迟到的确认不会再保存候选。' });

function validateClosed(row) {
  if (!exact(row, ['schema', 'id', 'at']) || row.schema !== 1 ||
    !UUID.test(row.id) || !instant(row.at)) reject('知识剪藏待查记录无效', 503);
  return row;
}

// 剪藏的预览和确认已下线（2026-11-20，#163 删实现）：只剩 check。
// 编号已存成任务的报「已保存」；否则把编号封闭在本机记录里，之后迟到的确认不会再保存候选。
export function createKnowledgeClip(repository, { clock = Date.now }) {
  const closures = createConfigJournal(repository.directory, {
    folder: 'knowledge-clip-closed', validate: validateClosed,
    label: '知识剪藏封闭编号',
  });
  const at = () => new Date(clock()).toISOString();
  const taskOf = (state, id) => (state.knowledgeTasks || []).find(task => task.requestId === id);

  return {
    async check(input) {
      if (!exact(input, ['operationId']) || !UUID.test(input.operationId || ''))
        reject('知识剪藏待查编号无效');
      return repository.withSnapshot({}, async state => {
        const task = taskOf(state, input.operationId);
        const closed = await closures.get(input.operationId);
        if (task && closed) reject('知识剪藏编号状态冲突，请保留记录', 503);
        if (task) return { operationId: input.operationId, status: 'saved',
          closed: true, taskId: task.id, state, location: LOCATION };
        if (!closed) {
          await closures.prepare({ schema: 1, id: input.operationId, at: at() });
          if (!await closures.get(input.operationId)) reject('待查编号封闭回读未确认，请保留原编号', 503);
        }
        return knownNotStarted(input.operationId);
      });
    },
  };
}
