// 文件整理用到的访达标签：名字、颜色，和改名之前的旧名字。
/** 访达标签，名字给用户在侧栏里看（#262）。磁盘瘦身按 clear 的名字认可以清的，按「保留」认不要列出来的分类文件夹（disk-slim docs/PRD.md 4.1），改名要两边一起改，访达里登记的名字也要改。 */
export const TAGS = { latest: '最新版', clear: '旧版重复可清理', shot: '截屏', chat: 'AI 聊天记录', unsure: '归类没把握' };
/** 系统的颜色号：1 灰、2 绿、3 紫、4 蓝、5 黄。 */
export const TAG_COLORS = { [TAGS.latest]: 2, [TAGS.clear]: 1, [TAGS.shot]: 4, [TAGS.chat]: 3, [TAGS.unsure]: 5 };
/** 2026-12-26 之前用的是访达自带的名字：标过的文件和整理记录里还有，读到就当成新名字。 */
const BEFORE = new Map([['绿色', TAGS.latest], ['灰色', TAGS.clear], ['蓝色', TAGS.shot], ['紫色', TAGS.chat], ['黄色', TAGS.unsure]]);
export const tagName = tag => BEFORE.get(tag) || tag;
export const KEEP_TAG = '保留';
