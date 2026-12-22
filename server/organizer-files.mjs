// AI 文件整理器（#199）碰文件的部分：哪些文件夹能整理、列哪些文件、读开头一段、移动和撤销。
// 原则：不删除、不覆盖、不进子文件夹；Git 项目、系统目录、隐藏文件、密钥类文件不列也不读。
import { execFile } from 'node:child_process';
import { link, lstat, mkdir, open, readdir, realpath, rename, rmdir, unlink } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, sep } from 'node:path';
import { maskSecrets } from './cockpit-read.mjs';

export const MAX_FILES = 200;
export const EXCERPT = 300;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const TEXT = new Set(['.txt', '.md', '.markdown', '.csv', '.tsv', '.log', '.srt', '.html', '.htm']);
const RICH = new Set(['.doc', '.docx', '.rtf', '.odt']);
const SECRET = /^(id_(rsa|dsa|ecdsa|ed25519)|credentials?|secrets?|known_hosts|authorized_keys)(\..*)?$|\.(pem|key|p12|pfx|p8|cer|crt|der|jks|keystore|kdbx?|keychain(-db)?|ovpn|mobileprovision|asc|gpg|env)$|\.env(\.|$)|password|passwd|密码|口令|助记词|私钥|recovery.?(key|code)|恢复(密钥|代码)/i;
const UNFINISHED = /\.(crdownload|part|partial|download|opdownload|aria2|tmp)$|^~\$/i;
const PACKAGE = /\.(app|bundle|framework|photoslibrary|musiclibrary|tvlibrary|xcodeproj|xcworkspace|playground|logicx|band|fcpbundle|imovielibrary|rtfd|pages|numbers|key)$/i;

const exists = path => lstat(path).then(info => info, error => { if (error.code === 'ENOENT') return null; throw error; });
export function explainAccess(error) {
  if (['EPERM', 'EACCES'].includes(error?.code)) return '系统没让数码世界访问这个文件夹。在系统设置 → 隐私与安全性 → 文件与文件夹里允许后再试。';
  if (error?.code === 'ENOENT') return '这个文件夹不在了，请重新选。';
  return error?.message || '读不了这个文件夹';
}

/** 能整理的文件夹：个人目录下的某个具体文件夹，或外接硬盘。返回真实路径。 */
export async function checkFolder(value, home) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.length > 1000 || value.includes('\0')) throw fail('请选一个文件夹');
  let folder, info;
  try { folder = await realpath(value); info = await lstat(folder); } catch (error) { throw fail(explainAccess(error)); }
  if (!info.isDirectory()) throw fail('选的不是文件夹');
  const base = await realpath(home), inside = root => folder.startsWith(root + sep);
  const external = folder.startsWith('/Volumes/');
  if (folder === base) throw fail('请选个人目录里的某个具体文件夹，比如「下载」');
  if (!inside(base) && !external) throw fail('系统目录不能整理，请选个人目录里的文件夹');
  if (inside(join(base, 'Library')) && !inside(join(base, 'Library/Mobile Documents')) || folder === join(base, 'Library')) throw fail('这是应用存数据的地方，不能整理');
  const segments = relative(external ? '/Volumes' : base, folder).split(sep);
  if (segments.some(part => part.startsWith('.'))) throw fail('隐藏文件夹不能整理');
  if (segments.some(part => PACKAGE.test(part))) throw fail('这是应用或资料库的内部，不能整理');
  // 往上一路看：任何一层有 .git，就当它在 Git 项目里
  for (let at = folder; at !== base && at !== '/' && at !== '/Volumes'; at = dirname(at))
    if (await exists(join(at, '.git'))) throw fail(`「${basename(at)}」是 Git 项目，不整理里面的文件`);
  return folder;
}

/** 列这一层的普通文件和可以归进去的子文件夹；跳过的只报数量，不报名字。 */
export async function listFolder(folder) {
  const files = [], folders = [], skipped = { hidden: 0, secret: 0, unfinished: 0, special: 0, over: 0 };
  let entries;
  try { entries = await readdir(folder, { withFileTypes: true }); } catch (error) { throw fail(explainAccess(error)); }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, 'zh'))) {
    const { name } = entry;
    if (name.startsWith('.')) { skipped.hidden++; continue; }
    const path = join(folder, name);
    if (entry.isDirectory()) {
      if (!PACKAGE.test(name) && !await exists(join(path, '.git'))) folders.push(name);
      continue;
    }
    if (!entry.isFile()) { skipped.special++; continue; }
    if (SECRET.test(name)) { skipped.secret++; continue; }
    if (UNFINISHED.test(name)) { skipped.unfinished++; continue; }
    if (files.length >= MAX_FILES) { skipped.over++; continue; }
    const info = await lstat(path);
    // 占位文件（还在 iCloud 没下载）：不为了读一段开头去触发下载
    files.push({ name, ino: info.ino, dev: info.dev, size: info.size, mtime: info.mtimeMs, away: info.size > 0 && info.blocks === 0 });
  }
  return { files, folders, skipped };
}

const run = (command, args, timeout) => new Promise(resolve =>
  execFile(command, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => resolve(error ? '' : stdout)));
const PDF_SCRIPT = `ObjC.import('PDFKit');function run(paths){return JSON.stringify(paths.map(p=>{const d=$.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(p));if(d.isNil())return '';const page=d.pageAtIndex(0);if(page.isNil())return '';const text=page.string;return text.isNil()?'':ObjC.unwrap(text).slice(0,2000)}))}`;
export const cleanExcerpt = text => {
  const flat = maskSecrets(String(text)).replace(/<[^>]{0,500}>/g, ' ').replace(/[\s\x00-\x1f\x7f\ufffd]+/g, ' ').trim();
  return [...flat].slice(0, EXCERPT).join('');
};

async function head(path) {
  const file = await open(path, 'r');
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(8192), 0, 8192, 0);
    const bytes = buffer.subarray(0, bytesRead);
    if (bytes.includes(0)) return '';
    const text = bytes.toString('utf8');
    // 老的中文文本常是 GBK
    return (text.match(/\ufffd/g) || []).length > 3 ? new TextDecoder('gb18030').decode(bytes) : text;
  } finally { await file.close(); }
}

/** 每个文件的开头一段（文本、Word、PDF 第一页）。读不出就空着，只发文件名。全部在本机完成。 */
export async function readExcerpts(folder, files, { platform = process.platform } = {}) {
  const out = new Map(), local = files.filter(file => !file.away), of = kinds => local.filter(file => kinds.has(extname(file.name).toLowerCase()));
  for (const file of of(TEXT)) out.set(file.name, cleanExcerpt(await head(join(folder, file.name)).catch(() => '')));
  if (platform === 'darwin') {
    const rich = of(RICH).filter(file => file.size < 30 * 1024 * 1024);
    for (let i = 0; i < rich.length; i += 4) await Promise.all(rich.slice(i, i + 4).map(async file =>
      out.set(file.name, cleanExcerpt((await run('/usr/bin/textutil', ['-convert', 'txt', '-stdout', join(folder, file.name)], 10_000)).slice(0, 4000)))));
    const pdf = of(new Set(['.pdf'])).filter(file => file.size < 100 * 1024 * 1024);
    if (pdf.length) {
      let texts = [];
      try { texts = JSON.parse(await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', PDF_SCRIPT, ...pdf.map(file => join(folder, file.name))], 45_000)); } catch { /* 读不出就只发文件名 */ }
      pdf.forEach((file, i) => out.set(file.name, cleanExcerpt(texts[i] || '')));
    }
  }
  return out;
}

/** 新名字、子文件夹名合不合规；返回问题，没问题返回 null。 */
export function segmentProblem(value, what) {
  if (typeof value !== 'string' || !value.trim()) return `${what}不能是空的`;
  if (value !== value.trim()) return `${what}前后不能有空格`;
  if (/[/:\\\x00-\x1f\x7f]/.test(value)) return `${what}里不能有 / : \\ 这些符号`;
  if (value.startsWith('.')) return `${what}不能以点开头`;
  if (Buffer.byteLength(value) > 240) return `${what}太长了`;
  return null;
}
export function nameProblem(name, original) {
  const problem = segmentProblem(name, '文件名');
  if (problem) return problem;
  if (extname(name).toLowerCase() !== extname(original).toLowerCase()) return `要保留原来的扩展名 ${extname(original) || '（没有扩展名）'}`;
  return null;
}
export const folderProblem = folder => folder === '' ? null : segmentProblem(folder, '文件夹名') || (PACKAGE.test(folder) ? '文件夹名不能用应用的扩展名' : null);

const key = (folder, name) => `${folder}/${name}`.normalize('NFC').toLowerCase();
export const samePlace = (a, b) => key(...a) === key(...b);
/** 撞名就在后面加序号。taken 是已经占用的位置。 */
export function freeName(folder, name, taken) {
  const ext = extname(name), stem = name.slice(0, name.length - ext.length);
  for (let n = 1, out = name; ; n++, out = `${stem} ${n}${ext}`) if (!taken.has(key(folder, out))) { taken.add(key(folder, out)); return out; }
}
export const placeKey = key;

/** 挪一个文件：先硬链接到新位置（已有同名就失败，绝不覆盖），核对是同一个文件，再去掉旧名字。 */
export async function moveFile(from, to, { ino, dev }, { resume = false } = {}) {
  const same = info => info?.isFile() && info.ino === ino && info.dev === dev;
  if (!same(await exists(from))) throw fail('原文件不在了，或者已经换成另一个文件');
  const there = await exists(to);
  if (there && !same(there)) throw fail('那里已经有同名文件，没有动');
  // 只改大小写：不分大小写的磁盘上两个写法是同一个名字，直接改
  if (there && dirname(from) === dirname(to) && samePlace(['', basename(from)], ['', basename(to)])) return rename(from, to);
  if (there) { // 同一个文件有两个名字：只有接着上次没做完的一步时才去掉旧的
    if (!resume) throw fail('那里已经有同名文件，没有动');
    return unlink(from);
  }
  try { await link(from, to); }
  catch (error) {
    if (error.code === 'EEXIST') throw fail('那里已经有同名文件，没有动');
    if (['ENOTSUP', 'EXDEV', 'EMLINK'].includes(error.code)) throw fail('这个磁盘做不到不覆盖地改名，没有动');
    throw fail(['EPERM', 'EACCES'].includes(error.code) ? '系统不让改这个文件，没有动' : `没挪成：${error.code || error.message}`);
  }
  // 走到这里两个名字指向同一个文件；旧名字这时若被换成了别的文件，就不去碰它
  if (same(await exists(from)) && same(await exists(to))) await unlink(from);
}

export async function ensureFolder(path) {
  try { await mkdir(path); return true; }
  catch (error) {
    if (error.code !== 'EEXIST') throw fail(`建不了文件夹：${error.code || error.message}`);
    if (!(await lstat(path)).isDirectory()) throw fail('已经有同名文件，建不了文件夹');
    if (await exists(join(path, '.git'))) throw fail('目标文件夹是 Git 项目，没有动');
    return false;
  }
}
/** 撤销后去掉自己建的空文件夹；里面有东西就留着。 */
export const dropEmptyFolder = path => rmdir(path).then(() => true, () => false);
