# 数码世界 · 逐页 UI 优化交接包（给 Antigravity）

整理日期：2026-12-17。代码基线：`main` 上的 `9f7cf99`（线上正式版 `wb-20261217-pr179`）。

**你的任务**：逐页优化下面列出的界面，让它们更好看、更好用。按本文约束办事。

**截图说明**：截图全部用演示数据生成，不含真实用户内容。个人收藏卡片的封面图是空白占位，真实环境里是帖子封面。

## 1. 产品现在是什么

数码世界是常浩本机运行的「小工具合集」（[产品定义 v3.0](../../product/2026-12-17-产品定义-v3.0-小工具合集.md)）。

- **台面上的页面**：随手记、个人收藏、提示词、磁盘清理、设置，加首页「世界总览」。
- **隐藏的页面**：项目空间、Agent、规则、资产仓库、逆向工程。这些页只是从导航、首页和搜索里拿掉了，代码、接口、数据都还在，**不在本次优化范围**。
- **视觉风格**：深色、像素数码宠物主题（暴龙机、液晶屏、数码蛋），橙色是主操作色，青色是强调色。沿用这套风格；要换整体风格见第 4 节第 3 条。

## 2. 要优化的界面（逐页）

每页都有截图：一张 1440×900 首屏，一张整页长图（文件名带 `-full`），都在 `shots/` 里。

| # | 界面 | 地址 | 主要代码 | 主要样式 | 已定、不能随意改的 |
|---|---|---|---|---|---|
| 0 | 全局外壳：侧栏、顶栏、搜索入口 | 所有页 | `src/App.jsx`（侧栏、主区、`SearchPalette`） | `src/base.css`、`src/ui-v14.css`、`src/styles.css`（受保护，见第 4 节） | 侧栏只放四个工具加设置，顺序和分组见 `src/pages.js` 的 `TOOLSET_NAV`（DECIDED 12-17） |
| 1 | 世界总览（首页） | `#home` | `src/HomeV16.jsx`、`src/HomeOverviewContent.jsx`、`src/DiskSlim.jsx`（第 4 块）、`src/pixel.jsx`、`src/PartnerScreen.jsx` | `src/home-v16.css`、`src/partner-lcd.css`、`src/disk-slim.css` | **版式锁定**：四块的位置、编号、走线不变（1 个人收藏、2 资产仓库、3 随手记、4 磁盘清理），中间暴龙机和「记一笔」不变（DECIDED 12-17，常浩原话「首页基本不改……不要改我的首页形式」） |
| 2 | 随手记 | `#notes` | `src/NotesV16.jsx`、`src/NoteEditor.jsx`、`src/NoteActions.jsx`、`src/HatchPanel.jsx` | `src/notes-v16.css`、`src/notes-types.css`、`src/hatch.css` | 待办行距约 27px、勾选点击区 44×28（DECIDED 11-20）；孵化面板只剩「孵成资产」「归档」（11-20）；便签上「炼入焚决」按钮不动（11-20） |
| 3 | 个人收藏 | `#learning` | `src/Collection.jsx`、`src/collection/app/**` | `src/collection.css` | 无登记项；卡片画布式自由摆放是现有交互，不改成列表 |
| 4 | 提示词 | `#prompts` | `src/Assets.jsx`（复用资产仓库组件，只给 Prompt 页签）、`src/App.jsx` 路由 | `src/styles.css`（资产卡墙，受保护）、`src/assets-v2.css`、`src/assets-quick-copy.css` | 卡片标题 20px / 字重 800、荧光笔下划（DECIDED 11-25）；改 `Assets.jsx` 会同时影响隐藏的资产仓库页，要保证 `#assets` 不坏 |
| 5 | 提示词详情抽屉 | 在提示词页点卡片 | `src/Assets.jsx` 的 `AssetDetail` | `src/assets-detail.css` | 弹窗和抽屉的动效时长、曲线（DECIDED 11-25 动效语言，见 `docs/design/motion.md`） |
| 6 | 磁盘清理 | `#diskslim` | `src/DiskSlim.jsx` | `src/disk-slim.css` | 12-17 新页，还没验收；只读状态加「打开磁盘瘦身」入口，不加清理功能 |
| 7 | 设置 | `#settings` | `src/SettingsV16.jsx`、`src/StoragePanel.jsx`、`src/CapabilitySettings.jsx` | `src/settings-v16.css`、`src/capability-ui-core.css` | 自检 6 行、没有「资产交付目标」（DECIDED 11-20）；备份文案与统计口径（11-21） |
| 8 | 搜索面板 | 任意页按 ⌘K | `src/App.jsx` 的 `SearchPalette` | `src/styles.css` | 只搜随手记、收藏、提示词，只列可见页面（12-17） |
| 9 | 浮动便签小窗 | `/?floatingNotes=1#/float` | `src/FloatingNotes.jsx` | `src/floating-notes.css`、`src/notes-v16.css` | 真实窗口 368×600，由驿窗（另一个仓库 postpane）托管，窗口尺寸不归本仓库；头部「钉住」「收起」各 36 宽、紧挨（DECIDED 11-20） |

截图对照：

- 首页：`shots/home.png`
- 随手记：`shots/notes.png`
- 个人收藏：`shots/learning.png`
- 提示词：`shots/prompts.png`
- 提示词详情：`shots/prompt-detail.png`
- 磁盘清理：`shots/diskslim.png`
- 设置：`shots/settings.png`
- 搜索：`shots/search.png`
- 浮动便签：`shots/float-notes.png`

## 3. 已定内容（锁定）怎么判断

- 登记表在 `docs/DECIDED.md`，上表只摘了与这些页面相关的行，动手前先完整读一遍。
- 没登记但常浩在对话、PR 里定过的也算锁定。拿不准的，一律按锁定处理。
- 本次常浩点名「逐页 UI 优化」，**可以直接做**的是：不换风格前提下的圆角、间距、字号、明暗、线条、对比度微调。
- **要先单独问常浩**的是：改布局、改导航、改交互、改配色、改文案语气、去掉已有动效。每处写清改哪里、为什么、改前改后截图，等他选了再做。

## 4. 硬约束

1. **只做电脑版**。按 1440×900 设计，1280 宽要完整显示，再窄就横向滚动，不重排。不加窄屏断点、移动端样式、汉堡菜单、底栏、抽屉导航、触屏手势。旧的响应式代码不删、不扩、不修。
2. **令牌**。颜色、字号、圆角只用 `src/tokens.css` 里的变量，新组件用「v18 正式档」：字阶 12 / 13 / 14 / 16 / 20 / 28，圆角 `--r-1` 6px、`--r-2` 10px，浮层阴影 `--shadow-float`（见 `docs/design/ui-v18/README.md`）。`tests/design-tokens.test.mjs` 会拦字面值。
   - `src/tokens.css`、`src/styles.css`（资产卡墙）、`src/partner-lcd.css`（像素调色板）是受保护文件，不要随手改。
3. **换风格先出三版预览**。如果某页需要新的视觉方向（不只是微调），先在同一个 HTML 里做三种明显不同的方案给常浩选，他没选不落代码。
4. **样式加载顺序**由 `src/style-order.js` 决定，`tests/style-order.test.mjs` 有指纹。新增或调整 css 要先确认层叠没问题，再按报错提示更新指纹。
5. **动效**按 `docs/design/motion.md`：四档时长 80 / 160 / 240 / 420ms，四种曲线；必须支持减少动效。
6. **不碰的东西**：
   - 隐藏页（`#projects`、`#agents`、`#rules`、`#assets`、`#references`）不改，但改到共用组件时要保证它们不坏。
   - 不删任何文件。
   - 不改数据格式和服务端接口（`server/`）。
   - 不改 `src/pages.js` 的导航结构。

## 5. 在哪里改、怎么跑

- **不要在主目录改**：`~/Documents/ChatGPT/个人/work/digiworld` 里有常浩自己没提交的改动。新开一个 git worktree 或分支来改，分支名例如 `antigravity/ui-<页面>`。
- **安装和构建**：`npm install`，然后 `npm run build`。
- **用演示数据看页面**：`node docs/ui-handoff/2026-12-17-antigravity/tools/demo-shots.mjs <输出目录>`。它起一个临时实例，灌入演示便签、演示收藏和假的磁盘状态，逐页截图后退出。
- **开发时边改边看**：`npm run dev`（Vite）。它连不到演示数据，要看数据完整的页面用上面的截图脚本。
- **不要连**正式实例 `http://127.0.0.1:5178`，不要读 `~/Library/Application Support/PersonalAIWorkbench/data`，那是常浩的真实数据。

## 6. 每页改完怎么交

1. 先 `npm run build`，再 `npm test`，必须全部通过（交付时贴通过条数）。`tests/browser.mjs` 不在 `npm test` 里，单独跑原本就失败（见 #180），不用管。
2. 用截图脚本重新截图，交出改前改后对照：首屏和整页各一张，1440 宽和 1280 宽都看。不能有横向溢出，控制台不能有报错。
3. 一页（或一组相关改动）开一个 PR，正文写：改了什么、为什么、对照截图、有没有碰到第 3 节要问常浩的事。
4. 不自己合并、不发布。合并和发布由常浩或 Claude 会话按仓库流程做（`AGENTS.md`、agent-kit《工程流程》）。改了原有测试要单独说明，会另找模型审查。

## 7. 参考材料

- 产品定义：`docs/product/2026-12-17-产品定义-v3.0-小工具合集.md`
- 已定内容：`docs/DECIDED.md`
- 设计档案：`docs/design/`（`ui-v18/README.md` 正式档令牌、`motion.md` 动效、`floating-notes/` 浮动便签）
- 项目规则入口：`AGENTS.md`
