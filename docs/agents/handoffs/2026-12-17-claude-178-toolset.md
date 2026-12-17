# 2026-12-17 Claude：#178 数码世界改为小工具合集

- 输入状态：main `14589a4`；CURRENT 各节写入者均为「无」（12-13 交出）。
- 执行者 / 范围：Claude（会话 local_7bc97e7b，由 local_de31707f 发起）；#178。
- 授权：常浩 2026-12-17 原话（经发起会话原样转述）「先从数码世界开始，只保留最新定位的结构，变成工具集的概念，该藏起来的藏起来，该接进来的接进来。注意不要直接删除，涉及到后续跨项目迁移，别删掉有用文件。其中不做电商」；同日本会话补充「首页基本不改，就把原本第四个的项目空间改为磁盘清理。不要改我的首页形式」。

## 改了什么

| 范围 | 改动 |
|---|---|
| `src/pages.js` | 新增 `LAYOUT`（`"toolset"` / `"cockpit"`）、`TOOLSET_NAV`、`TOOLSET_HIDDEN`、`NAV_COCKPIT`、`visiblePages`；新页「提示词」`prompts`、「磁盘清理」`diskslim`（加在末尾）；`#scrolls` 旧链接工具集下落到提示词页 |
| `src/App.jsx` | 侧栏用 `NAV`；提示词页复用资产组件（只给 Prompt 页签）；磁盘清理页；搜索只列可见页面、只搜随手记 / 收藏 / 提示词；项目状态只在打开 `#projects` 时才读 |
| `src/HomeV16.jsx` | 版式不变；第 4 块换成磁盘清理；第 2 块「全部」和 A 键去提示词页 |
| `src/DiskSlim.jsx`、`src/disk-slim.css`、`server/disk-slim.mjs` | 磁盘瘦身只读状态 `GET /api/disk-slim` + `diskslim://` 入口 |
| `src/Assets.jsx`、`src/cockpit-ui.jsx` | 资产组件支持 `tabs` / `page`；提示词页不读 my-skills |
| 文档 | 产品定义 v3.0、数据拆分方案、v2.0 头部注明被取代、AGENTS 第 1 条、DECIDED 新增两行 |
| 测试 | 新增 `tests/disk-slim.test.mjs`；改 4 个原有测试：驾驶舱断言保留并显式按 `cockpit` 布局跑，另加工具集断言；样式顺序指纹换新（多一个 disk-slim.css） |

## 隐藏页面清单（代码、接口、数据都在，直接输入地址仍能打开）

项目空间 `#projects`、Agent `#agents`、规则 `#rules`、资产仓库 `#assets`（Prompt 改由 `#prompts` 呈现）、逆向工程 `#references`。世界总览没有隐藏：常浩补充要求首页不改，它仍是首页，只是不占侧栏，从左上角标志进入。

恢复：`src/pages.js` 的 `LAYOUT` 改成 `"cockpit"`；单页恢复把 id 从 `TOOLSET_HIDDEN` 删掉再加进 `TOOLSET_NAV`。

## 代你定（可撤回）

- 代你定：隐藏页直接输入地址仍能打开｜因为：迁移前常浩和别的会话可能还要查看，入口不在台面上已满足「藏起来」｜撤回：`resolveRoute` 里对 `isHidden(id)` 返回首页即可，一行｜证据：候选实例 `#projects` 等五页可打开、侧栏和搜索里没有。
- 代你定：首页第 2 块「全部」和 A 键改去提示词页｜因为：资产仓库已隐藏，原去处不在台面上；块本身的标题和内容按原话不变｜撤回：`HomeV16.jsx` 的 `assetsRoute` 改回 `"assets"`｜证据：候选实例点「全部」到 `#prompts`。
- 代你定：磁盘清理第 4 块不写「今天 +N」那行｜因为：磁盘空间没有「今天新增」的含义，硬写会误导｜撤回：给 `DiskModule` 传 `today`｜证据：改后首页截图。

## 环境问题（本 worktree）

`node_modules/node_modules` 是一个指回主目录 `node_modules` 的符号链接（12-12 建的，来源未知），第三方包按 Node 查找顺序先拿到它，打出来的包里有两份 React，页面白屏。本 worktree 已删掉这条链接（只删链接）。主目录没有这条链接；别的 worktree 若白屏先查这个。

## 名册建议（本次不改）

`digital-twin/projects.json:642` disk-slim 的 `category` 是「冻结」，但 disk-slim 主干 2026-12-02 以来 23 次提交，最近一次 12-13（`git log --since=2026-12-02 origin/main`）。建议改成在做的类别。改名册会让合并执行器的覆盖范围增加一个项目，按工程流程第 5 节「名册准入」要常浩回一次「合并」，所以本次只给建议。

## 收藏近期没有新增：查证结果

- 服务端：最后一次成功收藏是 2026-11-23 14:07（北京时间，`operations` 末条 `06:07:26Z`），之后收藏库文件 `data/collection/state.json` 没再写过（修改时间 11-23 14:18）；没有失败记录（成功的会记 `operations`，认证不过的请求在写入前就被拒、也不留痕，服务端不记请求日志）。
- 配对：服务端的插件配对还在（`extensionHash` 有值）。
- 代码：11-20 以后插件代码没改过；收藏服务只有 12-13 #174 加了一个只读编号接口，与剪藏无关（`git log -- browser-extension/collection server/collection.mjs`）。
- 候选实例上模拟插件请求：配对后能力查询 200、错配 403，剪藏接口工作正常。
- 读不到：Chrome 的数据目录被 macOS 权限挡住，看不到插件是否还启用、是否还存着配对码。
- 结论：**原因未知**。推断：是没有再用插件收藏，或 Chrome 里插件被停用 / 配对码丢失（依据：服务端没有任何新记录且接口正常；缺 Chrome 侧证据）。核对办法：在 Chrome 打开 `chrome://extensions` 看「数码世界·收藏」是否启用；在小红书详情页点一次收藏，看收藏页是否多一条。

## 验证

- `npm test`：1353 / 1353 通过（`npm run build` 之后跑）。
- `node tests/browser.mjs`：第 39 行 `.asset-card` 期望 6 个、实际 2 个，失败。在干净的 origin/main `14589a4` 上跑同一条也是 `2 !== 6`，原本就有，与本次无关（该测试 10-30 后没改，还按「全部 6 / Prompts 2」的旧资产页写；#93 改成三页签后没跟上）。本次未修，列为后续。
- 候选实例（工作区代码 + 真实数据目录的 APFS 克隆，5188 / MCP 5199）实测：侧栏只剩随手记、个人收藏、提示词、磁盘清理、设置；首页四块为个人收藏、资产仓库、随手记、磁盘清理；搜索只出提示词 / 随手记 / 收藏；隐藏五页直接输入地址可开；`#scrolls` 落到提示词页；浮动便签 `/?floatingNotes=1#/float` 正常；收藏插件配对 200、错配 403；个人说明 MCP 5199 能列出 5 个工具；`diskslim://panel/toggle?...` 用 `open -g` 能开关磁盘瘦身面板。
- 数据：随手记 31、提示词 8（归档 3）、收藏 29，候选实例上数量和内容摘要与改前一致（基线文件只存数量、时间和摘要，不存正文；仓库是公开的，改前改后截图和基线文件都放在仓库外：本机 `~/Library/Application Support/Claude/side-session-notes/local_de31707f-4e82-4a93-8eee-043be5f8228f/toolset-20261217/`）。
- 未验：桌面外壳里点「打开磁盘瘦身」（外壳对非本机地址走 `NSWorkspace.open`，代码未改；Claude 内置浏览器不转交自定义协议）；真实 Chrome 里的收藏插件（Chrome 数据目录被系统权限挡住）。

## 审查、合并、发布（2026-12-17）

- 改动过的原有测试 9 项：Codex 独立审查两次（`2fa11c0`、`7b6060d`）均全部通过，改动清单结论「可以合并」。
- ChatGPT 工程审查（审查链 `r1a2821e121810`，L2）三轮：第 1 轮拿不到 PR 差异，证据不足暂停；第 2 轮返修 1 个 P1、3 个 P2；第 3 轮对 `7b6060d` 通过。
  - DW178-P1-01：首页第 2 块点开 Design 等非 Prompt 资产会进提示词页。已改为只在首页打开详情，Prompt 仍去提示词页；首页内容按常浩原话不变。审查认可。
  - DW178-P2-02/03/04：状态文件读失败与缺失分开、可用大于总量判为读不懂、刷新只认最后一次。已修。
  - DW178-P2-01：桌面外壳实点。发布后已验，见下。
  - DW178-P3-01：`tests/browser.mjs` 基线失败，转 #180。
- 按策略合并为 `84540a9`（执行器记录 `m-20261217115723-253fd4`），#178 关闭。主目录已快进到 `84540a9`，93 处未提交改动未动。
- 发布 `wb-20261217-pr179`，12:02:47 切换。证据和回滚脚本在 `~/Library/Application Support/PersonalAIWorkbench/evidence/release-pr179-20261217/`：`rollback.sh` 切回 pr175；切换前数据快照 `data-before.tgz`，修订号 1390。
  - 前两次切换核实失败、已自动回滚，原因都在脚本：
    - 第一次：`verify.sh` / `api-check.sh` 里 `$变量` 紧挨全角标点，C.UTF-8 下报 unbound variable，已改成 `${变量}`。
    - 第二次：`GET /api/reverse/status` 500。它在切换前的旧版 pr175 上同样连续 500，判定改为「切换后不通过项不超出切换前」。
- 线上核对：
  - 首页 `index-DUvobw01.js` 200。
  - `/api/disk-slim` 200，读到 fresh：可用 15.6 GB，告急。
  - 随手记 31、Prompt 8（归档 3）、收藏 29，内容指纹切换前后一致。
  - 11 页回读截图（含隐藏页直接地址）。
  - 浮动便签 `/?floatingNotes=1#/float` 正常、无侧栏。
  - 个人说明 MCP 5179 列出 5 个工具。
  - 收藏剪藏接口无令牌、错令牌都是 403。
  - 桌面外壳里点「打开磁盘瘦身」：状态文件 `panelOpen` 由 false 变 true，面板打开；之后用 `open -g` 关回。
- 既有问题：`/api/reverse/status` 在 pr175 上已经 500（12-13 发布时还是 200），原因未查。逆向工程页在工具集下已隐藏。

## 下一步

- 常浩验收侧栏和首页第 4 块，回「验收」后登记 DECIDED 验收行。
- 数据拆分方案第 ②③④ 步，要常浩逐步确认。
- `/api/reverse/status` 500 另查。
- #180 修 `tests/browser.mjs`。
