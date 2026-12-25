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

// ---- 名字是不是同一份东西 ----
const DATE = /20\d\d[-_.年]?\d{1,2}[-_.月]?\d{0,2}日?/g;
const NUMBER = /(?<![a-z\d])v\s?(\d+(?:\.\d+)*)|第([一二三四五六七八九十]|\d+)版/i;
const VERSION = /(?<![a-z\d])v\s?\d+(?:\.\d+)*|\d+(?:\.\d+)+|第(?:[一二三四五六七八九十]|\d+)版|优化版|修订版|终稿|定稿|最终版|完整版|版/gi;
const base = name => name.slice(0, name.length - extname(name).length).normalize('NFC').toLowerCase();
/** 去掉名字最末尾的副本标记：浏览器加的半角「(1)」、副本、copy，编号最多两位。别的括号是年份、月份、编号，留着 */
const uncopied = name => base(name).replace(/(?: ?\(\d{1,2}\)| ?副本(?: ?\d{1,2})?| copy(?: \d{1,2})?)+$/, '');
const EXPORT = /^(20\d\d-\d\d-\d\d .+)（截至 ?(\d{1,2})-(\d{1,2})）$/, RELEASE = /^(.*?)[\s_-]*(?:[(（](?:v\s?(\d+(?:\.\d+)*)|第([一二三四五六七八九十]|\d+)版)[)）]|(?<![a-z\d]|\d[\s_-]*)v\s?(\d+(?:\.\d+)*)|第([一二三四五六七八九十]|\d+)版)$/;
/** 名字去掉日期、副本标记、版本号，只剩字和数字 */
const plain = name => uncopied(name).replace(EXPORT, '$1').replace(DATE, '').replace(VERSION, '').replace(/[^\p{L}\p{N}]+/gu, '');
/** 名字里的日期。AI 聊天导出开头那个是导出的日子，同一段聊天隔天再导会变，不算 */
const dates = name => (/^20\d\d-\d\d-\d\d .+\.pdf$/i.test(name) ? '' : (base(name).match(DATE) || []).map(one => one.replace(/\D/g, '')).join());
const pairs = text => { const out = new Set(); for (let i = 0; i < text.length - 1; i++) out.add(text.slice(i, i + 2)); if (!out.size && text) out.add(text); return out; };
// 去掉日期、版本号之后还剩的编号：「落地页 1」「落地页 2」「第一场」「第二次」是并列的几份，不是新旧版本
const serial = text => (text.match(/\d+|第[一二三四五六七八九十]+/g) || []).join();
const CN = '一二三四五六七八九十';
/** 名字里写明的版本号，没写就是 null */
export function versionOf(name) {
  const found = base(name).replace(DATE, '').match(NUMBER);
  if (!found) return null;
  return found[1] ? found[1].split('.').map(Number) : [CN.includes(found[2]) ? CN.indexOf(found[2]) + 1 : Number(found[2])];
}
/** 名字拆成「前面一字不差的部分」和「末尾写明的新旧」：版本号，或聊天导出的「（截至 时-分）」。拆不出来就是 null，不猜 */
function edition(name) {
  const text = uncopied(name), chat = extname(name).toLowerCase() === '.pdf' && text.match(EXPORT), found = !chat && text.match(RELEASE);
  if (chat) return { head: chat[1], chat: true, order: [Number(chat[2]), Number(chat[3])] };
  if (!found?.[1]) return null;
  const number = found[2] || found[4], word = found[3] || found[5];
  return { head: found[1], chat: false, order: number ? number.split('.').map(Number) : [CN.includes(word) ? CN.indexOf(word) + 1 : Number(word)] };
}
const newer = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) - (b[i] || 0); return 0; };
const features = file => { const text = plain(file.name); return { ext: extname(file.name).toLowerCase(), text, pairs: pairs(text), serial: serial(text), edition: edition(file.name), dates: dates(file.name), version: versionOf(file.name) }; };
/** 可能是同一份东西的几版：编号一样，名字相近，而且是「同名」「一个包含另一个」或「都写了版本号」。「合同-张三」「合同-李四」不是。 */
function related(a, b) {
  if (a.ext !== b.ext || a.serial !== b.serial || !a.text || !b.text || (a.dates && b.dates && a.dates !== b.dates)) return false;
  if (a.text === b.text) return true;
  if (!a.text.includes(b.text) && !b.text.includes(a.text) && !(a.version && b.version)) return false;
  const [small, big] = a.pairs.size < b.pairs.size ? [a.pairs, b.pairs] : [b.pairs, a.pairs];
  let same = 0;
  for (const one of small) if (big.has(one)) same++;
  return same / small.size >= 0.6;
}
/** 名字上就写明了 old 比 fresh 旧：除了末尾的版本号（或聊天导出的截至时间）一字不差，而且它更小 */
const superseded = ({ edition: old }, { edition: fresh }) => Boolean(old && fresh && old.chat === fresh.chat && old.head === fresh.head && newer(fresh.order, old.order) > 0);

// ---- 内容重合多少 ----
// CLEAR：写明了是旧版的，有这么多内容新版里都有，才算可以清；SAME：重合到这么多，才算同一份东西
const SPAN = 8, ENOUGH = 200, MAX_TEXT = 4_000_000, CLEAR = 0.9, SAME = 0.45;
/** 去掉标点空白后每 8 个字取一个指纹，排好序。重复的都留着，按次数比；负号和小数点换成字留住，不然正负数、12.5 和 125 分不出来。 */
export function prints(text) {
  const flat = text.replace(/−/g, '-').replace(/(?<![\p{L}\p{N}])-(?=\d)/gu, '负').replace(/(\d)\.(?=\d)/g, '$1点').replace(/[^\p{L}\p{N}]+/gu, '');
  if (flat.length < SPAN || flat.length > MAX_TEXT) return new Uint32Array(0);
  const all = new Uint32Array(flat.length - SPAN + 1);
  for (let i = 0; i < all.length; i++) { let h = 2166136261; for (let j = i; j < i + SPAN; j++) h = Math.imul(h ^ flat.charCodeAt(j), 16777619); all[i] = h >>> 0; }
  return all.sort();
}
export function shared(a, b) {
  let i = 0, j = 0, n = 0;
  while (i < a.length && j < b.length) if (a[i] === b[j]) { n++; i++; j++; } else if (a[i] < b[j]) i++; else j++;
  return n;
}
/** 文字以外的东西（图片、样式、批注、公式、图表）old 有的 fresh 都有 */
const everyPart = (old, fresh) => [...old.parts].every(one => fresh.parts.has(one)) && Object.entries(old.counts).every(([key, n]) => (fresh.counts[key] || 0) >= n);

// 全文后面跟着批注的个数（链接不算）
const PDF_ALL = `ObjC.import('PDFKit');function run(){const d=$.PDFDocument.alloc.initWithData($.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile);if(d.isNil()||Number(d.pageCount)>300)return '';let n=0;for(let i=0;i<Number(d.pageCount);i++){const l=d.pageAtIndex(i).annotations;for(let j=0;j<Number(l.count);j++)if(!/Link|Widget/.test(ObjC.unwrap(l.objectAtIndex(j).type)||''))n++}const t=d.string;return (t.isNil()?'':ObjC.unwrap(t))+'\\u0000'+n}`;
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
// 这几种看不出里面的图片、批注少没少，内容再像也不标灰（一模一样的除外）
const OPAQUE = new Set([...RICH].filter(kind => kind !== '.docx'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
/** Word、Excel 里文字以外的东西：图片、批注、页眉页脚、脚注按内容认；图表、公式数个数 */
function officeParts(bytes) {
  let size = 0;
  const files = unzipSync(bytes, { filter: file => /\/media\/|\/embeddings\/|(comments|footnotes|endnotes|header|footer)\d*\.xml$|\/charts\/chart[^/]*\.xml$|^xl\/worksheets\/[^/]+\.xml$/i.test(file.name) && (size += file.originalSize) <= 100_000_000 });
  if (size > 100_000_000) return null;
  const parts = new Set(), counts = { chart: 0, formula: 0 };
  for (const [name, data] of Object.entries(files)) {
    if (/\/charts\//.test(name)) counts.chart++;
    else if (/worksheets\//.test(name)) counts.formula += (strFromU8(data).match(/<(?:\w+:)?f[ >/]/g) || []).length;
    else parts.add(/\.xml$/.test(name) ? strFromU8(data).replace(/<[^>]+>/g, '').replace(/\s+/g, '') : sha(data));
  }
  parts.delete('');
  return { parts, counts };
}
const NOTHING = { text: '', parts: new Set(), counts: {} };
/** 整份文件的文字，和文字以外有些什么，只用来在本机比对。读不出、太大、页数太多的文字为空，当作没法比。 */
export async function wholeFile(folder, file) {
  const kind = extname(file.name).toLowerCase();
  if (!COMPARABLE.has(kind) || file.away || file.size > RICH_LIMIT) return NOTHING;
  const bytes = await readSame(folder, { ...file, name: file.path ?? file.name }, RICH_LIMIT).catch(() => null);
  if (!bytes) return NOTHING;
  try {
    if (kind === '.pdf') {
      const [text, notes] = (await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', PDF_ALL], bytes, 60_000)).split('\0');
      // 图片总是单独的一段，它的说明不会被压缩，直接数得到
      return { text, parts: new Set(), counts: { note: Number(notes) || 0, image: (bytes.toString('latin1').match(/\/Subtype\s*\/Image\b/g) || []).length } };
    }
    if (kind === '.xlsx' || kind === '.docx') {
      const other = officeParts(bytes);
      return other ? { text: kind === '.xlsx' ? sheetText(bytes) : await run('/usr/bin/textutil', ['-stdin', '-stdout', '-format', 'docx', '-convert', 'txt'], bytes, 20_000), ...other } : NOTHING;
    }
    if (RICH.has(kind)) return { ...NOTHING, text: await run('/usr/bin/textutil', ['-stdin', '-stdout', '-format', kind.slice(1), '-convert', 'txt'], bytes, 20_000) };
    const text = headText(bytes);
    if (!kind.startsWith('.htm')) return { ...NOTHING, text };
    // 网页的内容常写在脚本里，所以脚本留着一起比；样式、内嵌图片和引用的文件单独认
    const inline = text.match(/data:[\w/+.-]+;base64,[\w+/=]+/g) || [], styles = [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>|\sstyle=("[^"]*"|'[^']*')/gi)].map(m => (m[1] ?? m[2]).replace(/\s+/g, '')), linked = [...text.matchAll(/\s(?:src|href)=["']?([^"'\s>]+)/gi)].map(m => m[1]).filter(one => !one.startsWith('data:'));
    return { text: text.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/data:[\w/+.-]+;base64,[\w+/=]+/g, ' ').replace(/<[^>]{0,2000}>/g, '\n'), parts: new Set([...inline.map(sha), ...styles, ...linked]), counts: { image: inline.length } };
  } catch { return NOTHING; }
}
async function fingerprint(folder, file) {
  const bytes = await readSame(folder, { ...file, name: file.path ?? file.name }, file.size).catch(() => null);
  return bytes && bytes.length === file.size ? createHash('sha256').update(bytes).digest('hex') : null;
}

const HASH_LIMIT = 512 * 1024 * 1024;
/**
 * 找出旧版和重复。fresh 是「下载」里散着的，filed 是已经归好类的（只拿来和 fresh 比，它们互相之间不比）。
 * 返回 Map：编号 → { mark, of, note }。mark：latest 最新版；clear 可以清；older 旧版但有新版里没有的内容，留着。
 * clear 只给两种：一模一样的；名字写明是旧版（一字不差、只有末尾的版本号更小，或同一段聊天导出得早）、九成以上内容新版都有，图片、样式、批注、公式也不少的。
 * 名字没写明的，内容再像也只标 older：换了位置、改了公式、对调了两个数，比文字看不出来。每组一定留一份，看不准的什么都不标。
 */
export async function findVersions({ folder, fresh, filed = [], signal, hash = fingerprint, whole = wholeFile, compare = 4, say }) {
  const all = [...fresh, ...filed], isFresh = new Set(fresh), marks = new Map(), stop = () => { if (signal?.aborted) throw new Error('已取消'); };
  // 一模一样的：大小相同才算指纹
  const bySize = Map.groupBy(all.filter(file => file.size > 0 && file.size <= HASH_LIMIT && !file.away), file => file.size), digest = new Map();
  for (const group of bySize.values()) if (group.length > 1 && group.some(file => isFresh.has(file))) for (const file of group) { stop(); digest.set(file, await hash(folder, file)); }
  const twin = (a, b) => Boolean(digest.get(a)) && digest.get(a) === digest.get(b);

  // 名字像的，读全文来比
  const known = new Map(all.map(file => [file, features(file)])), close = [];
  for (const a of fresh) if (COMPARABLE.has(known.get(a).ext)) for (const b of all)
    if (a !== b && !(isFresh.has(b) && a.id > b.id) && related(known.get(a), known.get(b)) && !twin(a, b)) close.push([a, b]);
  const need = [...new Set(close.flat())], read = new Map(), total = need.length;
  const next = async () => { for (let file = need.shift(); file; file = need.shift()) {
    stop();
    const { text, parts, counts } = await whole(folder, file);
    read.set(file, { prints: prints(text), chat: isChat(file.name, text), parts, counts });
    say?.(read.size, total);
  } };
  await Promise.all(Array.from({ length: compare }, next));
  const comparable = file => (read.get(file)?.prints.length || 0) >= ENOUGH;
  const inside = (a, b) => shared(read.get(a).prints, read.get(b).prints) / read.get(a).prints.length; // a 的内容有多少在 b 里
  /** old 留着没用了：名字写明是旧版，九成以上内容、全部图片和样式都在 kept 里 */
  const covered = (old, kept) => superseded(known.get(old), known.get(kept)) && (!known.get(old).edition.chat || (read.get(old).chat && read.get(kept).chat)) && !OPAQUE.has(known.get(old).ext) && kept.size >= old.size * CLEAR && everyPart(read.get(old), read.get(kept)) && inside(old, kept) >= CLEAR;

  const parent = new Map(all.map(file => [file, file])), root = file => { while (parent.get(file) !== file) file = parent.get(file); return file; };
  for (const list of Map.groupBy([...digest].filter(([, value]) => value), ([, value]) => value).values()) for (const [file] of list) parent.set(root(file), root(list[0][0]));
  for (const [a, b] of close) if (comparable(a) && comparable(b) && Math.max(inside(a, b), inside(b, a)) >= SAME) parent.set(root(a), root(b));

  for (const group of Map.groupBy(all, root).values()) {
    if (group.length < 2 || !group.some(file => isFresh.has(file))) continue;
    // 写了版本号的，只有最大的那个有资格当最新；剩下的看谁下载得晚
    const top = group.map(file => known.get(file).version).filter(Boolean).sort(newer).at(-1);
    const order = group.filter(file => !known.get(file).version || !newer(top, known.get(file).version)).sort((a, b) => b.born - a.born);
    // 最新的那份有几个一样的，就留已经归好类的、名字最干净的
    const best = list => [...list].sort((a, b) => isFresh.has(a) - isFresh.has(b) || a.name.length - b.name.length || a.born - b.born)[0];
    const latest = best(group.filter(file => file === order[0] || twin(file, order[0])));
    let versions = false;
    for (const file of group) if (file !== latest && (isFresh.has(file) || isFresh.has(latest))) {
      const kept = best(group.filter(one => one === file || twin(one, file)));
      if (kept !== file && isFresh.has(file)) { marks.set(file.id, { mark: 'clear', of: kept.id, note: `和「${kept.name}」一模一样` }); continue; }
      if (twin(file, latest) || !comparable(file) || !comparable(latest) || !related(known.get(file), known.get(latest))) continue;
      const lost = 1 - inside(file, latest);
      if (covered(file, latest)) marks.set(file.id, { mark: 'clear', of: latest.id, note: `内容${lost ? '基本' : ''}都在「${latest.name}」里了` });
      else if (lost <= 1 - SAME) marks.set(file.id, { mark: 'older', of: latest.id, note: `${lost < 0.01 ? '和' : `有 ${Math.round(100 * lost)}% 的内容`}「${latest.name}」${lost < 0.01 ? '有细小的差别' : '里没有'}，留着` });
      versions ||= marks.has(file.id);
    }
    if (versions) marks.set(latest.id, { mark: 'latest', note: '同一份东西里最新的' });
  }
  return marks;
}
