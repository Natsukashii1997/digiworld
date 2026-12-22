# 本项目 Agent 入口

适用范围：此目录及其子目录。Codex 与 Claude 使用同一份源码和状态，不建立各自独立的“最新版”。本文件只补充项目规则，不覆盖更高优先级指令或用户当轮授权。

## 每次接手

1. 先读 [CURRENT.md](CURRENT.md)：核对状态编号、当前写入者、最新交接和唯一下一步，不凭聊天记忆继续。
2. 读 [COLLABORATION.md](COLLABORATION.md)：执行共享目录的认领、并发避让、变更核对与交接规则。
3. 首次接手读 [项目交接说明](PROJECT-HANDOFF-CLAUDE-2026-09-28.md)，之后只读当前任务涉及的切片契约和证据。历史交接不是实时状态。

## 持续约束

- 产品是常浩的**小工具合集**（[产品定义 v3.0](docs/product/2026-12-17-产品定义-v3.0-小工具合集.md)，2026-12-17，取代 2026-11-07 的[信息驾驶舱 v2.0](docs/product/2026-11-07-产品定义-v2.0-信息驾驶舱.md)）：台面上只有随手记、个人收藏、提示词、磁盘清理和设置，另有 12-17 选定的五个新工具在侧栏「新工具」组：AI 划词助手 12-18 做进数码世界桌面应用（划词翻译、译文替换，Apple 翻译本机完成；`#selection` 页显示桌面应用报来的状态和用法，#190），超级剪贴板 12-21 做进桌面应用（菜单栏图标点开小窗、复制历史只存本机，#195），其余三个 12-22 一起接入（#199，[PRD](docs/product/2026-12-22-三个新工具-PRD.md)）：万物悬浮窗在桌面应用里开（系统录屏接口，画面只在内存里），设计灵感采集器用本机浏览器量公开网页、存进 Design 资产，AI 文件整理器由 Claude 或 Codex 出方案、确认后程序执行、可撤销；项目空间、Agent、规则、资产仓库、逆向工程隐藏不删（一处配置 `src/pages.js` 的 `LAYOUT` 可恢复），代码、接口、数据都保留，以后可能迁往 Personal AI OS。不做电商收藏。v2.0 的权限约束继续有效：项目、自建 Skill、Agent 只读，只有 Prompt、普通规则模板、工作流/设计素材、随手记等自有数据可写；不写真实 Agent 配置与正式指令，不生产 Skill，不改造成另一个聊天工作台或执行器。
- 当前视觉是“数码世界”UI v4（2026-09-28 用户决定并全权委托 Claude 实现，见 `PRD.md` §10.5）。设计令牌在 `src/tokens.css`（UI v18 阶段 1 起唯一定义处，基础件在 `src/components.jsx` 与 `src/base.css`），像素素材在 `src/pixel.jsx`，页头文案在 `src/pages.js`。`UI-ROLLBACK.md` 与数码 v1/线稿版只作历史参考。动效按 [动效语言](docs/design/motion.md) 的状态矩阵和令牌做（#127）。功能任务不顺带改视觉；控件至少 44px、窄屏无溢出、outline 焦点等可访问性约束由浏览器回归脚本守护。
- 工作台保存资产及关联；项目 Current、Obsidian 正文、Agent 原生配置各有事实源，不静默复制出第二套权威。
- 保留固定版本、来源追溯、revision 冲突、权限和目录身份校验、预览确认、写后回读、未知结果先查询及恢复留痕。不能以“简化”为由移除这些业务语义。
- 代码协作不授权读取真实 Vault、凭据、Agent 私人会话，或写真实 Agent 配置、知识库、外部账户。测试使用合成资料及隔离适配器；临时 data 目录本身不能隔离真实扫描。
- 保留用户和另一 Agent 的未提交变化。Git 根可能位于上级目录；不对上级仓库批量 add、clean、reset、stash，不自动提交或推送。
- 文件修改、自动测试、运行服务采用、真实使用、用户验收分别报告；不以版本号、页面存在或测试数量代替总体完成。

## 运行

先构建再测，全部验证命令见 [README「验证」](README.md#验证)。

```sh
npm run build && npm test                 # 全量测试（CI 同样先构建再测）
git config core.hooksPath scripts/hooks   # 装提交、推送前的必经检查（每个克隆、每台电脑各一次；不用 --no-verify 绕过）；钩子只转发到 agent-kit 共用实现，本机先在 agent-kit 跑 node tools/install.mjs --apply；推送前只跑不读 dist/ 的快测试，跳过清单在 scripts/hooks.json
```

## AI 接入

按全局规则 P-13（2026-11-07）。本节与 `GET /api/ai-access`（`server/ai-access.mjs`）内容一致，改 AI 功能时两处一起改。

**本应用现在调用在线 AI 的只有「AI 文件整理器」**（2026-12-22，#199）：唯一出口是 `server/ai-runner.mjs`，走本机 Claude Code 或桌面版 Codex 命令行，用本机登录的订阅，调用时不给任何工具；选定的那家不能用就报错，不自动换另一家。

历史：2026-11-20（#111）起下面功能清单里逆向等五项，启动与写入接口都已下线（下线表见 `server/retired-writes.mjs`，直接请求回 410），清单留作追溯。2026-12-18 起登记「AI 划词助手」（#183 立项、#190 做进数码世界）：数码世界桌面应用调用 macOS 自带的 Apple 翻译在本机完成，仍不调用在线 AI、不联网；状态由桌面应用经页面消息 `dwNative` 报给 `#selection` 页，服务端不读；设置页自检列表因此加了「AI 接入」一行，点「查看」看这张清单。原盘点见 [2026-11-07 交接](docs/agents/handoffs/2026-11-07-claude-ai-access-batch1.md)。

**执行方**（文件整理器用前两个，官方 API 两行现在没有功能调用；状态以接口为准；CLI 只查是否安装，登录和额度未检查；Key 只显示配置状态，不读钥匙串）：

| 执行方 | 接入方式 | 说明 |
|---|---|---|
| Claude Code | 本机 CLI | 命令 `claude`，本机登录的订阅 |
| Codex | 本机 CLI | 桌面版内置 Codex（`ChatGPT.app` 里的 codex app-server），找不到就报错，不改用其他版本 |
| Claude（官方 API） | 官方 API | `claude-haiku-4-5-20251001`，Key 存 macOS 钥匙串 |
| OpenAI（官方 API） | 官方 API | `gpt-6.1-sol`，Key 存 macOS 钥匙串 |

**默认执行方**：设置 → AI 接入里一键切换 Claude Code / Codex（没设过是 Claude Code），存在数据目录 `ai-settings.json`，接口 `POST /api/ai-settings`；文件整理器跟随它。逆向的 `reverseSettings.executor` 只是历史设置。

**功能清单**：

| 功能 | 执行方 | 接入方式 | 读哪些数据 | 产出写到哪里 | 去留 |
|---|---|---|---|---|---|
| AI 文件整理器（改名、归档方案） | 跟随默认（Claude、Codex 都支持）；选定的那家不能用就报错，不自动换另一家；在设置 → AI 接入切换 | 本机 CLI，用本机登录的订阅；调用时不给任何工具：不能读文件、跑命令或联网查东西 | 你选的那一个文件夹里、发送前列给你看的文件：文件名、大小、日期，以及文本、Word、PDF 开头最多 300 字（疑似密钥打码）；另有这个文件夹和已有子文件夹的名字；不进子文件夹，跳过隐藏文件、密钥类文件和 Git 项目 | AI 只出方案；确认后由程序改名和归档，不删除、不覆盖，可以撤销；记录存数据目录 `organizer/`，会进完整备份；每份方案和每次整理写明执行方、接入方式、模型和时间 | 在用（#199） |
| AI 划词助手（划词翻译、译文替换） | Apple 翻译（macOS 自带，本机），固定，不可切换（PRD v2 只用它）；要 macOS 26+ 并下载语言包；划词开关在数码世界桌面应用菜单栏图标、#selection 页 | 数码世界桌面应用（`desktop/app-shell`）调用系统 Translation 框架；取字与替换用系统辅助功能，读不到时点了图标才模拟一次「拷贝」（#193）；不调用在线 AI、不联网 | 常浩拖选或双击选中的文字（先经辅助功能读取、不经剪贴板，只留在内存，点了图标才翻译；辅助功能读不到的应用（如微信），点了图标才对原应用发一次「拷贝」取字，取完把剪贴板按原样还原（你自己复制了新内容不覆盖），这类应用只给复制、不给替换；替换时只读选区位置和原位置那一小段核对，不读整个输入框） | 不保存文字和译文；结果只显示在小窗；「替换」先核对原输入框和选区，优先辅助功能直接写回，明确没写进去才临时借用剪贴板（只在本机）粘贴，输入框接收后、剪贴板没被别人改过才还原（还原内容同样只在本机）；小窗按 12-22 定稿隐藏引擎字样，#selection 页与本表写明「Apple 翻译（本机）」 | 在用（[PRD v2](docs/product/2026-12-18-AI划词助手-PRD-v2.md)） |
| 逆向工程 · AI 逆推 | 跟随默认（Claude、Codex 都支持） | 本机 CLI | 授权的目标路径、REA 只读取证、已有摘要 | 工作台私有运行目录 → 逆向记录；每条运行记执行方 | 已下线（#111；回执通道保留，产出改道见 I-DW-8） |
| 读书摘要 / 划线 / 问答 | 单独指定：仅支持官方 API（Claude Haiku 4.5 / OpenAI gpt-6.1-sol），因为要按价格白名单逐次预留费用 | 官方 API | 登记书的有界正文 | 私有结果文件；操作日志记提供方、模型、用量、费用 | 已下线（#111） |
| 夜巡 v1 | 仅支持 Claude：预算控制只核实过 Claude 官方 CLI | 本机 CLI + 官方 API Key | 项目内登记的只读文件 | 工作台输出目录 | 已下线（#111） |
| 夜巡 v2 | 每个槽位 Claude / Codex | 本机 CLI（生产未接适配器） | 项目 worktree | 夜间分支与晨报 | 已下线（#111） |
| 知识整理任务包 | 仅支持 Codex：任务包按 Codex 原生环境编写 | 应用不调用，本人在 Codex 里跑后导入 | 选中的知识源资料 | 导入为候选，不写回 Vault | 已下线（#111） |

接力包只生成文本，由本人贴给 Agent，不算 AI 产出。视频转写（本机 SenseVoice，失败改用 macOS 系统识别）和图片文字识别（macOS Vision）是本机模型，不外发，不属于可切换执行方。

**对外开放**：

| 接口 | 对谁 | 能读 | 能写 | 在哪关 |
|---|---|---|---|---|
| 个人说明 MCP（HTTP，仅 127.0.0.1:5179） | 本机已注册的 Codex、Claude Code、Hermes、OpenClaw | `read_profile`、`search_knowledge`、`read_note` | `propose_profile_change`（只进待采纳）、`reverse_report`（回执只进待过目） | 环境变量 `WORKBENCH_MCP_PORT=off` 后重启 |
| 收藏集 MCP（stdio） | 本人注册了它的 Agent | `search_saved_notes`、`read_saved_note` | 无 | 在对应 Agent 里注销 |

**数据对象**（只读，不进切换）：本机会话（接力用）、Skill 使用统计、MCP 使用统计、Agent 发现与清单、MCP 注册自检、超级剪贴板（数码世界桌面应用读系统剪贴板，历史只存在本机外壳自己的库，服务端不读、不进完整备份；不调用 AI、不联网，#195）、万物悬浮窗（数码世界桌面应用读选中的窗口、区域或图片的画面，只在内存里显示，不保存、不联网、不调用 AI，#199）、设计灵感采集器（用本机浏览器打开贴进来的公开网址，量出配色、字体、间距，点保存才写进 Design 资产；不调用 AI，#199）、AI HOT 资讯、驾驶舱 Agent 页与规则页（`GET /api/cockpit/agents`、`/api/cockpit/rules`，只读本机 Agent 配置摘要与规则来源，#74）、项目关系页（`GET /api/projects-space/relations`，只读名册 type / relations、各项目 AGENTS.md 对底座的引用、Skill 使用统计与近 30 天提交，#78）、资产仓库 Skill 页（`GET /api/my-skills`，只读 my-skills 的 links.tsv、各 SKILL.md 头部与 git 提交日期，以及 agent-kit 的 skill-usage.jsonl 调用记录（只记 Claude 端）；不写 my-skills，#93）。

Agent 配置、模型配置、Skill 启停、迁移、挂载修复、交付目标改的是外部 Agent 的文件，不属于本节；写接口已在 #111 封口（v2.0 D-A）。

## Agent skills

开发流程用 Matt Pocock skills（`~/.agents/skills/`）：大活走 `to-spec` → `to-tickets` → `implement` / `tdd` → `code-review` → PR；小改（一张 issue、一天内做完）跳过 `to-spec`。Claude 用 `/技能名`，Codex 用 `$技能名`；这几个技能只在点名时加载，不会自动触发。

### Issue tracker

需求、规格与任务用本仓库 GitHub Issues。见 `docs/agents/issue-tracker.md`。

### Triage labels

五个默认分流标签。见 `docs/agents/triage-labels.md`。

### Domain docs

single-context：根目录 `GLOSSARY.md` 与 `docs/adr/`，用到时再建。见 `docs/agents/domain.md`。

改动怎么走、分支怎么起名、交接写在哪、怎么合并：见 `/Users/nat/Documents/ChatGPT/个人/work/agent-kit/工程流程.md`。

## 每次结束

按 `COLLABORATION.md` 保存可追溯交接，更新唯一的 `CURRENT.md`，回读确认后释放认领。聊天答复不能代替项目状态更新；未收到另一 Agent 的读回确认，不能声称它已接手。
