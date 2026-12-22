// 在线 AI 的唯一出口（#199）：把一段文字交给选定的 Claude 或 Codex，按给定结构拿回 JSON。
// 两家都走本机 CLI、本机登录的订阅，不碰 Key。文件名和文档内容可能夹带指令，所以调用时不给任何工具：
// 不能读文件、不能跑命令、不能联网查东西；运行目录是用完就删的空目录。选定的那家不能用就报错，不自动换另一家。
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveExecutable } from './executable.mjs';
import { DESKTOP_CODEX } from './codex-native-transport.mjs';
import { runChild } from './run-child.mjs';
import { withSystemProxy } from './system-proxy.mjs';

export const AI_LABELS = { claude: 'Claude Code', codex: 'Codex' };
const TIMEOUT = 180_000;
const SWITCH = '可以在设置 → AI 接入里换另一家';
const fail = message => Object.assign(new Error(message), { status: 503 });

// 关掉 Codex 会读文件、跑命令、联网、开浏览器的功能；实测（codex-cli 0.179.0）关掉后读文件和打开网址都做不到。
const CODEX_OFF = ['shell_tool', 'unified_exec', 'code_mode_host', 'apps', 'plugins', 'hooks', 'browser_use', 'browser_use_external', 'in_app_browser',
  'computer_use', 'image_generation', 'view_image', 'multi_agent', 'goals', 'memories', 'sleep_tool', 'tool_suggest'];

export function claudeArguments({ system, schema }) {
  return ['-p', '--output-format', 'json', '--json-schema', JSON.stringify(schema), '--tools', '', '--no-session-persistence', '--safe-mode',
    '--strict-mcp-config', '--disable-slash-commands', '--system-prompt', system];
}
export function codexArguments({ cwd }) {
  return ['exec', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only', '--ignore-user-config', '--ignore-rules', '--no-subagents',
    ...CODEX_OFF.flatMap(name => ['--disable', name]), '-c', 'web_search="disabled"', '-c', 'tools.web_search=false',
    '--json', '--color', 'never', '--output-schema', join(cwd, 'schema.json'), '--output-last-message', join(cwd, 'answer.json'), '-C', cwd, '-'];
}

function parsed(text, label) {
  try { return JSON.parse(text); } catch { throw fail(`${label} 没有按要求的格式回答，请再试一次；${SWITCH}。`); }
}
// 命令行给的原因只留一行；登录和额度是最常见的两种，说人话。
function explain(label, run, detail = '') {
  if (run.reason === 'timeout') return fail(`${label} 三分钟还没答完，已经停下。文件少选一些再试；${SWITCH}。`);
  const text = `${detail}\n${run.stderr}`;
  if (/log ?in|logged out|unauthorized|401|authenticat/i.test(text)) return fail(`${label} 没有登录或登录过期。在终端里重新登录后再试；${SWITCH}。`);
  if (/usage limit|rate limit|quota|429|limit reached/i.test(text)) return fail(`${label} 的额度用完了或请求太密。等一会儿再试；${SWITCH}。`);
  const line = text.split('\n').map(s => s.trim()).filter(Boolean).pop() || `退出码 ${run.code}`;
  return fail(`${label} 没跑成：${line.slice(0, 200)}。${SWITCH}。`);
}

export function createAiRunner({ environment = process.env, run = runChild, resolve = resolveExecutable, codexPath = DESKTOP_CODEX, proxy = withSystemProxy, now = Date.now } = {}) {
  const ask = {
    async claude({ system, prompt, schema, signal, cwd }) {
      const found = await resolve('claude', { environment }).catch(() => { throw fail(`这台电脑上找不到 Claude Code。${SWITCH}。`); });
      const result = await run(found.command, claudeArguments({ system, schema }), { env: await proxy(found.environment), cwd, input: prompt, timeoutMs: TIMEOUT, signal });
      let reply = null;
      try { reply = JSON.parse(result.stdout); } catch { /* 下面按失败说明 */ }
      if (result.code !== 0 || result.reason || !reply || reply.is_error) throw explain(AI_LABELS.claude, result, typeof reply?.result === 'string' ? reply.result : result.stdout.slice(0, 400));
      return { value: reply.structured_output ?? parsed(reply.result, AI_LABELS.claude), model: Object.keys(reply.modelUsage || {}).join('、') || '未报告' };
    },
    async codex({ system, prompt, schema, signal, cwd }) {
      await access(codexPath, constants.X_OK).catch(() => { throw fail(`找不到桌面版 Codex 自带的命令行，不改用其他版本。${SWITCH}。`); });
      await writeFile(join(cwd, 'schema.json'), JSON.stringify(schema));
      const result = await run(codexPath, codexArguments({ cwd }), { env: await proxy(environment), cwd, input: `${system}\n\n${prompt}`, timeoutMs: TIMEOUT, signal });
      const answer = await readFile(join(cwd, 'answer.json'), 'utf8').catch(() => '');
      if (result.code !== 0 || result.reason || !answer) {
        const said = result.stdout.split('\n').filter(line => /"(error|turn\.failed)"/.test(line)).pop() || '';
        throw explain(AI_LABELS.codex, result, said);
      }
      return { value: parsed(answer, AI_LABELS.codex), model: 'Codex 默认模型（命令行不报告具体型号）' };
    },
  };
  return async ({ executor, system, prompt, schema, signal }) => {
    if (!Object.hasOwn(ask, executor)) throw fail('没有选好由谁来做，请到设置 → AI 接入里选 Claude 或 Codex。');
    const cwd = await mkdtemp(join(tmpdir(), 'digiworld-ai-'));
    try {
      const { value, model } = await ask[executor]({ system, prompt, schema, signal, cwd });
      return { value, by: { executor, name: AI_LABELS[executor], access: '本机 CLI', model, at: new Date(now()).toISOString() } };
    } finally { await rm(cwd, { recursive: true, force: true }); }
  };
}
