// AI 文件整理器（#199）唯一会动文件的地方：只做「改名」和改访达标签（#253），没有删除旧名字、复制、覆盖任何一步。
// 用系统的排他改名：目标已有同名就由系统拒绝，路径上有符号链接也拒绝；检查和动手是同一步，中间插不进别的程序。
// Node 没有这个接口，所以开一个系统自带的脚本进程，工作目录钉在选定的文件夹上，逐条收发。
import { execFile, spawn } from 'node:child_process';
import { lstat, mkdir, readdir, rmdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { TAG_COLORS } from './organizer-tags.mjs';

const fail = (message, extra = {}) => Object.assign(new Error(message), { status: 400, ...extra });
export const exists = path => lstat(path).then(info => info, error => { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null; throw error; });
export const identityOf = info => ({ ino: info.ino, dev: info.dev });
export const same = (a, b) => Boolean(a && b) && a.ino === b.ino && a.dev === b.dev;

// 0x14 = RENAME_EXCL（已有同名就失败）| RENAME_NOFOLLOW_ANY（路径上有符号链接就失败）；-2 = 相对当前目录
const SCRIPT = `ObjC.import('Foundation');
ObjC.bindFunction('renameatx_np',['int',['int','char *','int','char *','unsigned int']]);
ObjC.bindFunction('__error',['int *',[]]);
ObjC.bindFunction('setxattr',['int',['char *','char *','void *','unsigned long','unsigned int','int']]);
const TAGS='com.apple.metadata:_kMDItemUserTags';
function run(){
  const out=$.NSFileHandle.fileHandleWithStandardOutput,input=$.NSFileHandle.fileHandleWithStandardInput;
  const tagsOf=p=>{const r=Ref();$.NSURL.fileURLWithPath(p).getResourceValueForKeyError(r,$.NSURLTagNamesKey,null);const v=ObjC.deepUnwrap(r[0]);return Array.isArray(v)?v:[]};
  // 文件上存的是「名字\\n颜色号」，另外还有一处颜色位。先用系统接口写，两处一起换掉；它给不认识的名字写颜色号 0，访达里没有圆点，所以再把带颜色号的整份补上，别的标签照原样留着
  const rawOf=p=>{const a=$.NSFileManager.defaultManager.attributesOfItemAtPathError(p,null),x=a.isNil()?a:a.objectForKey('NSFileExtendedAttributes'),d=x.isNil()?x:x.objectForKey(TAGS);
    const v=d.isNil()?null:ObjC.deepUnwrap($.NSPropertyListSerialization.propertyListWithDataOptionsFormatError(d,0,null,null));return Array.isArray(v)?v:[]};
  const setTags=(p,list,colors)=>{const had=rawOf(p);
    if(!$.NSURL.fileURLWithPath(p).setResourceValueForKeyError($(list),$.NSURLTagNamesKey,null)||!list.length)return;
    const known=[...had,...rawOf(p)],raw=list.map(t=>Object.hasOwn(colors,t)?t+'\\n'+colors[t]:known.find(one=>String(one).split('\\n')[0]===t)||t+'\\n0');
    const data=$.NSPropertyListSerialization.dataWithPropertyListFormatOptionsError($(raw),200,0,null);$.setxattr(p,TAGS,data.bytes,data.length,0,1)};
  const say=v=>out.writeData($(JSON.stringify(v)+'\\n').dataUsingEncoding($.NSUTF8StringEncoding));
  const here=$.NSFileManager.defaultManager.attributesOfItemAtPathError('.',null);
  say({ino:Number(ObjC.unwrap(here.objectForKey('NSFileSystemFileNumber'))),dev:Number(ObjC.unwrap(here.objectForKey('NSFileSystemNumber')))});
  const rest=$.NSMutableData.data;
  for(;;){
    const part=input.availableData;if(part.length==0)return;
    rest.appendData(part);
    const text=ObjC.unwrap($.NSString.alloc.initWithDataEncoding(rest,$.NSUTF8StringEncoding));
    if(typeof text!=='string'||!text.endsWith('\\n'))continue;
    rest.setLength(0);
    for(const line of text.split('\\n').filter(Boolean)){const m=JSON.parse(line);
      if(!Array.isArray(m)){if(m.set)setTags(m.path,m.set,m.colors);say({tags:tagsOf(m.path)});continue}
      const [from,to]=m;const done=$.renameatx_np(-2,from,-2,to,0x14);say({code:done===0?0:$.__error()[0]});}
  }
}`;

const VOLUME = `function run(argv){ObjC.import('Foundation');const r=Ref();$.NSURL.fileURLWithPath(argv[0]).getResourceValueForKeyError(r,$.NSURLVolumeUUIDStringKey,null);const v=ObjC.unwrap(r[0]);return typeof v==='string'?v:''}`;
/** 文件夹所在磁盘自己的编号；拔下重插、重启都不变，设备号（dev）会变。磁盘本来就没有编号返回 null；没读成就抛错，不当成没有。 */
export async function volumeOf(folder, { run = execFile, platform = process.platform } = {}) {
  if (platform !== 'darwin') return null;
  const read = () => new Promise((resolve, reject) => run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', VOLUME, folder], { timeout: 10_000 }, (error, stdout) => error ? reject(error) : resolve(stdout.trim() || null)));
  return read().catch(read).catch(() => { throw fail('没读到这块磁盘的编号，没有动任何文件，请再试一次', { status: 503 }); });
}

/** 打开一个钉在 folder 上的改名进程。move 返回 0 或系统错误号；进程没了就抛错（sent 表示那一条发出去过，结果不明）。 */
// 写访达标签偶尔很慢（2026-12-26 机器忙时量到单次 10 秒）：等久一点，不然一次慢就把后面几百个文件全丢下。
export async function openMover(folder, { timeoutMs = 60_000 } = {}) {
  if (process.platform !== 'darwin') throw fail('文件整理只支持 macOS');
  const child = spawn('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SCRIPT], { cwd: folder, stdio: ['pipe', 'pipe', 'ignore'] });
  const gone = new Promise(resolve => { child.on('error', resolve); child.on('close', resolve); });
  let dead = false, waiting = null;
  const finish = value => { const resolve = waiting; waiting = null; resolve?.(value); };
  void gone.then(() => { dead = true; finish(null); });
  child.stdin.on('error', () => {});
  createInterface({ input: child.stdout }).on('line', line => { try { finish(JSON.parse(line)); } catch { child.kill('SIGKILL'); } });
  const answer = async () => {
    const reply = new Promise(resolve => { waiting = resolve; });
    if (dead) finish(null);
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    try { return await reply; } finally { clearTimeout(timer); }
  };
  const here = await answer();
  if (!here) throw fail('系统的改名工具没起来，没有动任何文件');
  const send = async message => {
    if (dead) throw fail('系统的改名工具中途停了，没有动');
    const reply = answer();
    child.stdin.write(JSON.stringify(message) + '\n');
    const value = await reply;
    if (!value) { await gone; throw fail('系统的改名工具中途停了', { sent: true }); }
    return value;
  };
  // 一次只发一条：回音里不带编号，同时发就分不清是谁的
  let turn = Promise.resolve();
  const queued = message => { const next = turn.then(() => send(message)); turn = next.catch(() => {}); return next; };
  return {
    here,
    async move(from, to) { return (await queued([from, to])).code; },
    // 访达标签：读；整份换成 list。都返回现在实际有的
    async tags(path) { return (await queued({ path })).tags; },
    async setTags(path, list) { return (await queued({ path, set: list, colors: TAG_COLORS })).tags; },
    async close() { child.stdin.end(); const timer = setTimeout(() => child.kill('SIGKILL'), 2000); await gone; clearTimeout(timer); },
  };
}

const REASON = { 1: '系统不让改这个文件，没有动', 2: '原文件不在了，没有动', 13: '系统不让改这个文件，没有动', 17: '那里已经有同名文件，没有动', 18: '那里是另一块磁盘，没有动',
  30: '这个磁盘是只读的，没有动', 45: '这个磁盘的格式做不到不覆盖地改名（常见于 ExFAT、FAT32），没有动', 62: '路径中间被换成了快捷方式，没有动', 63: '名字太长，没有动' };

/**
 * 挪一个文件。step 记着它的身份（ino、dev），fresh 时还要求大小和修改时间没变。
 * 返回挪过去的文件身份。没动成就抛错；抛错带 sent 表示结果不明，由调用方去现场找。
 */
export async function moveFile(mover, root, from, to, step, { fresh = false } = {}) {
  const before = await exists(join(root, from));
  if (!before?.isFile() || !same(before, step)) throw fail('原文件不在了，或者已经换成另一个文件，没有动');
  if (fresh && (before.size !== step.size || before.mtimeMs !== step.mtime)) throw fail('读取之后这个文件改过，没有动，重新读取再整理');
  const code = await mover.move(from, to);
  if (code !== 0) throw fail(REASON[code] || `没挪成（系统错误 ${code}），没有动`);
  // 从这里往后文件已经动过：再出什么错都算结果不明，不能当成没动
  const after = await exists(join(root, to)).catch(error => { throw fail(`挪完核对不了：${error.code || error.message}`, { sent: true }); });
  if (same(after, step)) return identityOf(after);
  if (!after) throw fail('挪完在新位置没找到', { sent: true });
  // 核对和改名之间，原名字刚好换成了别的程序新存的文件：放回去；原位又被占了就留在新位置，照实记下它的身份，还能撤销
  if (await mover.move(to, from) === 0) throw fail('动手时这个文件刚好被改存，已放回原处，没有动');
  return identityOf(after);
}

const lower = value => value.normalize('NFC').toLowerCase();
/** 文件现在在哪：'from' 原位、'to' 新位置、null 都不在。只改大小写时两个写法是同一个名字，要看目录里实际怎么写。 */
export async function locate(root, from, to, step) {
  const [a, b] = await Promise.all([exists(join(root, from)), exists(join(root, to))]);
  if (dirname(from) === dirname(to) && lower(basename(from)) === lower(basename(to)) && (same(a, step) || same(b, step)))
    return (await readdir(join(root, dirname(to)))).includes(basename(to)) ? 'to' : 'from';
  return same(a, step) ? 'from' : same(b, step) ? 'to' : null;
}

/** 加减一个文件的访达标签，别的标签不动。before 在动手前拿到真正会加、会减哪几个，先记账；没改成就抛错。 */
export async function retag(mover, root, path, step, { add = [], drop = [] }, before = async () => {}, { fresh = false } = {}) {
  const info = await exists(join(root, path));
  if (!same(info, step)) throw fail('文件换过了，标签没有动');
  if (fresh && (info.size !== step.size || info.mtimeMs !== step.mtime)) throw fail('出方案之后改过，标签没有动');
  const now = await mover.tags(path), added = add.filter(tag => !now.includes(tag)), dropped = drop.filter(tag => now.includes(tag));
  if (!added.length && !dropped.length) return;
  await before({ added, dropped });
  const want = [...now.filter(tag => !dropped.includes(tag)), ...added], got = await mover.setTags(path, want);
  if (got.length !== want.length || want.some(tag => !got.includes(tag))) throw fail('颜色标签没改成');
}

/** 归档用的子文件夹还是不是当初那一个：不能换成快捷方式、别的文件夹或 Git 项目。 */
export async function checkSubfolder(root, name, known) {
  const info = await exists(join(root, name));
  if (!info) throw fail(`文件夹「${name}」不在了，没有动`);
  if (!info.isDirectory() || !same(info, known)) throw fail(`文件夹「${name}」已经换成别的了，没有动`);
  if (await exists(join(root, name, '.git'))) throw fail(`文件夹「${name}」是 Git 项目，没有动`);
}
export async function createSubfolder(root, name) {
  try { await mkdir(join(root, name)); }
  catch (error) { throw fail(error.code === 'EEXIST' ? `「${name}」不在读取时的子文件夹里（可能是刚建的，或者是 Git 项目），没有动` : `建不了文件夹「${name}」：${error.code || error.message}`); }
  return identityOf(await lstat(join(root, name)));
}
/** 去掉自己建的空文件夹；换过的、里面有东西的都留着。 */
export async function dropEmptyFolder(path, known) {
  if (!same(await exists(path), known)) return false;
  return rmdir(path).then(() => true, () => false);
}
