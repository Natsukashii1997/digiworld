# Claude：#181 侧栏占位与 #185 AI 划词助手接入，合并并发布（2026-12-18）

时间：开工 2026-12-18 11:50，收尾 13:10（北京时间）

## 结果

- PR #182（#181 侧栏五个新工具占位）：ChatGPT 第 1 轮返修（划词助手占位页仍写「还没立项」，与已定稿 PRD 冲突），第 2 轮通过；合并执行器 squash 合并 `6323cdf`，发布 `wb-20261217-pr182`。
- PR #186（#185 AI 划词助手接入）：Codex 审测试改动两次不通过后补齐；ChatGPT 第 1 轮返修 4 项 P1、6 项 P2，第 2 轮通过（未决 P0 0、P1 0）；合并执行器 squash 合并 `d56f682`，发布 `wb-20261218-pr186`，回滚目标 `wb-20261217-pr182`。
- 线上回读：两次发布切换前后接口不通过项均为空、数据条数与指纹一致、页面控制台错误 0；#186 另核 `/api/selection-assistant` 与 `/api/ai-access` 说法一致（本机 Easydict 未安装：state=missing、installed=false、callsAi=false）。证据：`~/Library/Application Support/PersonalAIWorkbench/evidence/release-pr182-20261217/`、`release-pr186-20261218/`。

## #185 做了什么

- `GET /api/selection-assistant`（`server/selection-assistant.mjs`）：只读 Easydict 安装位置、Info.plist 的版本与 bundle id、`pgrep -x Easydict`；只有 bundle id 为 `com.izual.Easydict` 才算已安装，核实不了记 unknown；只在正式入口配置 `discovery.selection`，测试服务报 unconfigured。
- 设置「AI 接入」的 Easydict 探测与划词页共用注入入口（`selectionProbe`），未配置时返回未知，不读宿主机。
- `#selection` 页：状态、「试一下」（`easydict://query`）、安装说明、三个场景怎么点（附位置示意图）、「点一下才查」需关「启用主窗口」并开「点击划词查询图标时才查询（需隐藏主窗口）」、两项系统权限入口、外发与留存说明。
- AI 接入登记：`server/ai-access.mjs`、AGENTS.md、设置抽屉（`src/AiAccessPanel.jsx`）三处一致，有测试交叉校验。
- PRD 与产品定义更正了按源码核对出的事实（点击查询条件、OCR 与 Apple 离线条件、诊断截图留存）。

## 审查非阻断意见的处理

- #182 第 2 轮：产品定义第 81 行历史候选清单有歧义 → 已在 #186 改（注明划词已定为 Easydict）。
- #186 第 2 轮两条文案建议未改：①目录无权限时「找到 <路径>」改为「无法核实该路径」；②有道回退「截图会发出去」细化为「触发回退时」。两条现文案都偏保守（不会让人低估外发），改动需再走一轮审查，留到下次动这页时顺手改。

## 未做 / 待办

- Easydict 已安装（常浩 12-18 回「装 Easydict」；13:27 `brew install --cask easydict`，2.28.1，Developer ID 已公证；cask 落后于 GitHub 2.30.0，应用自带自动更新）。已 `defaults write com.izual.Easydict EZConfiguration_kClickQueryKey -bool true`；`EZConfiguration_kHideMainWindowKey` 未写、取默认 true（即「启用主窗口」关）。撤回：`defaults delete com.izual.Easydict EZConfiguration_kClickQueryKey`，卸载 `brew uninstall --cask easydict`。线上回读：`/api/selection-assistant` 为 installed、2.28.1、running，设置行「[✓] AI 接入」。翻译服务保持 Easydict 默认未改。PRD 验收 A1–A3（真机划词、使用译文替换、截图翻译）未做；A4、A5 由测试、合成数据截图与线上回读覆盖，待常浩看过。
- 装好后要做：常浩本人授予辅助功能、屏幕录制；在 Easydict 设置里关「启用主窗口」、开「点击划词查询图标时才查询（需隐藏主窗口）」，选默认翻译服务。

测试：#186 合并前 `npm run build && npm test` 1368 项，1366 通过，2 项为高负载超时（单独重跑通过）；CI 1368 项 0 失败。
本轮新坑：无（全量测试在机器负载 25–43 时出现 12 秒超时类随机失败，单独重跑通过；已有现象，未新增登记）。

## 追加：#187 替换按钮更正与路线变更（12-18 下午）

- 常浩实测「使用译文替换我没看到」。按 Easydict 2.28.1 源码查明：替换图标只在划词时识别到输入框才出现，无文字，紧挨链接图标右边（右侧还可能有 Markdown 切换、添加到 Anki）。页面原写法是我的错。
- PR #188：ChatGPT 第 1 轮返修 1 项 P1（「最后一个」不准）、1 项 P2，第 2 轮通过；合并执行器 squash 合并 `be5fd2b`，发布 `wb-20261218-pr188`（回滚目标 pr186），切换前后接口不通过项均为空、数据条数与指纹一致、控制台错误 0、线上页回读新文案。证据：`~/Library/Application Support/PersonalAIWorkbench/evidence/release-pr188-20261218/`。#186 第 2 轮两条非阻断建议已在本 PR 落实。#189（版本差异）因 Easydict 已自动更新到 2.30.0 关闭。
- **路线变更**：常浩 12-18 指出定位错误：小工具要彻底接进数码世界这一个基座入口，不是外装 Easydict + 说明页；选路线 A（少写代码、复用现成库），功能收敛为划词翻译、译文替换。PRD v2 草稿见 PR #191（issue #190），**待常浩定稿**；v1 PRD 已标作废（随 #191 合并生效）。Easydict 在 v2 上线并验收前保留作过渡。

