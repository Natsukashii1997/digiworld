// AI 文件整理器（#199）只读的部分：哪些文件夹能整理、列哪些文件、读开头一段、名字合不合规。动文件的在 organizer-move.mjs。
// 原则：不进子文件夹；Git 项目、系统目录、隐藏文件、密钥类文件不列也不读。
import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, sep } from 'node:path';
import { maskSecrets } from './cockpit-read.mjs';
import { exists, identityOf, same } from './organizer-move.mjs';

export const MAX_FILES = 200;
export const EXCERPT = 300;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
export const TEXT = new Set(['.txt', '.md', '.markdown', '.csv', '.tsv', '.log', '.srt', '.html', '.htm']);
export const RICH = new Set(['.doc', '.docx', '.rtf', '.odt']);
const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.webp', '.heic', '.bmp', '.tiff']);
// 名字像密钥、密码的：不列、不读、不发，只报数量。宁可多跳过几个。
const SECRET = new RegExp([
  String.raw`^(id_(rsa|dsa|ecdsa|ed25519)|known_hosts|authorized_keys|kubeconfig|netrc|htpasswd)(\..*)?$`,
  String.raw`\.(pem|key|ppk|p12|pfx|p8|p7b|pkcs12|cer|crt|der|jks|jwk|jceks|keystore|keytab|kdbx?|agilekeychain|1pux|keychain(-db)?|ovpn|mobileprovision|asc|gpg|pgp|age|wallet|env)$|\.env(\.|$)`,
  String.raw`(api|app|access|secret|private|ssh|gpg|pgp|rsa|aws|encryption|decryption|master|recovery|backup|signing|session|auth|bearer|service[ _.-]?account)[ _.-]?(keys?|tokens?|codes?)(?![a-z])`,
  String.raw`secret(?!ar)|credential|passw(or)?d|passphrase|passcode|mnemonic|seed[ _.-]?phrase|(^|[^a-z])(tokens?|pwd|otp|2fa|totp)([^a-z]|$)`,
  String.raw`(^(keys?|sessions?|auth|cookies?|wallet)|[ _.-](keys?|cookies))( ?\(\d+\)| \d+| ?副本| copy)*\.(txt|json|csv|xlsx?|xml|ya?ml|dat|db|sqlite)$|(^|[^a-z])jwt([^a-z]|$)`,
  String.raw`service[ _.-]?account|adminsdk|^env\.|\.(tfvars|tfstate)(\.|$)|^(bitwarden|1password|lastpass|keepass|dashlane|enpass|nordpass|proton[ _-]?pass|roboform).*\.(csv|json|xlsx?|xml|txt|html|zip)$`,
  '密码|密钥|秘钥|密匙|私钥|公私钥|口令|令牌|助记词|验证码|恢复(密钥|代码|码)|备用(代码|码)|(访问|登录|身份)凭[证据]|账号信息',
].join('|'), 'i');
export const looksSecret = name => SECRET.test(name);
const UNFINISHED = /\.(crdownload|part|partial|download|opdownload|aria2|tmp)$|^~\$/i;
const PACKAGE = /\.(app|bundle|framework|photoslibrary|musiclibrary|tvlibrary|xcodeproj|xcworkspace|playground|logicx|band|fcpbundle|imovielibrary|rtfd|pages|numbers|key)$/i;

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
  // 往上一路看到根：任何一层有 .git，就当它在 Git 项目里（个人目录本身也算）
  for (let at = folder; ; at = dirname(at)) {
    if (await exists(join(at, '.git'))) throw fail(`「${basename(at) || at}」是 Git 项目，不整理里面的文件`);
    if (at === dirname(at)) return folder;
  }
}
export const CHANGED = '这个文件夹已经换成另一个了，请重新读取';
/** 还是不是当初那个文件夹：路径没变样、没换成别的、没变成 Git 项目。发给 AI、执行、撤销之前都要过一遍。 */
export async function recheckFolder(folder, known, home, changed = CHANGED) {
  if (await checkFolder(folder, home) !== folder || !same(await exists(folder), known)) throw fail(changed, 409);
}

/** 列这一层的普通文件和可以归进去的子文件夹；跳过的只报数量，不报名字。 */
export async function listFolder(folder, { max = MAX_FILES } = {}) {
  const files = [], folders = [], folderIds = Object.create(null), skipped = { hidden: 0, secret: 0, unfinished: 0, special: 0, over: 0 };
  let entries, root;
  try { root = identityOf(await lstat(folder)); entries = await readdir(folder, { withFileTypes: true }); } catch (error) { throw fail(explainAccess(error)); }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, 'zh'))) {
    const { name } = entry;
    if (name.startsWith('.')) { skipped.hidden++; continue; }
    const path = join(folder, name);
    if (entry.isDirectory()) {
      if (looksSecret(name)) { skipped.secret++; continue; }
      const info = await exists(path);
      if (info?.isDirectory() && !PACKAGE.test(name) && !await exists(join(path, '.git'))) { folders.push(name); folderIds[name] = identityOf(info); }
      continue;
    }
    if (!entry.isFile()) { skipped.special++; continue; }
    if (looksSecret(name)) { skipped.secret++; continue; }
    if (UNFINISHED.test(name)) { skipped.unfinished++; continue; }
    if (files.length >= max) { skipped.over++; continue; }
    const info = await exists(path);
    if (!info?.isFile()) { skipped.special++; continue; }
    // 占位文件（还在 iCloud 没下载）：不为了读一段开头去触发下载
    files.push({ name, ino: info.ino, dev: info.dev, size: info.size, mtime: info.mtimeMs, born: info.birthtimeMs, away: info.size > 0 && info.blocks === 0 });
  }
  return { root, files, folders, folderIds, skipped };
}

export const run = (command, args, input, timeout) => new Promise(resolve => {
  const child = execFile(command, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => resolve(error ? '' : stdout));
  child.stdin.on('error', () => {}); // 对方没读完就退出：按读不出处理
  child.stdin.end(input);
});
const PDF_SCRIPT = `ObjC.import('PDFKit');function run(){const d=$.PDFDocument.alloc.initWithData($.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile);if(d.isNil())return '';const p=d.pageAtIndex(0);if(p.isNil())return '';const t=p.string;return t.isNil()?'':ObjC.unwrap(t).slice(0,4000)}`;
export const cleanExcerpt = text => {
  const flat = maskSecrets(String(text)).replace(/<[^>]{0,500}>/g, ' ').replace(/[\s\x00-\x1f\x7f\ufffd]+/g, ' ').trim();
  return [...flat].slice(0, EXCERPT).join('');
};

// 只读列出来的那一个文件：不跟随快捷方式，打开后再核对身份。换成别的就读不出，不会读到所选文件夹外面。
export async function readSame(folder, file, limit) {
  const handle = await open(join(folder, file.name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    if (!info.isFile() || !same(info, file)) throw fail('文件换过了');
    const bytes = Buffer.alloc(Math.min(info.size, limit));
    let at = 0;
    while (at < bytes.length) { const { bytesRead } = await handle.read(bytes, at, bytes.length - at, at); if (!bytesRead) break; at += bytesRead; }
    return bytes.subarray(0, at);
  } finally { await handle.close(); }
}
export function headText(bytes) {
  if (bytes.includes(0)) return '';
  const text = bytes.toString('utf8');
  // 老的中文文本常是 GBK
  return (text.match(/\ufffd/g) || []).length > 3 ? new TextDecoder('gb18030').decode(bytes) : text;
}

// 图片里的字用系统自带的识字读，图片不离开这台电脑
const OCR_SCRIPT = `ObjC.import('Foundation');ObjC.import('Vision');function run(){const d=$.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile,q=$.VNRecognizeTextRequest.alloc.init;q.recognitionLevel=0;q.recognitionLanguages=$(['zh-Hans','zh-Hant','en-US']);q.usesLanguageCorrection=true;const h=$.VNImageRequestHandler.alloc.initWithDataOptions(d,$.NSDictionary.dictionary);if(!h.performRequestsError($([q]),null))return '';const o=[],r=q.results;for(let i=0;i<Number(r.count);i++){const c=r.objectAtIndex(i).topCandidates(1).firstObject;if(c&&!c.isNil())o.push(ObjC.unwrap(c.string))}return o.join('\\n').slice(0,2000)}`;
export const RICH_LIMIT = 30 * 1024 * 1024;
const READ_BUDGET = 45_000;
/** 每个文件的开头一段（文本、Word、PDF 第一页；images 打开时还有图片里的字）。onText 拿到的是没截短、没打码的原文，只在本机用。读不出就空着，只发文件名。全部在本机完成，内容从已核对的文件里读出来再交给系统工具。 */
export async function readExcerpts(folder, files, { platform = process.platform, images = false, budget = READ_BUDGET, signal, onText } = {}) {
  const out = new Map(), local = files.filter(file => !file.away), kind = file => extname(file.name).toLowerCase(), until = Date.now() + budget;
  for (const file of local) if (TEXT.has(kind(file))) out.set(file.name, cleanExcerpt(headText(await readSame(folder, file, 8192).catch(() => Buffer.alloc(0)))));
  if (platform !== 'darwin') return out;
  const heavy = local.filter(file => (RICH.has(kind(file)) || kind(file) === '.pdf' || images && IMAGE.has(kind(file))) && file.size <= RICH_LIMIT);
  const next = async () => {
    for (let file = heavy.shift(); file && Date.now() < until && !signal?.aborted; file = heavy.shift()) {
      const bytes = await readSame(folder, file, RICH_LIMIT).catch(() => null);
      if (!bytes) continue;
      const text = kind(file) === '.pdf' ? await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', PDF_SCRIPT], bytes, 10_000)
        : IMAGE.has(kind(file)) ? await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', OCR_SCRIPT], bytes, 15_000)
        : await run('/usr/bin/textutil', ['-stdin', '-stdout', '-format', kind(file).slice(1), '-convert', 'txt'], bytes, 10_000);
      onText?.(file, text);
      out.set(file.name, cleanExcerpt(text.slice(0, 4000)));
    }
  };
  await Promise.all([next(), next(), next(), next()]);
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
  if (name === original) return null; // 没改名：原来就叫这个，怎么写的都行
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
