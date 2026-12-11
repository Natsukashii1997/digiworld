// 学习成长（路线 v3 切片 5.4）：主库 learning 集合的纯函数。旧库没有 learning 时按空处理。
// 书只记学习状态（原件留在原处）；链接收藏删除写 deletedAt 进回收区；同一链接只收藏一次。
import { now } from "./store.js";

const EMPTY = { folders: [], books: [], links: [] };
export const learningOf = (state) => state.learning || EMPTY;
const withLearning = (state, learning) => ({ ...state, learning: { ...learningOf(state), ...learning } });

// 书的状态：按书架索引给出的 id 写入或更新一条记录（只存位置、文件名与状态）。
export function setBookStatus(state, book, status) {
  const books = learningOf(state).books;
  const previous = books.find(b => b.id === book.id);
  const record = { ...previous, id: book.id, root: book.root, path: book.path, name: book.name, status, updatedAt: now() };
  return withLearning(state, {
    books: books.some((b) => b.id === book.id)
      ? books.map((b) => (b.id === book.id ? record : b))
      : [...books, record],
  });
}
export const bookStatus = (state, id) => learningOf(state).books.find((b) => b.id === id)?.status || "";

// 阅读进度只来自用户输入；不推导学习状态，也不从文件大小/章节数估计完成率。
export function setBookProgress(state, book, {unit, value}) {
  if (unit === "percent") {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100)
      throw new Error("阅读百分比应为 0 到 100 的数值");
  } else if (unit === "chapter") {
    if (typeof value !== "string" || !value.trim() || value.length > 100 || /[\x00-\x1f\x7f]/.test(value))
      throw new Error("请填写 100 字以内、没有控制字符的阅读位置");
    value = value.trim();
  } else throw new Error("阅读进度单位无效");
  const books = learningOf(state).books, previous = books.find(b => b.id === book.id), at = now();
  const record = {...previous, id:book.id, root:book.root, path:book.path, name:book.name,
    progress:{unit,value,updatedAt:at}, updatedAt:at};
  return withLearning(state, {books:previous ? books.map(b => b.id === book.id ? record : b) : [...books,record]});
}
export const bookProgress = (state, id) => learningOf(state).books.find(b => b.id === id)?.progress;
