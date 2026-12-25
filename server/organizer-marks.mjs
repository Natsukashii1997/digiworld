// 「下载」里不用问 AI 就能认出来的几样（#253）：截屏、和 AI 聊天导出的、旧版和重复。
// 全部在本机比对，内容不外发；只读不写。旧版的判断宁可漏、不可错：灰色意味着会被清掉。
import { createHash } from 'node:crypto';
import { extname } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { headText, readSame, RICH, RICH_LIMIT, run, TEXT } from './organizer-files.mjs';

/** 访达自带的颜色标签，侧栏里现成就有。磁盘瘦身按「灰色」认可以清的，按「保留」认不要列出来的分类文件夹（disk-slim docs/PRD.md 4.1），改名要两边一起改。 */
export const TAGS = { latest: '绿色', clear: '灰色', shot: '蓝色', chat: '紫色', unsure: '黄色' };
export const KEEP_TAG = '保留';

const MEDIA = new Set(['.png', '.jpg', '.jpeg', '.heic', '.gif', '.webp', '.tiff', '.pdf', '.mp4', '.mov']);
export const isShot = name => /^(iShot[_ ]|截屏|录屏|屏幕快照|屏幕录制|Screenshot |Screen Recording |CleanShot )/i.test(name) && MEDIA.has(extname(name).toLowerCase());
/** 从 ChatGPT、Claude 网页导出的 PDF：第一页带着对话的网址或时间戳。text 是第一页原文，换行可能断在网址中间。 */
export const isChat = (name, text) => extname(name).toLowerCase() === '.pdf' && /ChatGPT·20\d\d-\d\d-\d\d|chatgpt\.com\/c\/|claude\.ai\/chat\//.test(text.replace(/\s+/g, ''));

// ---- 名字像不像同一份东西 ----
const DATE = /20\d\d[-_.年]?\d{1,2}[-_.月]?\d{0,2}日?/g, COPY = /[(（]\d+[)）]|（截至[^）]*）| ?副本| copy/gi;
const NUMBER = /v\s?(\d+(?:\.\d+)*)|第([一二三四五六七八九十]|\d+)版/i;
const VERSION = /v?\d+(?:\.\d+)+|v\d+|第(?:[一二三四五六七八九十]|\d+)[版次轮]|优化版|修订版|终稿|定稿|最终版|完整版|版/gi;
const base = name => name.slice(0, name.length - extname(name).length).toLowerCase();
const plain = name => base(name).replace(DATE, '').replace(COPY, '').replace(VERSION, '');
const pairs = name => { const text = plain(name).replace(/[^\p{L}\p{N}]+/gu, ''), out = new Set(); for (let i = 0; i < text.length - 1; i++) out.add(text.slice(i, i + 2)); if (!out.size && text) out.add(text); return out; };
// 去掉日期、版本号之后还剩的编号：「落地页 1」「落地页 2」「第一场」「第二场」是并列的几份，不是新旧版本
const serial = name => (plain(name).match(/\d+|第[一二三四五六七八九十]+[^版次轮]/g) || []).join();
const CN = '一二三四五六七八九十';
/** 名字里写明的版本号，没写就是 null */
export function versionOf(name) {
  const found = base(name).replace(DATE, '').match(NUMBER);
  if (!found) return null;
  return found[1] ? found[1].split('.').map(Number) : [CN.includes(found[2]) ? CN.indexOf(found[2]) + 1 : Number(found[2])];
}
const newer = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) - (b[i] || 0); return 0; };
const features = name => ({ ext: extname(name).toLowerCase(), pairs: pairs(name), serial: serial(name) });
function alike(a, b) {
  if (a.ext !== b.ext || a.serial && b.serial && a.serial !== b.serial) return false;
  const [small, big] = a.pairs.size < b.pairs.size ? [a.pairs, b.pairs] : [b.pairs, a.pairs];
  let shared = 0;
  for (const one of small) if (big.has(one)) shared++;
  return small.size > 0 && shared / small.size >= 0.6;
}

// ---- 内容重合多少 ----
// CLEAR：旧版有这么多内容新版里都有，才算可以清；SAME：重合到这么多，才算同一份东西
const SPAN = 8, ENOUGH = 200, MAX_TEXT = 4_000_000, CLEAR = 0.9, SAME = 0.45;
/** 去掉标点空白后每 8 个字取一个指纹，排好序去重。 */
export function prints(text) {
  const flat = text.replace(/[^\p{L}\p{N}]+/gu, '');
  if (flat.length < SPAN || flat.length > MAX_TEXT) return new Uint32Array(0);
  const all = new Uint32Array(flat.length - SPAN + 1);
  for (let i = 0; i < all.length; i++) { let h = 2166136261; for (let j = i; j < i + SPAN; j++) h = Math.imul(h ^ flat.charCodeAt(j), 16777619); all[i] = h >>> 0; }
  all.sort();
  let n = 0;
  for (let i = 0; i < all.length; i++) if (!i || all[i] !== all[i - 1]) all[n++] = all[i];
  return all.slice(0, n);
}
export function shared(a, b) {
  let i = 0, j = 0, n = 0;
  while (i < a.length && j < b.length) if (a[i] === b[j]) { n++; i++; j++; } else if (a[i] < b[j]) i++; else j++;
  return n;
}

const PDF_ALL = `ObjC.import('PDFKit');function run(){const d=$.PDFDocument.alloc.initWithData($.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile);if(d.isNil()||Number(d.pageCount)>300)return '';const t=d.string;return t.isNil()?'':ObjC.unwrap(t)}`;
const decode = text => text.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi, (_, e) => e[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, parseInt(e.slice(e[1].toLowerCase() === 'x' ? 2 : 1), e[1].toLowerCase() === 'x' ? 16 : 10) || 32)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()]);
/** 表格里所有格子的文字和数字；共用字符串换成原文，不拿编号去比。 */
export function sheetText(bytes) {
  let size = 0;
  const files = unzipSync(bytes, { filter: file => /^xl\/(sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(file.name) && (size += file.originalSize) <= 60_000_000 });
  if (size > 60_000_000) return '';
  const cells = xml => [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?t>/g)].map(m => decode(m[1])).join('');
  const strings = files['xl/sharedStrings.xml'] ? [...strFromU8(files['xl/sharedStrings.xml']).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map(m => cells(m[1])) : [];
  const out = [];
  for (const name of Object.keys(files).filter(one => one !== 'xl/sharedStrings.xml').sort())
    for (const [, attributes, inner] of strFromU8(files[name]).matchAll(/<(?:\w+:)?c(\s[^>]*[^/])?>([\s\S]*?)<\/(?:\w+:)?c>/g)) {
      const value = inner.match(/<(?:\w+:)?v>([^<]*)<\/(?:\w+:)?v>/)?.[1];
      out.push(/\st="s"/.test(attributes || '') ? strings[Number(value)] ?? '' : value === undefined ? cells(inner) : decode(value));
    }
  return out.join('\n');
}
const COMPARABLE = new Set([...TEXT, ...RICH, '.pdf', '.xlsx']);
/** 整份文件的文字，只用来在本机比对。读不出、太大、页数太多的返回空，当作没法比。 */
export async function fullText(folder, file) {
  const kind = extname(file.name).toLowerCase();
  if (!COMPARABLE.has(kind) || file.away || file.size > RICH_LIMIT) return '';
  const bytes = await readSame(folder, { ...file, name: file.path ?? file.name }, RICH_LIMIT).catch(() => null);
  if (!bytes) return '';
  try {
    if (kind === '.pdf') return await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', PDF_ALL], bytes, 20_000);
    if (kind === '.xlsx') return sheetText(bytes);
    if (RICH.has(kind)) return await run('/usr/bin/textutil', ['-stdin', '-stdout', '-format', kind.slice(1), '-convert', 'txt'], bytes, 20_000);
    const text = headText(bytes);
    // 网页的内容常写在脚本里，所以脚本留着一起比；样式和内嵌图片去掉
    return kind.startsWith('.htm') ? text.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/data:[\w/+.-]+;base64,[\w+/=]+/g, ' ').replace(/<[^>]{0,2000}>/g, ' ') : text;
  } catch { return ''; }
}
async function fingerprint(folder, file) {
  const bytes = await readSame(folder, { ...file, name: file.path ?? file.name }, file.size).catch(() => null);
  return bytes && bytes.length === file.size ? createHash('sha256').update(bytes).digest('hex') : null;
}

const HASH_LIMIT = 512 * 1024 * 1024;
/**
 * 找出旧版和重复。fresh 是「下载」里散着的，filed 是已经归好类的（只拿来和 fresh 比，它们互相之间不比）。
 * 返回 Map：编号 → { mark, of, note }。mark：latest 最新版；clear 可以清；older 旧版但有新版里没有的内容，留着。
 * 每组一定留一份不标 clear；看不准、读不出的什么都不标。
 */
export async function findVersions({ folder, fresh, filed = [], signal, hash = fingerprint, text = fullText, compare = 4, say }) {
  const all = [...fresh, ...filed], isFresh = new Set(fresh), marks = new Map(), stop = () => { if (signal?.aborted) throw new Error('已取消'); };
  // 一模一样的：大小相同才算指纹
  const bySize = Map.groupBy(all.filter(file => file.size > 0 && file.size <= HASH_LIMIT && !file.away), file => file.size), digest = new Map();
  for (const group of bySize.values()) if (group.length > 1 && group.some(file => isFresh.has(file))) for (const file of group) { stop(); digest.set(file, await hash(folder, file)); }
  const twin = (a, b) => Boolean(digest.get(a)) && digest.get(a) === digest.get(b);

  // 名字像的，读全文来比
  const known = new Map(all.map(file => [file, features(file.name)])), close = [];
  for (const a of fresh) if (COMPARABLE.has(known.get(a).ext)) for (const b of all)
    if (a !== b && !(isFresh.has(b) && a.id > b.id) && alike(known.get(a), known.get(b)) && !twin(a, b)) close.push([a, b]);
  const need = [...new Set(close.flat())], read = new Map();
  let done = 0;
  const next = async () => { for (let file = need.shift(); file; file = need.shift()) { stop(); read.set(file, prints(await text(folder, file))); say?.(++done, done + need.length); } };
  await Promise.all(Array.from({ length: compare }, next));
  const comparable = file => (read.get(file)?.length || 0) >= ENOUGH;
  const inside = (a, b) => shared(read.get(a), read.get(b)) / read.get(a).length; // a 的内容有多少在 b 里

  const parent = new Map(all.map(file => [file, file])), root = file => { while (parent.get(file) !== file) file = parent.get(file); return file; };
  for (const list of Map.groupBy([...digest].filter(([, value]) => value), ([, value]) => value).values()) for (const [file] of list) parent.set(root(file), root(list[0][0]));
  for (const [a, b] of close) if (comparable(a) && comparable(b) && Math.max(inside(a, b), inside(b, a)) >= SAME) parent.set(root(a), root(b));

  for (const group of Map.groupBy(all, root).values()) {
    if (group.length < 2 || !group.some(file => isFresh.has(file))) continue;
    const numbers = group.map(file => versionOf(file.name)), numbered = numbers.every(Boolean);
    const order = group.map((file, i) => ({ file, number: numbers[i] })).sort((a, b) => (numbered && newer(b.number, a.number)) || b.file.born - a.file.born);
    // 最新的那份有几个一样的，就留已经归好类的、名字最干净的
    const best = list => [...list].sort((a, b) => isFresh.has(a) - isFresh.has(b) || a.name.length - b.name.length || a.born - b.born)[0];
    const latest = best(group.filter(file => file === order[0].file || twin(file, order[0].file)));
    const others = group.filter(file => file !== latest);
    for (const file of others) {
      const copies = group.filter(one => one !== file && twin(one, file));
      if (twin(file, latest)) marks.set(file.id, { mark: 'clear', of: latest.id, note: `和「${latest.name}」一模一样` });
      else if (comparable(file) && comparable(latest) && inside(file, latest) >= CLEAR) marks.set(file.id, { mark: 'clear', of: latest.id, note: `内容基本都在「${latest.name}」里了` });
      else if (copies.length && best([file, ...copies]) !== file) { const kept = best([file, ...copies]); marks.set(file.id, { mark: 'clear', of: kept.id, note: `和「${kept.name}」一模一样` }); }
      else if (comparable(file) && comparable(latest)) { const lost = Math.round(100 * (1 - inside(file, latest))); if (lost <= 100 * (1 - SAME)) marks.set(file.id, { mark: 'older', of: latest.id, note: `有 ${lost}% 的内容「${latest.name}」里没有，留着` }); }
    }
    if (others.some(file => !twin(file, latest) && marks.has(file.id))) marks.set(latest.id, { mark: 'latest', note: '同一份东西里最新的' });
  }
  return marks;
}
