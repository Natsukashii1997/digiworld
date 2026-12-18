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


## 追加：#190 AI 划词助手 v2 合并发布并装机（12-18 晚）

- 时间：开工 12-18 下午（PRD v2 定稿后），合并 22:37，发布 22:38，装机 22:42。
- 范围：划词翻译与译文替换做进数码世界桌面应用（`desktop/app-shell` 改为 SwiftPM：`DigitalWorldCore` 判定逻辑 + `DigitalWorld` 外壳）；取字和替换用系统辅助功能（常浩 12-18 回「改；下好了」：不用 SelectedTextKit，已登记 DECIDED.md），翻译只用 Apple 翻译（本机）；常驻菜单栏、开机自动打开；网页侧改 #selection 页、AI 接入登记、桌面应用安装探测。
- 审查：ChatGPT 接力审到第 6 轮（P1 由 11 项逐轮关到只剩 P1-02 剪贴板借用的边界）；第 6 轮回信前常浩 12-18 说「gpt 马上就要没额度了，再有就自己审自己修吧，赶紧上线」，接力按常浩授权结束（`h1a287dc965704`），第 6 轮改动（发 ⌘V 前再核能否分清写前写后、还原失败保留备份可重试或放弃、退出前了结）由 Claude 自审。测试改动由 Codex 审查通过。
- 合并：合并检查曾把 `src/SelectionAssistant.jsx` 误判为改前没有测试保护（主干测试经 esbuild entryPoints 引用，检查器只认 import/require），按规则提交「无法测试」申明转送审，Codex 核实为漏识别、通过；合并执行器因文件改名（`DigitalWorld.swift` → `Sources/DigitalWorld/main.swift`）按例外要本人决定，常浩回「合并」，卡片合并 `d2e6a45`，CI 通过。
- 发布：`wb-20261218-pr192`（回滚目标 pr188），切换前后接口不通过项均为空、数据条数与指纹一致、控制台错误 0；划词登记回读 installed=true、Apple 翻译（本机）、callsAi=false。证据：`~/Library/Application Support/PersonalAIWorkbench/evidence/release-pr192-20261218/`。
- 装机：退出旧版（pid 94286）后 `build.sh ~/Applications`，版本 `d2e6a45`，签名有效。`--try-translate` 实测英译中「会议今晚七点开始。」，截图 `~/Library/Application Support/digiworld/evidence/2026-12-18-190-selection/installed-d2e6a45-popup2.png`。新装后第一次启动那次报过「没下载语言包」（`installed-d2e6a45-popup.png`），之后几次启动都正常；推断是新签名应用第一次调用系统翻译时的现象（依据：语言包资产 12-18 15:14–15:21 已在 `/System/Library/AssetsV2/com_apple_MobileAsset_UAF_Translation_Assets`，缺：没复现、没查到系统日志），未重新核对。

## 未做 / 待办（#190）

- 常浩本人：系统设置 → 隐私与安全性 → 辅助功能，重新勾上数码世界（重新打包后原授权失效）。
- 真机验收 A1–A4（Chrome、飞书、TextEdit 划词翻译与替换）待常浩做；飞书输入框能否直接写回或读回原位置未知，读不回时替换会提示手动复制粘贴。
- 菜单栏「还原替换前的剪贴板 / 保留译文」和退出前询问只有源码断言与单测覆盖，未在真机点过。
- 建议（ChatGPT 第 5 轮，非阻断）：保存原 NSRunningApplication 实例核对进程身份，不只用 PID。
- agent-kit 合并检查对 JS 只认 import/require，认不出 esbuild entryPoints 等字符串引用，会误判「没有测试保护」；未修。
- Easydict 在 v2 验收前保留；卸载前先问常浩。

测试：合并前 `npm test` 1377 项全过（Swift 单测 71 项、17 个 suite）；CI 通过。
本轮新坑：无新登记（直接执行外壳二进制时系统翻译报没下载语言包、经 open 启动正常，为已知现象）。
已登记 DECIDED.md（不用 SelectedTextKit、改用系统辅助功能，随 #192 合并）。

## 追加：#193 划词对所有应用生效，合并发布并装机（12-19 凌晨）

- 时间：开工 12-18 晚（常浩回「改」），12-19 00:00 常浩强调「所有应用、所有界面、所有网页都能用，要根源性的解」，Codex 审查 02:17，合并 02:19，发布 02:21，装机 02:22。
- 根源：旧取字把「辅助功能读到选中文字」当浮出图标的门槛；还按前台应用认原应用，点在后台窗口上直接拖选会漏掉。飞书 `AXManualAccessibility` 报 -25205（不支持），旧代码遇到就放弃；微信辅助功能树只有 5 个元素。
- 改法：辅助功能只当加分项。读得到照旧只读选中文字、不经剪贴板；说不清（无焦点元素、按下处够不着焦点、读不出文字、打不开辅助功能树），或说没选中但按下时是文字光标（I 形），照样浮出图标；点了图标、原应用仍在前台才经系统键盘通道（`.cghidEventTap`）发一次 ⌘C，`ClipboardBorrow.beginCopy / claimCopy` 备份、认领、按所有权还原，最多等 0.8 秒；这类应用只给复制。原应用按鼠标所在窗口认（`AXText.pidUnderPointer`，跳过程序坞 20 层全屏透明窗口）；Shift 点击扩展选区也算；拖窗口、拖滚动条不浮出。开机自启：`SMAppService` 报 `notFound` 也登记。
- 审查：常浩说自审后直接合并发布；动了 7 处原有测试，合并执行器硬性要求另一家模型审过，等 Codex 额度 02:14 恢复后送审，7 项全部通过（审查原文 `~/Library/Application Support/agent-kit/change-guard/reviews/20261218T181655-97096-Natsukashii1997_digiworld.md`）。PR #194，CI 通过，执行器按策略 squash 合并 `c8e6c18`。
- 发布：`wb-20261219-pr194`（回滚目标 pr192），切换前后接口不通过项均为空、数据条数与指纹一致、控制台错误 0；划词登记与拷贝兜底登记回读通过。证据：`~/Library/Application Support/PersonalAIWorkbench/evidence/release-pr194-20261219/`。
- 装机：`build.sh ~/Applications`，二进制含新代码（`pidUnderPointer`、「没取到选中的文字」），已启动（pid 1925），`launchctl` 里有 `application.cn.personal-ai-workbench.app.*`。
- 实测：TextEdit 测试程序：窗口中心认出 TextEdit；系统键盘通道 0.20 秒取到选中文字并原样还原剪贴板；没选中 0.81 秒放弃、剪贴板没动。证据：`~/Library/Application Support/digiworld/evidence/2026-12-18-193-copy-fallback/`。

## 未做 / 待办（#193）

- 常浩本人：重新打包后辅助功能授权失效，要在「设备控制和数据访问」里把「数码世界.app」删掉再加回来。
- 真机验收待常浩：飞书、微信、Chrome 网页、点在后台窗口上直接拖选、Shift 点击，各划一次词看能否浮出图标并翻译。
- 文字光标识别只验证了普通箭头不会误认，I 形光标在文字上能否认出未实测。
- 开机自动打开是否已登记未核实：`sfltool dumpbtm` 卡住、窗口截图失败，待常浩在 #selection 页看状态。
- 拷贝走系统键盘通道是否比 postToPid 更通用，未在飞书、微信实测（推断）。

测试：Swift 单测 85 项、19 个 suite 通过；`selection-assistant`、`app-shell-core` 通过；本机全量在负载 43–53 时 10 项计时类测试超时（未改相关模块），负载降到 12 后推送前全量通过；CI 通过。
本轮新坑：无新登记（程序坞有一个 20 层、铺满全屏、不透明度 1 的窗口，按窗口列表认「鼠标下是哪个应用」要跳过它，已写进 `AXText.pidUnderPointer` 注释）。
已登记 DECIDED.md（拷贝兜底一行，随 #194 合并）。
