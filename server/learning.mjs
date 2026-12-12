// 学习成长书架（路线 v3 切片 5.4，产品定义 v1.2 §4.8，问题共识基线 D35）：
// - 书架文件夹登记在主库 learning.folders；在数码世界添加、移除文件夹和读取单本元数据的接口已下线（2026-11-20 回 410），实现已删（#165）；
// - 索引只读：只取 PDF/EPUB 的文件名、大小、修改时间，不打开、不复制、不写入原件；不跟随符号链接，不进隐藏目录。
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { LEARNING_LIMITS } from "./schema.mjs";

const BOOK_EXTENSIONS = [".pdf", ".epub"];
const MAX_DEPTH = 6,
  MAX_ENTRIES = 20000;
const CONTROL = /[\x00-\x1f\x7f]/;

export const bookId = (root, path) =>
  "b" + createHash("sha256").update(`${root}\0${path}`).digest("hex").slice(0, 40);
const isBook = (name) => BOOK_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext));

// 只读遍历：readdir + lstat，不打开任何文件。
async function indexFolder(folder) {
  let info;
  try {
    info = await lstat(folder.path);
  } catch {
    return { status: "missing", books: [], truncated: false };
  }
  if (info.isSymbolicLink() || !info.isDirectory()) return { status: "unsafe", books: [], truncated: false };
  const books = [];
  let seen = 0,
    truncated = false,
    unreadable = false;
  async function walk(dir, rel, depth) {
    let names;
    try {
      names = (await readdir(dir)).sort();
    } catch {
      unreadable = true;
      return;
    }
    for (const name of names) {
      if (++seen > MAX_ENTRIES || books.length >= LEARNING_LIMITS.books) {
        truncated = true;
        return;
      }
      if (name.startsWith(".") || CONTROL.test(name)) continue;
      const path = join(dir, name),
        relPath = rel ? `${rel}/${name}` : name;
      let entry;
      try {
        entry = await lstat(path);
      } catch {
        continue;
      }
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (depth < MAX_DEPTH) await walk(path, relPath, depth + 1);
        else truncated = true;
      } else if (entry.isFile() && isBook(name) && name.length <= LEARNING_LIMITS.name) {
        books.push({
          id: bookId(folder.path, relPath),
          folderId: folder.id,
          root: folder.path,
          path: relPath,
          name,
          size: entry.size,
          modifiedAt: entry.mtime.toISOString(),
        });
      }
    }
  }
  await walk(folder.path, "", 0);
  return { status: unreadable && !books.length ? "unreadable" : "ok", books, truncated };
}

export function createLearning(repository) {
  return {
    async shelf() {
      const folders = (await repository.read())?.learning?.folders || [];
      const results = [];
      for (const folder of folders) results.push([folder, await indexFolder(folder)]);
      return {
        folders: results.map(([f, r]) => ({ id: f.id, path: f.path, status: r.status, truncated: r.truncated })),
        books: results.flatMap(([, r]) => r.books),
      };
    },
  };
}
