// 「AI 接入」里唯一能改的一项：默认执行方（Claude / Codex）。存在数据目录的 ai-settings.json，不进工作区，也不存任何 Key。
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const EXECUTORS = ['claude', 'codex'];
export function createAiSettings(directory) {
  const file = join(directory, 'ai-settings.json');
  const read = async () => {
    let value = null;
    try { value = JSON.parse(await readFile(file, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
    return { executor: EXECUTORS.includes(value?.executor) ? value.executor : 'claude' };
  };
  return {
    read,
    async write(input) {
      if (!input || Object.keys(input).join() !== 'executor' || !EXECUTORS.includes(input.executor)) throw Object.assign(new Error('只能选 Claude 或 Codex'), { status: 400 });
      await writeFile(file + '.tmp', JSON.stringify({ executor: input.executor }), { mode: 0o600 });
      await rename(file + '.tmp', file);
      return read();
    },
  };
}
