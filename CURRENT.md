# 个人 AI 工作台 · 唯一当前状态

## 本 worktree 审计修复（2026-11-12）

- state_id：`WB-20261112-CODEX-AUDIT-FIX-02`；当前写入者：无（本轮修复交付结束，完整验证受阻）。
- 常浩本轮点名授权在 `codex/audit-fix-1112` 独立 worktree 修复收藏扩展高危项。输入为下方 main 状态快照 `WB-20261108-699`；不接管主目录 Claude 的任务。
- 基线：`a23e411937e5f4b5cca9b613d997f9484b0501ad`，开工时工作区干净。
- 范围：`browser-extension/collection/content.js`、收藏扩展回归测试、当前状态和交接；先复现失败，再最小修复，再全量测试。
- 测试边界：网页按钮事件 → 扩展消息；合成网页数据不能单独发起导入，非可信点击不能锁按钮或请求数据，可信点击仍能发送原有消息。沿用审计报告与本轮明确要求的边界，不新增确认界面。
- 结果：高危成立；修前新增 14 条测试 4 过 / 10 失败，修后新增与原扩展测试 18/18 通过。点击回调在异步工作前拒绝非可信事件，无顺手改动或待确认行为变化。
- 全量测试：1643 条，1404 过 / 238 失败 / 1 跳过；215 条 listen EPERM、9 条明确 sandbox-exec 拒绝，其他 14 条未独立诊断。浏览器缺少 Playwright 可执行文件，页面断言未运行。未提交、未部署、未读取或修改真实数据。
- 最新交接：[本轮修复交接](docs/agents/handoffs/2026-11-12-codex-collection-trusted-click.md)；完整总结与原样日志：`/Users/nat/Library/Application Support/digiworld/evidence/2026-11-12-codex-fix/summary.md`。
- 唯一下一步：接手者在允许测试 loopback / sandbox-exec 且已有匹配 Playwright 浏览器的本机开发环境，于本 worktree 复跑全量与浏览器回归，再决定提交或采用。未向 Claude 发送消息，未取得已读回执。
- 下方协作表保留 main 的交接快照；本节仅记录此独立 worktree 的本轮工作。

当前阶段目标：信息驾驶舱改造（#67，V1.3 批 3）完成，正式 5178 发布并经常浩终验。（2026-11-08 常浩确认，digital-twin#114）

## 协作状态

| 字段 | 当前值 |
|---|---|
| state_id | WB-20261108-699 |
| 更新时间 | 2026-11-08 01:23 CST |
| 更新者 | Claude |
| 当前写入者 | Claude（会话 local_1293ab89，常浩 11-07 回复「合并并接手」安排接手；任务：《项目体系重构 V1.3》信息驾驶舱改造 #67；改动按子票逐张走 worktree + PR。原认领「逆向 v5 第 4 批（#55 / PR #56）」按 D-B 暂停，PR #56 不合并，待 I-DW-8 改道为 my-skills 候选后返工） |
| 当前任务 | 信息驾驶舱改造（#67，V1.3 批 3）：I-DW-1（`62284a2`）、I-DW-3（`70bb878`）、#73（`c86c223`）已合并；I-DW-2 备份完成；UI 会话的只读 Agent 页、规则页 #74（PR #77 → `ba58113`）已合并。（11-19 注：**正式 5178 现为 wb-20261120-pr99**＝pr89 + #88 + #99，见下方「Claude：知识目录身份误报与重新确认入口」节；再往前是 wb-20261119-pr89，见「Claude：随手记行距收紧与 5178 发布 pr89」节；cp74 之后线上曾为 wb-20261108-pr82，本文件未登记那次发布）正式 5178 曾发布 wb-20261108-cp74（发布提交 `ba58113`，含 #72、#73、#75、#77，由交接会话 local_d6bf641a 执行）：发布前快照 `evidence/I-DW-74-20261108/release/data-before.tgz`（revision 1046）；一次停启 pid 39795→35993；启动同步写入 revision 1046→1047，项目登记 50→65，带 rosterId 16 条，与预演一致（本会话回读核对）；回滚必须连同 data-before.tgz 一起恢复，步骤见 release/发布说明.md。已知小问题：plist 的参数列表多带了一个旧 rh39 路径（无害，plist 已修正，下次启动生效） |
| 唯一下一步 | 常浩在 5178 终验：G-16 程序坞外壳、逆向 v5 第 1–3 批、两个新页面（Agent、规则）；代码侧接着做 I-DW-4（规则模板「装入项目」、工作流「部署到项目」下线） |
| 最新交接 | [Claude：#215 随手记保存失败后能正常离开，冲突提示里两个按钮鼠标点一次就生效；另发现「另存为新便签」会清空没写完的新草稿，未修](docs/agents/handoffs/2026-12-22-claude-215-notes-save-failure.md)；上一轮：[Claude：#180、#172 浏览器测试对齐现有页面，新回归基线 61 个脚本；只改测试，不用发布；另发现随手记保存失败后的两个产品问题，未修](docs/agents/handoffs/2026-12-22-claude-180-browser-tests.md)；上一轮：[Claude：#211 没划到词不再弹小图标，PR #212 合并 `541ee94` 并装机，常浩 12-22 回「验收」](docs/agents/handoffs/2026-12-22-claude-211-icon-only-on-selection.md)；上一轮：[Claude：#207 首页空闲减负（外观不变，图形进程工作量降约 86%），PR #208 合并 `7be0617`，发布 wb-20261222-pr208，常浩 12-22 回「验收」](docs/agents/handoffs/2026-12-22-claude-207-home-idle.md)；上一轮：[Claude：#201 划词翻译误判与误报修复、#202 定稿界面入库，PR #203 合并 `6db50a2`、PR #204 合并 `a097b61`，发布 wb-20261222-pr202、装机，常浩 12-22 回「验收」](docs/agents/handoffs/2026-12-22-claude-201-selection-fix.md)；上一轮：[Claude：#195 超级剪贴板（复制历史存本机、菜单栏小窗贴回、`#clipboard` 页），PR #196 合并 `42ff242`、#197 合并 `c27e1b8`，发布 wb-20261221-pr197、装机，常浩 12-21 回「验收」（辅助功能已授权，自动贴回已在文本编辑实测通过；菜单栏图标会被收进「«」，未处理）](docs/agents/handoffs/2026-12-21-claude-195-clipboard.md)；上一轮：[Claude：#193 划词对所有应用生效（辅助功能只当加分项、读不到时点图标才拷贝取字、按鼠标所在窗口认应用），PR #194 合并 `c8e6c18`、发布 wb-20261219-pr194、装机（待常浩重新授权辅助功能并在飞书、微信、网页实测）](docs/agents/handoffs/2026-12-18-claude-185-selection.md)；上一轮：[Claude：#190 AI 划词助手 v2 合并 `d2e6a45`、发布 wb-20261218-pr192、装机 `~/Applications/数码世界.app`（ChatGPT 审到第 6 轮后常浩让自审上线；待常浩重新授权辅助功能并真机验收 A1–A4）](docs/agents/handoffs/2026-12-18-claude-185-selection.md)； [Claude：#187 替换按钮说明更正合并 `be5fd2b` 并发布 wb-20261218-pr188；常浩改路线为划词翻译、译文替换直接做进数码世界，PRD v2（PR #191，#190）待定稿](docs/agents/handoffs/2026-12-18-claude-185-selection.md)； [Claude：#185 AI 划词助手接入合并 `d56f682` 并发布 wb-20261218-pr186，#181 侧栏占位合并 `6323cdf` 并发布 wb-20261217-pr182（两轮 ChatGPT 审查通过；Easydict 未装，A1–A3 真机验收待常浩同意安装后做）](docs/agents/handoffs/2026-12-18-claude-185-selection.md)； [Claude：#183 AI 划词助手立项，PRD 定稿并合并 `8c91403`（Easydict 原版作引擎，划词后点按钮、截图翻译，不用快捷键、不做剪贴板翻译；数码世界只做 #selection 页、只读状态接口、补 AI 接入登记；实施以 PR #182 先合并为前提，装 Easydict 前单独问常浩）](docs/product/2026-12-18-AI划词助手-PRD.md)； [Claude：#181 侧栏为五个新工具开「待定」位置，PR #182 已做完、暂存为草稿未合并未发布（常浩 12-17「先记着，之后我要开始做」；九工具构想与开工接法在交接里）](docs/agents/handoffs/2026-12-17-claude-181-tool-slots.md)； [Claude：#178 数码世界改为小工具合集，合并 `84540a9` 并发布 wb-20261217-pr179（侧栏四个工具 + 设置，首页只换第 4 块为磁盘清理；待常浩验收）](docs/agents/handoffs/2026-12-17-claude-178-toolset.md)； [Claude：#176 随手记便签栏拖动后记住位置，合并并装机](docs/agents/handoffs/2026-12-14-claude-176-floating-drag.md)； [Claude：#174 性能批 0/1 合并发布](docs/agents/handoffs/2026-12-13-claude-174-perf.md)； [Claude：#149 前端二次修剪合并发布，#146 结项](docs/agents/handoffs/2026-12-12-claude-149-prune-frontend-2.md)； [Claude：#152 服务端删下线实现 7 批全部合并发布](docs/agents/handoffs/2026-12-12-claude-152-prune-server.md)； Claude699：登记 5178 发布 wb-20261108-cp74 与真实数据写入核对；Claude698：#76 已合并（`c86c223`）；已通知 UI 会话可以发布；Claude697：#73 PR #76 已开，设计、测试与上线影响见 PR 描述；Claude696：I-DW-3 PR #72 已开，审查与测试结果见 PR 描述；Claude695：[I-DW-2 快照备份与旧 Skill 去向](docs/agents/handoffs/2026-11-07-claude-I-DW-2-backup.md)；Claude694：[接手信息驾驶舱改造](docs/agents/handoffs/2026-11-07-claude-cockpit-takeover.md)；Claude689–693：#60 停止清理用例单条超时，PR #64 驿窗接力送审 4 次后「通过」，常浩说「合并」后已 squash 合并（`374a81a`，#60 关闭；见下方「Claude 689–693」节）； Claude688：11-04 隔离实例手动粘贴走查（参照物 /handoff 技能，开场 → 回执 → 复刻 → Skill 全部走通，记录见 PR #56 描述「走查记录」）； Claude687：逆向 v5 第 4 批 PR #56（PR 描述即交接：A 复刻对照 `7b262e8`、B Skill 草稿 `63dae03`、C 页面 `d2eebb1`、D 测试与修正 `ab23036`；npm test 1643/1645 只剩 2 项已知失败，build 与 reverse-flow-browser 通过；未发布）； Claude686：认领逆向 v5 第 4 批（#55，用户 11-04「按推荐开工」，交接见 [第 4 批交接说明](docs/agents/handoffs/2026-11-04-claude-reverse-v5-batch4-handoff.md)）； Claude685：11-04 按用户「合并」squash 合并 #54（见下「Claude 685」）； Claude684：逆向 v5 第 3 批页面换成 v6-C（PR #54 描述即交接；见下「Claude 684」）； Claude683：认领逆向 v5 第 3 批（#53，用户 11-03「按推荐开工」）； Claude682：11-03 按用户「合并两个」squash 合并 #50、#43（见下「Claude 682」）； Claude681：11-03 盘点进度、PR #50 合并最新 main 解 CURRENT 冲突（见下「Claude 681」）； [Claude 2026-11-02：收藏插件换上「像素数码蛋」图标（#51，PR #52 已合并 `6ac03ba`；未发布，未改状态编号与写入者）](docs/agents/handoffs/2026-11-02-claude-extension-icon.md)； Claude678–679：逆向 v5 第 1 批回执通道（PR 描述即交接，见 #47 对应 PR）； [Claude676–677：数码世界桌面应用换成原生外壳（PR #45 待合并）](docs/agents/handoffs/2026-10-31-claude-native-app-shell-676.md)； [Claude675：发布 wb-20261030-rh39 证据（issue #32 评论）](https://github.com/Natsukashii1997/digiworld/issues/32#issuecomment-6502459491)； [Claude673：逆向孵蛋第 5 批 REA 挪进设置（PR 待合并）](docs/agents/handoffs/2026-10-30-claude-reverse-hatch-batch5-673.md)； [Claude672：设置页 v19 3-1 落代码完成（PR 待合并）](docs/agents/handoffs/2026-10-29-claude-settings-v19-impl-672.md)； [Claude651：设置页 v19 3-1 落代码（进行中，第 1 批完成）](docs/agents/handoffs/2026-10-24-claude-settings-v19-impl-651-wip.md)； [Claude648：项目空间 v19 4-1 交接条落代码（未提交）](docs/agents/handoffs/2026-10-24-claude-projects-v19-impl-647.md)； [Claude646：项目空间 v19 4-1 交接条落代码派单（交 Codex）](docs/agents/handoffs/2026-10-24-claude-projects-v19-dispatch-646.md)； [Claude644：阶段2发布到5178+F批走查（复制→已交代未做）](docs/agents/handoffs/2026-10-23-claude-stage2-f-644.md)； [Claude643：阶段2 E批（没有协作状态表的CURRENT：最近进展+手填下一步）](docs/agents/handoffs/2026-10-23-claude-stage2-e-643.md)； [Claude642：阶段2 D批接线（存档槽收件装备、继续口令带入、留痕带引用）](docs/agents/handoffs/2026-10-23-claude-stage2-d-642.md)； [Claude640：阶段1发布到5178（wb-20261023-638，回读通过）](docs/agents/handoffs/2026-10-23-claude-stage1-release-640.md)； [Claude639：阶段2进行中（A/B/C完成，D一半）·阶段1发布被权限拦下](docs/agents/handoffs/2026-10-23-claude-stage2-wip-639.md)； [状态637：阶段2分批计划与用户决定](docs/product/2026-10-23-阶段2主线串联-分批计划.md)； [Claude636：伙伴屏读屏标签改为“前往基地”](docs/agents/handoffs/2026-10-23-claude-partner-label-636.md)； [Claude634：阶段1底座（删不可达文件、令牌层、基础件、侧栏与页头）](docs/agents/handoffs/2026-10-23-claude-stage1-634.md)； [Claude631：第二轮B版三页视觉稿与动效分镜](docs/agents/handoffs/2026-10-23-claude-stage0-r2-631.md)； [Claude630：第二轮中断交接](docs/agents/handoffs/2026-10-23-claude-stage0-r2-wip-630.md)； [Claude629：阶段0检查点提交+两版视觉稿](docs/agents/handoffs/2026-10-23-claude-stage0-629.md)； [Claude 深度评审与改造方案（用户已确认D1–D9）](docs/product/2026-10-23-深度评审与改造方案.md)； [Codex627：旧REA提示正式采用·真实预演受标签解析阻断](docs/agents/handoffs/2026-10-23-codex-rea-recovery-adoption-627.md)； [Codex625：旧REA预演恢复已修复·验证完成待采用](docs/agents/handoffs/2026-10-23-codex-rea-preview-recovery-625.md)； [Codex623：C1正式采用与实际核验](docs/agents/handoffs/2026-10-23-codex-c1-adoption-623.md)； [Codex621：C1统一搜索与直达·已验证待正式采用](docs/agents/handoffs/2026-10-23-codex-unified-search-621.md)； [Codex619：恢复预览修复正式采用·实际核验完成](docs/agents/handoffs/2026-10-23-codex-restore-preview-adoption-619.md)； [Codex617：恢复预览裁切已修复·验证完成待采用](docs/agents/handoffs/2026-10-23-codex-restore-preview-617.md)； [Codex615：B批正式采用与实际核验](docs/agents/handoffs/2026-10-22-codex-b-adoption-615.md)； [Codex613：B批已验证·待正式采用](docs/agents/handoffs/2026-10-22-codex-b-reliability-613.md)； [Codex611：三项修复正式采用·已核验](docs/agents/handoffs/2026-10-22-codex-three-fixes-adoption-611.md)； [Codex609：三项修复已验证·待采用](docs/agents/handoffs/2026-10-22-codex-three-fixes-609.md)； [Codex607：三项原因与修复建议待确认](docs/agents/handoffs/2026-10-22-codex-three-issues-diagnosis-607.md)； [Codex605：A批正式采用与实际核验](docs/agents/handoffs/2026-10-22-codex-a-adoption-605.md)； [Codex603：A批六项修复·验证完成待采用](docs/agents/handoffs/2026-10-22-codex-a-fixes-603.md)； [Codex601：七板块审查与待确认清单](docs/agents/handoffs/2026-10-22-codex-workbench-audit-601.md)； [Codex599：随手记连接已恢复](docs/agents/handoffs/2026-10-22-codex-notes-reconnect-599.md)； [Codex597：现存错号已即时修复](docs/agents/handoffs/2026-10-21-codex-existing-notes-numbering-597.md)； [Codex595：自动编号修复已采用](docs/agents/handoffs/2026-10-21-codex-notes-numbering-595.md)； [Codex593：三图标新建与紧凑标题已采用](docs/agents/handoffs/2026-10-21-codex-notes-quick-create-593.md)； [Codex590：便签顶角操作精简已采用](docs/agents/handoffs/2026-10-21-codex-notes-actions-590.md)； [Codex588：三类型右键格式复验与修复已采用](docs/agents/handoffs/2026-10-20-codex-notes-context-format-588.md)； [Codex586：三类型便签完整复验与修复已采用](docs/agents/handoffs/2026-10-20-codex-notes-lifecycle-586.md)； [Codex584：原版UI随手记正式采用](docs/agents/handoffs/2026-10-20-codex-notes-adoption-584.md)； [Codex582：随手记原版UI恢复与功能保留](docs/agents/handoffs/2026-10-20-codex-notes-ui-restore-582.md)； [Codex579：七板块精简正式采用](docs/agents/handoffs/2026-10-20-codex-seven-sections-579.md)； [Codex577：Ghidra安装与双端实际验收](docs/agents/handoffs/2026-10-20-codex-ghidra-install-577.md)； [Codex575：原生REA正式采用与实际验收](docs/agents/handoffs/2026-10-20-codex-reverse-adoption-575.md)； [Codex573：原生REA候选交回](docs/agents/handoffs/2026-10-20-codex-reverse-native-573.md)； [Codex571：随手记图片粘贴已采用](docs/agents/handoffs/2026-10-20-codex-notes-images-571.md)； [Codex569：UI修复正式采用](docs/agents/handoffs/2026-10-19-codex-ui-adoption-569.md)； [Codex567：设计类型ChatGPT纠正已采用](docs/agents/handoffs/2026-10-19-codex-design-chatgpt-567.md)； [Codex565：UI布局与AIHOT候选](docs/agents/handoffs/2026-10-19-codex-ui-layout-565.md)； [Codex563：设计类型正式采用](docs/agents/handoffs/2026-10-19-codex-design-adoption-563.md)； [Codex561：设计类型C候选](docs/agents/handoffs/2026-10-19-codex-design-type-561.md)； [Codex559：恢复新像素图标](docs/agents/handoffs/2026-10-19-codex-notes-icon-restore-559.md)； [Codex557：桌面复制宿主修复](docs/agents/handoffs/2026-10-19-codex-notes-copy-host-557.md)； [Codex555：白字卡片自动多色](docs/agents/handoffs/2026-10-19-codex-notes-auto-paper-555.md)； [Codex553：只新增复制，原功能与形式还原](docs/agents/handoffs/2026-10-19-codex-notes-copy-only-553.md)； [Codex551：一键复制采用与格式入口纠正](docs/agents/handoffs/2026-10-19-codex-notes-copy-551.md)； [Codex549：列表换行光标与手动打开](docs/agents/handoffs/2026-10-19-codex-notes-caret-manual-549.md)； [Codex546：悬浮球去除外围方形阴影](docs/agents/handoffs/2026-10-19-codex-floating-notes-shadow-546.md)； [Codex544：随手记悬浮球常驻启用](docs/agents/handoffs/2026-10-19-codex-floating-notes-always-on-544.md)； [Codex542：桌面黑屏恢复](docs/agents/handoffs/2026-10-17-codex-app-black-screen-542.md)； [Codex540：原生验证、正式采用及Hermes环境变化](docs/agents/handoffs/2026-10-16-codex-agents-native-adoption-540.md)； [Codex538：智能体群7项修复与接手闭环](docs/agents/handoffs/2026-10-16-codex-agents-repair-538.md)； [Codex536：智能体群真实可用性复核·不通过](docs/agents/handoffs/2026-10-16-codex-agents-usability-review-536.md)； [Codex534：智能体群迁移与接力复刻](docs/agents/handoffs/2026-10-16-codex-agents-continuity-534.md)； [Codex532：炉子迁移与接力定向取证](docs/agents/handoffs/2026-10-16-codex-luzi-rea-532.md)； [Codex530：首页四板块与连续侧栏](docs/agents/handoffs/2026-10-16-codex-home-overview-530.md)； [Codex528：上线准备、备份与回退](docs/agents/handoffs/2026-10-15-codex-floating-notes-release-prep-528.md)； [Codex526：便签基本使用修复](docs/agents/handoffs/2026-10-15-codex-floating-notes-basic-fix-526.md)； [Codex523：桌面随手记批3原生候选·真机项待验](docs/agents/handoffs/2026-10-15-codex-floating-notes-batch3-523.md)； [Codex522：桌面随手记批2便签栏](docs/agents/handoffs/2026-10-15-codex-floating-notes-batch2-522.md)； [Codex521：桌面随手记批1工程交回](docs/agents/handoffs/2026-10-15-codex-floating-notes-batch1-521.md)； [Claude519：桌面随手记悬浮球实施派单](docs/agents/handoffs/2026-10-15-claude-floating-notes-dispatch-519.md)； [Claude517：桌面随手记悬浮球视觉稿v1·待确认](docs/agents/handoffs/2026-10-15-claude-floating-notes-visual-517.md)；[视觉稿](docs/design/floating-notes/floating-notes-v1.html)； [Codex515：桌面随手记悬浮球需求与调研](docs/agents/handoffs/2026-10-15-codex-floating-notes-research-515.md)； [Claude513：507已上线](docs/agents/handoffs/2026-10-15-claude-reverse-precheck-adoption-513.md)； [Claude511：507复验通过+真实免费预检](docs/agents/handoffs/2026-10-15-claude-reverse-precheck-recheck-511.md)； [Codex509：网站免费预检与AI线索词候选](docs/agents/handoffs/2026-10-15-codex-reverse-precheck-clues-509.md)；[三宽前后与验证](work/reverse508/report.html)； [Claude507：网站免费预检+AI线索词派单](docs/agents/handoffs/2026-10-15-claude-reverse-precheck-clues-dispatch-507.md)； [Claude505：重启生效](docs/agents/handoffs/2026-10-15-claude-restart-505.md)； [Claude503：Codex审批拒绝修复·待重启](docs/agents/handoffs/2026-10-15-claude-codex-approval-fix-503.md)； [Claude501：逆向AI执行器已上线](docs/agents/handoffs/2026-10-15-claude-reverse-ai-adoption-501.md)； [Claude499：R4/R5复验通过·真实Codex端到端成功](docs/agents/handoffs/2026-10-15-claude-reverse-ai-recheck-499.md)； [Codex497：R4/R5候选交回](docs/agents/handoffs/2026-10-14-codex-reverse-ai-repair-497.md)；[返修前后](work/reverse496/report.html)； [Claude495：真实Codex冒烟·沙箱需放行AI状态目录](docs/agents/handoffs/2026-10-14-claude-reverse-ai-smoke-495.md)； [Claude493：R3通过·AI执行器工程通过·真实AI冒烟待授权](docs/agents/handoffs/2026-10-14-claude-reverse-ai-recheck-493.md)； [Codex491：R3+只读AI逆推候选](docs/agents/handoffs/2026-10-14-codex-reverse-ai-runner-491.md)；[三宽前后与最终状态](work/reverse490/report.html)； [Codex489：R3工程完成](docs/agents/handoffs/2026-10-14-codex-reverse-r3-489.md)； [Claude487：逆向页AI执行器派单](docs/agents/handoffs/2026-10-14-claude-reverse-ai-runner-dispatch-487.md)； [Claude485：内容文稿青色页码框·已上线](docs/agents/handoffs/2026-10-14-claude-collection-page-boxes-485.md)； [Claude481：页码与画廊对齐·待采用](docs/agents/handoffs/2026-10-14-claude-collection-page-numbers-481.md)； [Claude479：内容文稿按图分页·待采用](docs/agents/handoffs/2026-10-14-claude-collection-content-pages-479.md)； [Claude477：逆向v4复验通过+一起采用·线上npx阻断R3](docs/agents/handoffs/2026-10-14-claude-reverse-v4-recheck-adoption-477.md)；[Claude：收藏阅读页内容文稿](docs/agents/handoffs/2026-10-14-claude-collection-reader-tabs.md)；[Claude：插件深色胶囊按钮](docs/agents/handoffs/2026-10-14-claude-collection-buttons-ui.md)； [Codex475：逆向v4 R1/R2返修交回](docs/agents/handoffs/2026-10-14-codex-reverse-v4-repair-475.md)；[返修前后对照](work/reverse474/report.html)； [Claude473：逆向v4验收不通过·R1/R2返修](docs/agents/handoffs/2026-10-14-claude-reverse-v4-acceptance-473.md)； [Codex471：逆向v4三段总交接](docs/agents/handoffs/2026-10-14-codex-reverse-v4-final-471.md)； [Codex470：逆向v4段3](docs/agents/handoffs/2026-10-14-codex-reverse-v4-segment3-470.md)； [Codex469：逆向v4段2](docs/agents/handoffs/2026-10-14-codex-reverse-v4-segment2-469.md)； [Codex468：逆向v4段1](docs/agents/handoffs/2026-10-14-codex-reverse-v4-segment1-468.md)； [Codex466：紧凑双色收藏按钮](docs/agents/handoffs/2026-10-14-codex-compact-collection-buttons-466.md)； [Codex464：GET正式采用](docs/agents/handoffs/2026-10-14-codex-get-adoption-464.md)； [Claude462：逆向v4派单](docs/agents/handoffs/2026-10-14-claude-reverse-v4-dispatch-462.md)； [Codex460：GET收藏候选完成](docs/agents/handoffs/2026-10-14-codex-get-candidate-460.md)；[Codex457：GET凭据已存/鉴权受阻](docs/agents/handoffs/2026-10-13-codex-get-auth-blocked-457.md)； [Codex455：GET接入前置验证](docs/agents/handoffs/2026-10-13-codex-get-preflight-455.md)； [Claude453：逆向页v3简报+视觉稿](docs/design/ui-v16/briefs/02-reverse-v3.md)； [Codex451：REA第一阶段正式采用](docs/agents/handoffs/2026-10-13-codex-rea-adoption-451.md)； [Codex449：REA R1–R3返修完成](docs/agents/handoffs/2026-10-13-codex-rea-repair-449.md)； [Claude447：REA第一阶段有条件通过](docs/agents/handoffs/2026-10-13-claude-rea-acceptance-447.md)； [Codex445：REA第一阶段候选](docs/agents/handoffs/2026-10-13-codex-rea-phase1-445.md)； [Claude443：REA接入派单](docs/agents/handoffs/2026-10-13-claude-rea-dispatch-443.md)； [Codex441：文稿与连续阅读已采用](docs/agents/handoffs/2026-10-13-codex-transcript-reading-441.md)； [Codex439：封面已修复/真实播放通过](docs/agents/handoffs/2026-10-13-codex-douyin-cover-playback-439.md)； [Codex437：抖音真实视频已保存/封面partial](docs/agents/handoffs/2026-10-13-codex-douyin-live-437.md)； [Codex435：项目来源筛选与数量统一](docs/agents/handoffs/2026-10-13-codex-project-source-filters-435.md)；[合成前后与验证](work/project-source434/report.html)； [Codex433：项目单一来源标识](docs/agents/handoffs/2026-10-13-codex-project-single-source-433.md)；[前后与实际图](work/project-source432/report.html)； [Codex431：资产圆角等值修复](docs/agents/handoffs/2026-10-13-codex-asset-radius-431.md)； [Codex 429：项目来源UI恢复](docs/agents/handoffs/2026-10-13-codex-project-source-ui-429.md)；[来源前后/验证](work/project-source428/report.html)； [Codex427：抖音收藏正式采用](docs/agents/handoffs/2026-10-13-codex-douyin-adoption-427.md)； [Codex425：抖音网页收藏候选](docs/agents/handoffs/2026-10-13-codex-douyin-425.md)； [Claude 422：焚决条目排布](docs/agents/handoffs/2026-10-12-claude-scroll-entry-422.md)； [Claude 419：窄屏修复+焚决卡细节](docs/agents/handoffs/2026-10-12-claude-scroll-card-419.md)； [Claude 415：两页细节打磨候选](docs/agents/handoffs/2026-10-12-claude-ui-polish-415.md)； [Claude 412：知识仓库/日历对照稿](docs/agents/handoffs/2026-10-12-claude-ui-sample-411.md)；[对照汇总](work/ui-sample411/report.html)； [Codex 410：三页有限打磨](docs/agents/handoffs/2026-10-12-codex-ui-polish-410.md)；[1440/390前后与验证](work/ui-polish409/report.html)； [Codex 408：三页UI诊断](docs/agents/handoffs/2026-10-12-codex-ui-diagnosis-408.md)；[1440/390截图诊断](work/ui-audit407/report.html)； [Codex 406：双框正式采用](docs/agents/handoffs/2026-10-12-codex-scroll-fields-adoption-406.md)；[前后与实际页](work/assets403/report.html)； [Codex 404：名称全文两框候选](docs/agents/handoffs/2026-10-12-codex-scroll-fields-candidate-404.md)；[候选前后](work/assets403/report.html)； [Codex 402：删除右侧卷字](docs/agents/handoffs/2026-10-12-codex-scroll-label-402.md)； [Codex 400：保留火焰表头、去名称条数小块](docs/agents/handoffs/2026-10-12-codex-scroll-header-400.md)；[最终前后/验证](work/assets398/report.html)； [Codex 397：焚决外层浏览与逐条复制](docs/agents/handoffs/2026-10-12-codex-scroll-preview-397.md)；[前后对照/验证](work/assets396/report.html)； [Codex 395：固定网格与393收尾](docs/agents/handoffs/2026-10-12-codex-assets-grid-final-395.md)；[最终对照/验证](work/assets394/report.html)；[Codex 390：全资产悬停三操作](docs/agents/handoffs/2026-10-12-codex-assets-hover-actions-390.md)；[六宽/实际页面与验证](work/assets389/report.html)； [Codex 388：卡片外层直接复制](docs/agents/handoffs/2026-10-12-codex-assets-quick-copy-388.md)；[复制按钮12组前后图与验证](work/assets387/report.html)； [Codex 386：资产仓库本地交回](docs/agents/handoffs/2026-10-12-codex-assets-warehouse-386.md)；[资产仓库30组前后图与验证](work/assets385/report.html)；[Codex 384：调酒本地自动进组工程交回](docs/agents/handoffs/2026-10-12-codex-cocktail-auto-group-384.md)；[Claude 381：审核380两个缺陷修复](docs/agents/handoffs/2026-10-12-claude-audit-fixes-381.md)；[Claude 380：本轮UI总审核与评分](docs/agents/handoffs/2026-10-11-claude-ui-round-audit-380.md)；[Claude 379：扫描线与内容显现不同步](docs/agents/handoffs/2026-10-11-claude-scan-geometry-379.md)；[Claude 378：切页后先后两道扫描线](docs/agents/handoffs/2026-10-11-claude-scan-sequential-378.md)；[Claude 验收377：扫描返修与收藏B通过](docs/agents/handoffs/2026-10-11-claude-scan-collection-acceptance-377.md)；[Codex 扫描返修与收藏B工程交回376：待Claude验收](docs/agents/handoffs/2026-10-11-codex-scan-collection-376.md)；[前后对比与验证报告376](docs/agents/handoffs/evidence-2026-10-11-codex-scan-collection-376/report.html)；[Codex 小修371独立复核373：通过结论已撤回](docs/agents/handoffs/2026-10-11-codex-scan-double-review-373.md)；[Claude 终验反馈小修371：切页扫描线叠两道](docs/agents/handoffs/2026-10-11-claude-scan-double-371.md)；[Claude 五段汇总验收370：通过](docs/agents/handoffs/2026-10-11-claude-continuous-acceptance-370.md)；[连续派单362五段总交接369](docs/agents/handoffs/2026-10-11-codex-continuous-final-369.md)；[第5段夜巡左库右板](docs/agents/handoffs/2026-10-11-codex-continuous-368-05-night.md)；[第4段扫描线动效方案A](docs/agents/handoffs/2026-10-11-codex-continuous-367-04-motion.md)；[第3段生活区与系统精修](docs/agents/handoffs/2026-10-11-codex-continuous-366-03-life.md)；[第2段工作区精修](docs/agents/handoffs/2026-10-11-codex-continuous-365-02-workspace.md)；[第1段R4与S1](docs/agents/handoffs/2026-10-11-codex-continuous-364-01-r4.md)；[连续执行派单362](docs/agents/handoffs/2026-10-11-claude-continuous-dispatch-362.md)；[批1复验361：R1–R3通过，R4返修](docs/agents/handoffs/2026-10-10-claude-ui-refine-batch1-recheck-361.md)；[批1返修交回360](docs/agents/handoffs/2026-10-10-codex-ui-refine-repair-360.md)；[批1三项返修交回360](docs/agents/handoffs/2026-10-10-codex-ui-refine-repair-360.md)；[18组全屏与6组原尺寸前后图](docs/agents/handoffs/evidence-2026-10-10-codex-ui-refine-repair-359/report.html)；[最终同构建T2](docs/agents/handoffs/evidence-2026-10-10-codex-ui-refine-repair-359/t2-visual-record.md)；[批1复核358：返修](docs/agents/handoffs/2026-10-10-claude-ui-refine-batch1-review-358.md)；[批1交回357](docs/agents/handoffs/2026-10-10-codex-ui-refine-batch1-357.md)；[批1精修工程交回357](docs/agents/handoffs/2026-10-10-codex-ui-refine-batch1-357.md)；[批1前后对照及字号](docs/agents/handoffs/evidence-2026-10-10-codex-ui-refine-356/report.html)；[批0验收355：通过](docs/agents/handoffs/2026-10-10-claude-silver-acceptance-355.md)；[批0银饰删除交接354](docs/agents/handoffs/2026-10-10-codex-silver-removal-354.md)；[精修派单351](docs/agents/handoffs/2026-10-10-claude-ui-refine-dispatch-351.md)；[原版精修审计350](docs/agents/handoffs/2026-10-10-claude-ui-reaudit-350.md)；[UI v17系统层349](docs/agents/handoffs/2026-10-10-claude-ui-v17-system-349.md)；[全站UI审计348](docs/agents/handoffs/2026-10-10-claude-ui-audit-348.md)；[分组索引签精修347](docs/agents/handoffs/2026-10-10-claude-collection-group-tab-347.md)；[收藏344应用采用346](docs/agents/handoffs/2026-10-10-codex-collection-adoption-346.md)； [收藏335返修344](docs/agents/handoffs/2026-10-10-codex-collection-ui-repair-344.md)； [收藏335验收341：返修](docs/agents/handoffs/2026-10-10-claude-collection-ui-acceptance-341.md)；[收藏335终核交回339](docs/agents/handoffs/2026-10-10-codex-collection-ui-redesign-339.md)（补充动态使用日志；替代337最终保护结论）；[收藏UI深度优化工程交接337](docs/agents/handoffs/2026-10-10-codex-collection-ui-redesign-337.md)；[收藏UI深度优化派单335](docs/agents/handoffs/2026-10-10-claude-collection-ui-redesign-dispatch-335.md)（替代333）；[收藏UI派单333](docs/agents/handoffs/2026-10-10-claude-collection-ui-u1-dispatch-333.md)；[收藏纯本地恢复331](docs/agents/handoffs/2026-10-09-codex-collection-obsidian-rollback-331.md)；[结果行修正326](docs/agents/handoffs/2026-10-09-codex-collection-feedback-326.md)；[本地删除单按钮324](docs/agents/handoffs/2026-10-09-codex-collection-local-delete-324.md)；[收藏回收整理322](docs/agents/handoffs/2026-10-09-codex-collection-recycle-322.md)；[收藏视觉修正320](docs/agents/handoffs/2026-10-09-codex-collection-visual-320.md)；[项目分区顺序317](docs/agents/handoffs/2026-10-09-codex-project-zone-order-317.md)；[MuseMap 删除315](docs/agents/handoffs/2026-10-09-codex-musemap-delete-315.md) |
| 完整项目说明 | [Claude 项目交接](PROJECT-HANDOFF-CLAUDE-2026-09-28.md)（历史快照；与当前状态冲突时以本文件、ROADMAP 及当前切片契约为准） |
| Codex 已读状态 | **WB-20261023-623→624→625**（旧REA无未决写入状态误转unknown复现；单后台文件修复，19专项/1528全量/三宽与双轴T2通过；正式467/业务数据保持，仅既有AIHOT周期缓存变化，候选冻结交回释放）； **WB-20261023-621→622→623**（3224文件完整备份、一次停启采用467文件C1；实际三来源/重开/截图独审与最终数据审核PASS，主库940/13便签/13收藏/50项目保持，旧REA提示登记；交回释放）； **WB-20261023-617→618→619**（3220文件完整备份、一次后端停启、465正式文件及实际四行/滚动/取消核验；2744数据仅3运行元数据变化且语义保全，UI风格/扫描根/12便签保持，独立回读释放）； **WB-20261022-615→WB-20261023-616→617**（首败165/99；单处CSS修复，13布局/1515全量/备份与设置/Safari/双轴与T2通过；465候选冻结，正式465和data2744全量保持，回读释放）； **WB-20261022-613→614→615**（3217文件备份、一次后端停启、465正式文件及真实页面/关键零写入路径核验；主库936/12便签/13收藏/50项目保持，既有预览裁切登记，回读释放）； **WB-20261022-613→614**（用户正式采用授权；实读入口/613/Matt合同，先备份后一次重启与实际核验，C不动）； **WB-20261022-611→612→613**（B批F07–F09修复、F10只读条件核查、F11入口治理；1515全量/近1GiB与exact1GiB/浏览器/双轴通过，465候选冻结；正式610及全data保持，回读释放）； **WB-20261015-528→WB-20261016-529**（本轮用户首页/导航指令；基线work/home529；隔离候选不采用5178）； **WB-20261015-526→527→528**（仅准备；616文件备份/隔离恢复校验、原生签名与独立审查通过，正式源/dist/服务/数据未动，交接回读释放）； **WB-20261015-519→520**（入口/派单/批准冻结实读，视觉完整SHA一致，work/floating520保存文件前像；三批隔离实现，不采用）； **WB-20261015-513→514→515**（入口/513/源码/官方资料核对；用户确认自动保存与收起保留；仅文档交接，12保护文件一致，无测试/构建/安装/运行采用；回读释放）； **WB-20261015-507→508→509**（19修改/19候选/6权威冻结，45专项/1314全量/新旧三宽、双轴0/T2；1903保护无范围外变化，正式dist与PID59484保持，交接回读释放）；**WB-20261015-507→508**（实读当前入口/507/503，写入者无，保存dirty文件基线后认领）；**WB-20261014-495→496→497**（实读入口与495派单，认领496；8项返修、最终48冻结无漂移、862保全、交接497及链接回读，释放写入者）；**WB-20261014-495→496**（入口/495实读，无写入者；R4/R5认领，work/reverse496保存dirty前像；放行仅明确AI状态缓存、配置与项目保持禁写；一次Codex额度已授权，Claude真实暂缓，不采用重启）； **WB-20261014-490→491**（487候选23源/19构建，1295全量/19专项/三宽AI与REA作品及R1R2/双轴0/T2通过；851保护、R3继承/PID55062不变，无模型调用或采用；交回释放待Claude读）； **WB-20261014-489→490**（R3交接回读后认领487，基线work/reverse490；先执行权限门禁，再候选与合成回归，不重启/真实AI调用）； **WB-20261014-487→488→489**（R3五项完成，44/1285/三宽与双轴通过；849保护无漂移、PID55062未重启；按用户授权继续487）； **WB-20261014-487→488**（实读入口/477/487，无写入者；先R3后487，有限基线work/reverse488；保留已上线收藏改动与dirty，不重启）； **WB-20261014-473→474→475**（R1/R2完成；最终1279全量/三宽专项与主流程/双轴T2通过，14源17候选冻结；5178与正式dist未采用未改；用户确认插件另改保留，收藏库运行期推进revision70据实记录；交接回读释放，待Claude专项复验）； **WB-20261014-473→474**（入口/473验收实读，无写入者；R1/R2限定返修，基线work/reverse474，继承未提交候选）； **WB-20261014-466→467→468→469→470→471**（462三段连续候选完成；最终1273全量/三宽主流程与更新/双轴T2通过；31源17构建冻结，843保全，5178与数据未采用未改；交接回读后释放，交Claude验收）； **WB-20261014-466→467**（实读入口/协作/462及v4，认领三段连续实现，work/reverse467保存基线）； **WB-20261014-464→465→466**（用户截图明确左右收藏/GET+；单一呈现源码和3既有测试适配，三宽/3专项/独立复核通过；742保全，dist与数据未变，不重启，Chrome重载待验，回读释放）； **WB-20261014-464→465**（用户明确要求紧凑并列双色按钮，当前无人写入；保留44px命中区和原收藏语义，基线work/buttons465）； **WB-20261014-462→463→464**（用户授权GET采用；19源/17构建一致，固定服务一次PID45724→50894/runs8→9，7HTTP/setup1.2.0/实际UI通过；742保全，Kimi仍删除，无GET重提，Chrome重载待验；回读释放）； **WB-20261014-462→463**（入口/协作/460/451实读；当前无人写入，候选19项与17构建核对一致；仅GET采用认领，保留462派单）； **WB-20261013-456→457**（用户授权剪贴板→专用钥匙串回读成功；两权限与应用核对；GET401/10004阻断，首败保留，生产保全，交回释放）； **WB-20261013-455→456**（用户要求自己继续完成；实时核验应用/两项权限/有效关联Key，未读回完整Key）； **WB-20261013-454→455**（隔离探针/安全录入向导/3检查/独立复核；认证待配置，0外部提交，交回释放）； **WB-20261013-453→454**（实读入口/协作/当前状态，无人写入；限定GET两链接验证，不重启生产）； **WB-20261013-449→450→451**（11交付/17候选冻结重建一致，一次PID41099→45724、runs7→8；17磁盘/7HTTP/4API及实际UI回读，数据配置与dirty保全；交接回读释放）； **WB-20261013-449→450**（当前入口/协作及449实读，11文件无漂移；按用户正式采用和一次重启授权认领）； **WB-20261013-447→448→449**（R1–R3完成，1232单元/三宽浏览器/双轴/T2通过，正式dist及主库指针保全；交接回读释放）； **WB-20261013-447→448**（验收447与当前入口/协作实读，保存dirty前像后认领R1–R3）； **WB-20261013-443→444→445**（REA第一阶段候选；1230单元、三宽完整链路/原两浏览器、双轴/T2、756文件189链接保护通过；正式dist/主库指针不变，不重启；交接回读释放）； **WB-20261013-443→444**（入口/状态/协作/派单实读，无人写入，保存现有源码与dist前像后认领）； **WB-20261013-437→438→439**（封面恢复与具体错误5项源码/测试；38单元与2相关浏览器通过、重要恢复缺陷关闭；用户授权一次PID13548→7922；实际封面640×360显示、视频10→34秒推进；原136MB视频/129段/分组/其余4收藏不变；741保护0丢失；交接读回释放）； **WB-20261013-435→436→437**（真实1.1.0两次读取失败后修复；28场景/2浏览器/5单元与只读审查通过；真实39分钟视频136MB及129段文稿保存，封面失败如实partial；Chrome拦截工作台导航，内页播放未验证；740基线保全，真实导入state变化，PID13548不变；交回释放）； **WB-20261013-433→434→435**（统一项目来源标签/计数/筛选；1211/1211、综合/项目/三宽浏览器通过，首败和中断保留；17磁盘5HTTP/实际6-5-1文本回读，真实截图交互受连接故障限制；2065文件189链接保全，收藏state期间外部变化保留不归因，其余220 data不变；原PID13548，交接读回释放）； **WB-20261013-431→432→433**（按用户最新规则两源展示修改；1211/1211、原项目浏览器、三宽来源/原筛选及同场景前后截图通过；真实5178每行一标、17磁盘5HTTP、2065文件189链接与数据保全；PID13548不变，交接读回释放）； **WB-20261013-429→430→431**（两CSS等值令牌修复；4/4令牌、1211/1211完整单元、同场景1440/390字节一致、构建与17磁盘/5HTTP通过；2065文件189链接和数据保全；原PID13548不变；LOCAL/GIT解释未改；交接读回释放）； **WB-20261013-427→428→429**（等待抖音正式采用释放后认领；两源恢复实心来源与已有GitHub关联标识；三浏览器/17磁盘5HTTP/实际1440与390/两轴T2通过；单元1210/1211旧资产6px失败保留；2065文件189链接及主库/收藏/抖音16项保全，动态日志保留；无提交推送重启；正式交接读回释放）； **WB-20261013-425→426→427**（常浩允许一次采用重启；16源/17dist冻结一致、固定Label身份与空闲核验后PID40600→13548仅一次；5HTTP逐字节与实际插件1.1.0说明回读，主库指针/收藏state/依赖保全，旧dist私有前像保存；未真实试写，待Chrome手动重载和抖音首验；写后回读释放）； **WB-20261012-423→424→425**（抖音单条网页收藏16项冻结；10组浏览器与详情补验通过，完整1211项首轮1209通过，HTTP构建环境错配修正后11项通过，剩1既有样式检查在原基线复现；双轴审查无新增，739基线无丢失，正式dist/数据指针/依赖保全；未重启或真实试写，候选交回释放，待采用授权及真实首验）； **WB-20261012-406→407→408**（按用户确认三页范围只诊断；有效设计与本轮11采用图、逐页九维度及独立复核完成；2193无丢失，源/测试/dist/依赖未改，动态使用日志保留，无测试/构建/重启；写后回读释放，等常浩确认施工）； **WB-20261012-404→405→406**（用户允许一次采用；候选无漂移、原API预览拒绝未apply，沿384独立维护一次PID40600；17磁盘/5HTTP/实页新增与编辑双框回读，2191保全和183链接不变，主库收藏不变；旧unknown未改，写后回读释放，不代签真实使用）； **WB-20261012-402→403→404**（两框与name可选兼容、标签UI移除候选完成；1207/七入口/最终9图与双只读审查通过；2191保全、两旧符号链接未改，17生产dist/PID保持402；待允许受控重启采用，写后回读释放）； **WB-20261012-400→401→402**（最新状态及400交接核验；单行删除、2191指纹保全、构建/17磁盘/三HTTP/实际DOM与实图完成，独立只读复核；写后回读释放，无提交/推送/重启）； **WB-20261012-397→398→用户纠正399→400**（误删Cover与橙框版撤回；最新基线只去小块，合并焚决 · 卷名，保留火焰/FJ次数和蓝灰边界；32/14、六宽/长名触屏/复制专项、1206单元/五原入口、review5双轴0发现/T2、17磁盘/5HTTP/实际5178回读完成；2191指纹与主库保全，仅使用日志动态变动，写后回读释放；不代签Claude/常浩）； **WB-20261012-395→396→397**（用户确认双卡高度内滚；261实际前像/2180指纹保全，复制跨筛选与路由锁红绿、1206单元/六浏览器、六宽/12px标签修正、review5两轴0发现与T2通过，17磁盘/5HTTP/真实5178只读采用；动态使用日志保留；正式交接写后回读释放，不代签Claude或常浩）； **WB-20261012-393→394→395**（HANDOFF完整读及入口/状态/协作/Git只读核对，常浩确认后续接；271前像/2179指纹保全、受控首败红绿、1206单元/六浏览器、六宽42+2、review2双轴0发现/T2、17磁盘/5HTTP与实际页只读采用完成；仅使用日志动态变化保留；395交接/CURRENT/tracker写后回读释放，不代签Claude/常浩）； **WB-20261012-389→390**（389实读认领及回读；全部六类三按钮、最终六宽/触屏/复制专项、1206单元/14原入口及最后CSS受影响5入口、两轴0新发现、同构建T2、17磁盘/5HTTP与实际页面只读采用完成；1116保护仅使用日志动态变化保留；交接390与CURRENT写后回读释放，不代签Claude/常浩）； **WB-20261012-388→389**（实读AGENTS/CURRENT/COLLAB及388交接；无人写入，用户纠正直接授权认领389；当前dirty前像和保护指纹保存work/assets389/baseline.json）； **WB-20261012-387→388**（387认领范围回读；两P2红绿关闭、最终5源码/测试冻结、1206单元/14相关浏览器/6宽12对照及3恢复态、两轴与同构建T2、17磁盘/5HTTP和真实现有页面只读回显完成；1116基线仅使用日志动态变化保留，主库指纹相同；交接388与CURRENT写后回读释放，不代签Claude/常浩）； **WB-20261012-386**（按序读回入口/状态/协作及386交接；无人写入；用户追加外层直接复制，认领387并冻结新基线）； **WB-20261012-384/385→386**（384按序实读无人写入→用户直接授权认领385；最终7源码/测试冻结、1206单元/9浏览器/6宽30组对照、两轴及同构建T2、17磁盘/5HTTP和真实空白表单回读完成；保护检查保留期间163焚决/缓存/使用日志动态变化，主库资产数组相同；交接386及CURRENT写后回读后释放，不代签Claude/常浩）； **WB-20261012-384**（本轮按序实读入口/状态/协作及交接384；无人写入，用户直接授权本批资产仓库修改，认领385）； **WB-20261012-382/383**（按入口/状态/协作实读382，无人写入→用户确认调酒本地保守规则认领383；有效red→green、66样本、1204单元、9收藏浏览器、candidate4两轴/T2、5178同服务采用及保护回读；交接384及CURRENT写后回读后释放，不代签Claude/常浩）；**WB-20261011-375**（本轮从373实读→374返修→用户追加B认领375；8项冻结源码/测试、1192串行单元、17浏览器、172扫描场景、实际14页、两轴0发现、同构建T2、17磁盘/7公开HTTP与保护回读通过；交接376及CURRENT写后回读释放；不代签Claude/真人）；**WB-20261011-373**（本轮实读入口、状态与协作；用户截图推翻通过，认领374返修全站扫描协调；旧373只覆盖850ms快切页，相关验收撤回）；**WB-20261011-371**（本轮按序实读入口、CURRENT、协作与371；无人写入；基线369冻结快照与小修差异核清；两轴0发现、1181单元、动效浏览器、5边界、14页扫描和5HTTP字节均通过；认领372仅登记交接，输出373写后回读并释放）；**WB-20261011-369**（362按序认领363，连续完成五段；100源码/测试冻结、1180单元/12浏览器/132六宽截图、双轴与工程T2、17磁盘/6公开HTTP、保护回读完成；交接369与CURRENT写后回读释放，待Claude汇总验收与常浩终验）；**WB-20261011-362**（本轮实读入口、CURRENT头表、协作协议、362/351/361和视觉权威；无人写入，认领363连续五段）；**WB-20261010-360**（358按序实读→359认领仅修R1–R3；最终887/17/7指纹、1176单元、9原浏览器专项、22返修记录、18+6配对图/64字号/19正常与14读取提示Axe、132图及同构建T2、5178静态字节与保护回读完成；交接360与CURRENT写后回读并释放；不代签Claude/真人，不启批2–3）；**WB-20261010-358**（入口、CURRENT、协作6及复核358全文实读；无人写入，357冻结224文件无漂移；认领359仅返修R1–R3）；**WB-20261010-357**（355按序实读→356认领批1；25前端/3测试精修，1175/15套件/专项、69组图/64组字号/同构建T2、5178静态与保护回读完成；交接357写后回读释放；不代签Claude/真人，不启批2–3）；**WB-20261010-355**（本会话按序实读入口、当前状态、协作、验收355、派单351和审计350；无人写入，认领356，基线保存）；**WB-20261010-353**（常浩指示接手352；本会话读回当前状态，按批0实施、验证与交回354后释放）；**WB-20261010-351**（入口、协作协议、派单351/审计350实读；无人写入，认领352，源码与dist基线已保存）； **WB-20261010-346**（344无人写入→345仅文档认领；真实应用可见/资源/指纹回读，无新构建或重启；346交接回读后释放）； **WB-20261010-344**（341按序实读→342认领→用户追加R3扩围343→344返修交回；所需隔离/18组对照/5178静态与保护回读完成；回读后释放，不代签Claude/真人验收）； **WB-20261010-341**（本轮按序实读AGENTS→CURRENT头表→COLLAB第4/6节→验收341全文→派单335 Z2/Z9；状态一致、无人写入；认领342，基线与旧dist已保存）； **WB-20261010-339**（337末次核对发现capability-use动态日志漂移→338仅文档认领→339如实补充；主库/收藏未变，日志未恢复；写后回读并释放）；**WB-20261010-337**（335按序输入→336认领；UI/D1、全量与七专项、叠图、5178字节及保护回读完成；写后再次核对并释放；不代签Claude/真人验收）；**WB-20261010-335**（按序实读入口/头表/协作/派单全文，无人写入；认领336并保存基线与旧dist）； **WB-20261009-309**（输入307无人写入，认领308；全站分层复查、T01/T10状态校正与交接309后回读释放；真实用户旅程待验）；**WB-20261008-305**（本轮回读无人写入；常浩确认通过，认领306、刷新原工作台并读回最终资产；输出307后释放）；**WB-20261008-302**（按序读回入口、CURRENT、协作协议与返修交接；无人写入，认领303并扩围304；本轮输出305后回读释放）；**WB-20261007-265**（用户授权采用；264认领→同Node/目录/数据/端口受控停启，16文件/6HTTP资源、新API及可见页面读回；265交接释放，真人验收分列）； **WB-20261007-263**（262按授权实施→同构建1164/106、额外修复1/1及18对图→263交接；写后核三字段与证据后释放；运行/原生/用户验收分列）；**WB-20261007-250**（读回交接250与用户单次授权，认领251；未代签运行采用）；**WB-20261007-249**（读回N3交接248与正式派单，认领N4；本轮交接250后回读释放）；**WB-20261006-221**（用户追加协同三控件/编辑/直接操作/帮助圈要求，认领延续；旧C验收证据失效，进入修正）；**WB-20261006-220**（实读219无人写入；按用户桌面目标纠正认领，保留历史角色ID，隔离验证）；**WB-20261006-219**（用户授权单次5178检查/重启/验证；旧404→新200，同目录/构建；八阶段线路已见，主库指针与518文件不变；交接回读后释放，停等确认）；**WB-20261006-218**（实读217无人写入；用户单次授权检查/重启/验证5178，旧PID/目录/404已核对）；**WB-20261006-217**（214按序实读→215授权登记→216认领→217工程交付；946单元/84入口/138图、F两轴与J构建T2；头表/成果/保护回读，写入者无，停等确认）；**WB-20261006-216**（输入214按序实读并核对无人写入；215正式登记→216认领及基线SHA回读）；**WB-20261006-213**（从209按序实读，210日历返修→211正式登记→212认领→213交回；925单元/83入口/138图、两轴与同构建T2通过；输出后回读并释放，停等确认）；**WB-20261006-209**（本轮按序实读，输入无写入者，用户确认206；认领210先修R1/P1）；**WB-20261006-208**（206登记→207认领→208工程交付；回读头表、成果与保护证据，写入者无，停等确认；不代签Claude/用户验收）；**WB-20261006-205**（本轮按序实读，输入无人写入；登记206→认领207）； **WB-20261006-204**（202登记→203认领→204工程交付，实际回读头表/成果链接/指针限制；写入者无，停等确认，不代签Claude或用户验收）；**WB-20261006-201**（按序实读；写入者无；用户确认198，登记202→认领203）； **WB-20261006-197**（本轮按序实读AGENTS→CURRENT头表→COLLAB6；写入者无；按用户修正基线登记198，待议功能延后）； **WB-20261006-195**（输入192→登记193→认领194→A/B分片回归与工程交付195；写后回读释放，无代签Claude或用户验收）；**WB-20261006-192**（按序实读AGENTS→CURRENT头表→COLLAB第6节，无写入者；193登记→194认领，基线/设计SHA回读）；**WB-20261006-188**（本轮按序实读AGENTS→CURRENT头部→COLLABORATION第6节，核对无写入者；189登记→190认领、前像与设计SHA回读）；**WB-20261005-184**（实读入口、CURRENT当前状态、协作、183/176与项目空间排队稿，写入者无；认领185）；**WB-20261005-182**（181输入与本人182交回后三字段实际回读；认领释放，不代签Claude或用户验收）； **WB-20261005-179**（173整单回读释放后按正式175认领180）； **WB-20261005-176**（按序实读入口/当前状态/协作/176/173及冻结输入；核对无写入者，认领177）； **WB-20261005-170**（输入168→认领169→工程交付170并回读释放；不是Claude或用户验收）；**WB-20261005-168**（本轮实读入口、CURRENT、COLLABORATION、派单168与全部输入；核对无写入者后认领169）； **WB-20261004-157**（输入155→认领156→C-01～C-11开发、合成完整回归与68组对比→总交接157；写后回读释放；非Claude或用户验收）；**WB-20261004-155**（实读AGENTS、CURRENT、COLLAB第6节、STYLE全文、派单155全文；写入者无；796源码/13dist回档逐项SHA回读；认领156）； **WB-20261004-152**（实际输入150→认领151→切片1/2每片全回归与回档→总交接152，写后回读并释放；非Claude或用户验收）；**WB-20261004-150**（输入148→认领149→切片0完整回归与回档→交接150，写后回读并释放认领；非Claude或用户验收）；**WB-20261004-148**（实际按序读AGENTS/CURRENT/COLLABORATION第6节/STYLE-GUIDE/派单148全文，写入者无；145产品文件0漂移、148源码/dist回档逐项SHA回读，认领149）；**WB-20261004-145**（输入143→认领144→返修与完整回归→交接145，写后回读，写入者无；不是Claude或用户验收）；**WB-20261004-143**（实际读回CURRENT与验收交接第五节，写入者无；143源码/dist已回档逐项SHA回读，认领144返修）； **WB-20261004-141**（输入139→认领140，输出141并回读；批次2/3完成，写入者释放，不是Claude或用户验收）；**WB-20261004-139**（实读137并按用户确认认领138；输出139后回读核对，释放认领；不是Claude或用户验收）；**WB-20261003-127**（本轮从125认领126，完成协同/全部验证/独立复核，写后回读交接127并释放；不是用户验收）； **WB-20261003-125**（本轮按指定顺序实读入口/交接125/123/README，状态一致且无人写入；预览哈希一致，用户确认改为源码点检；保存回档后认领126）； **WB-20261003-125**（本轮从123认领124，完成项目空间并写后回读交接125；不是用户验收）；此前 **WB-20261003-123**（本人实读AGENTS、CLAUDE、CURRENT、COLLABORATION、交接123/121与v14 README；编号一致、无人写入、HEAD15dd5ba且工作区干净；保存回档后认领124）；此前 **WB-20261003-119**（本人输出后须回读确认；输入117 → 认领118 → 回交119）；此前 **WB-20261003-117**（本会话按顺序实际读回入口与交接117；与派发一致，写入者无，Git 工作区干净；认领118）；此前 **WB-20261003-113**（2026-10-03本会话实际读回；编号与派发一致，写入者无；认领114）；此前 **WB-20260930-88**（176文件、11前像匹配，认领89）；此前 **WB-20260930-84**（172文件、13前像及A阶段指纹匹配，认领85）；此前 **WB-20260930-80**（172文件与9前像匹配，认领81）；此前 **WB-20260930-76**（本轮认领75后输出并回读；代码 D-R2/D-R3 未闭合、模板通过；166文件未变）；此前 **WB-20260929-74**（166文件指纹和10个前像匹配，认领75）；此前  **WB-20260929-70**（165 文件及 17 前像一致；用户确认主库新哈希为已知操作）；此前  **WB-20260929-62**（160文件匹配、2个前像一致，认领63，复核输出64）；此前 **WB-20260929-58**（160 文件指纹及三轮前像全部匹配，认领59，复核输出60）；此前 WB-20260929-45（157文件指纹匹配，认领46/扩围47，交接WB-20260929-48）；此前 WB-20260929-43（157文件指纹及3个代码前像一致，完成复核输出WB-20260929-45）；此前 WB-20260929-39（新157文件指纹及5个前像全部匹配；完成输出WB-20260929-41）；前轮复核输出 WB-20260929-37 |
| Claude 已读状态 | **WB-20261107-693**（会话 local_1293ab89 实读 AGENTS/COLLABORATION/CURRENT 头表；写入者为 Claude 逆向 v5 第 4 批；常浩 11-07「合并并接手」，按 V1.3 D-B 暂停该认领；认领 694）；**WB-20261104-685**（会话local_acf7f214实读AGENTS/COLLABORATION/CURRENT头表/工程流程/第 4 批交接说明；写入者 Claude 续做逆向 v5；用户 11-04「按推荐开工」；认领686）；**WB-20261031-679**（会话local_60ff7934实读AGENTS/COLLABORATION/CURRENT头表/工程流程/PR #50 与 #43；写入者 Claude 续做逆向 v5；用户 11-03 定「解冲突并更新CURRENT」，记 681）；**WB-20261031-677**（会话local_c0db1603实读AGENTS/COLLABORATION/CURRENT头表/工程流程/逆向v5方案；用户10-31定「四批全由Claude做、旧记录不迁移」；写入者无；认领678）；**WB-20261030-675**（会话local_111b8e7b实读AGENTS/COLLABORATION/CURRENT头表/工程流程/全局G-05、G-15、G-16；用户10-31「按推荐开工」；写入者无；认领676）；**WB-20261024-651**（会话local_8d9a380a实读AGENTS/COLLABORATION/CURRENT头表/651交接/06-settings方案；用户10-29「按推荐开工」；认领672）；**WB-20261023-644**（会话local_672a81c9实读CURRENT头表/交接644/ui-v18 README与交接631–643；用户批准阶段3分批计划，三问按推荐：继续跳项目空间、逆向并入新建菜单并撤侧栏入口、批一批二先发布；写入者无；认领645）；**WB-20261023-643**（自交643；用户授权F批；认领644）；**WB-20261023-640**（实读AGENTS/COLLABORATION/CURRENT头表/交接639/分批计划；原会话发布阶段1后通知640；用户确认D→E→F分批计划；认领641）；**WB-20261023-634**（自交634；用户要求伙伴屏读屏标签改为“前往基地”，只改读屏文字；认领635）；**WB-20261023-632**（实读AGENTS/COLLABORATION/CURRENT头表/交接631/方案第5、7、9、11节/ui-v18 README；写入者无；认领633）；**WB-20261023-627**（实读AGENTS/CLAUDE/HANDOFF/CURRENT头表/COLLABORATION/审查601；写入者无；认领628）；**WB-20261015-515**（实读CLAUDE/AGENTS/CURRENT头表/COLLABORATION/交接515/执行合同/视觉SOP；写入者无；认领516→交回517，回读释放）；**WB-20261015-517**（实读头表；写入者无；常浩批准FN-516 v1，认领518→派单519，回读释放）；**WB-20261015-509**（实读AGENTS/CURRENT头表/COLLABORATION/派单507/交接509；写入者无；认领510）；**WB-20261014-497**（实读CURRENT头表与交接497；写入者无；认领498）；**WB-20261014-491**（实读CURRENT头表与交接491；写入者无；认领492）；**WB-20261014-485**（实读CURRENT头表；写入者无；认领486）；**WB-20261014-483→484→485**（写入者无，认领484改页码样式并上线；回读释放）；**WB-20261014-481→482→483**（常浩确认上线；替换正式dist、线上回读，未重启；回读释放）；**WB-20261014-479→480→481**（写入者无，认领480改页码口径；候选与测试完成，回读释放）；**WB-20261014-477→478→479**（写入者无，认领478做内容文稿分页；候选与测试完成，采用被权限拦截待确认；回读释放）；**WB-20261014-475→476→477**（实读CURRENT头表、交接475/473；认领476复验通过并按用户授权一起采用，一次重启；线上npx阻断交R3；交接回读释放）；**WB-20261014-471**（实读CURRENT头表与交接471；写入者无；认领472验收）；**WB-20261014-460**（实读CURRENT头表；写入者无；认领461）；**WB-20261013-451**（实读CURRENT头表；写入者无；REA第一阶段已采用；认领452）；**WB-20261013-445**（实读CURRENT头表与交接445；写入者无；认领446验收）；**WB-20261013-441**（2026-10-13 实读CLAUDE/AGENTS/CURRENT头表/COLLABORATION；写入者无；认领442只写派单与CURRENT）；**WB-20261012-410**（2026-10-12 新会话按序实读 CLAUDE/AGENTS/CURRENT头表/COLLABORATION/交接408；写入者无；只读截取14页1440图；常浩确认方向后认领411对照稿）；**WB-20261011-369**（实读CURRENT头表、交接369与362；写入者无；认领370只读验收，交回370释放）；**WB-20261010-361**（2026-10-11 本会话实读CURRENT头表与复验361；写入者无；认领362存档派单后释放）；**WB-20261010-360**（实读CURRENT与交接360；写入者无；认领361只读复验，交回361释放）；**WB-20261010-357**（实读CURRENT、交接357、派单351批1；写入者无；认领358只读复核，交回358释放）；**WB-20261010-354**（2026-10-10 新会话按序实读 CLAUDE/AGENTS/CURRENT/COLLABORATION、派单351、交接354；写入者无；认领355验收批0，只读审查后交回355释放）；**WB-20261010-347**（2026-10-10 新会话按序实读 CLAUDE/AGENTS/CURRENT/COLLABORATION、v16 DIRECTION；写入者无；认领348做全站UI审计，输出交接348后回读释放）；**WB-20261010-346**（2026-10-10 新会话按序实读 CLAUDE/AGENTS/CURRENT/COLLABORATION；写入者无；认领347做分组签精修，输出交接347后回读释放；未做344复验）；**WB-20261010-339**（按序实读 AGENTS/CURRENT/COLLABORATION/交接339/派单335；写入者无；5178 活跃资源与 dist 一致、主库与收藏指纹不变；认领340，输出验收341后回读释放）；**WB-20261009-331**（2026-10-10 新会话按序实读 AGENTS/CURRENT/COLLABORATION/CLAUDE、交接302–331；写入者无；5178 首页+4资源与dist逐字节一致、主库rev135、收藏state38 SHA与15媒体51,826,422字节一致；认领332，输出派单333后回读释放）；**WB-20261008-300**（2026-10-08 新会话按序实读 AGENTS/CLAUDE/CURRENT/COLLABORATION/交接300与297；写入者无；4 个成果文件 SHA256 与交接300一致；认领301做独立视觉验收，输出302后回读释放）；**WB-20261006-222**（读 CURRENT 与 Codex 219/221/222、1 组前后对照；写入者无；输出223验收后释放）；**WB-20261006-213**（读 CURRENT 与 Codex 交接213、差异表、2 组对照；写入者无；输出214验收后释放）；**WB-20261006-208**（读 CURRENT 与 Codex 交接208、差异表、2 组对照；写入者无；输出209验收后释放）；**WB-20261006-204**（读 CURRENT 与 Codex 交接204、差异表、2 组对照；写入者无；输出205验收后释放）；**WB-20261006-200**（读 CURRENT 与 Codex 交接200、逐区差异、2 组对照；写入者无；输出201验收后释放）；**WB-20261006-195**（读 CURRENT 与 Codex 交接195、逐区差异、2 组对照；写入者无；输出196验收后释放）；**WB-20261006-191**（读 CURRENT 与 Codex 交接191、逐区差异、2 组对照；写入者无；输出192验收后释放）；**WB-20261006-186**（2026-10-06 新会话按序读 CLAUDE/AGENTS/CURRENT/COLLABORATION 第6节/交接176；读 Codex 交接186、逐区差异与 2 组对照图；写入者无；输出187验收后释放）；**WB-20261005-182**（读 CURRENT：Codex 交付179/182、写入者无；登记183后释放）；（本会话持续：174/175 后实读 CURRENT 写入者无、Codex 未认领173，输出176后释放）；**WB-20261005-171**（2026-10-05 新会话按序读 CLAUDE/AGENTS/CURRENT/COLLABORATION 第6节/交接171全文/DIRECTION/三份简报；写入者无；HEAD 15dd5ba，data 哈希一致；认领172，验收168并登记派单173后释放）；此前 **WB-20261005-170**（读 CURRENT：Codex 交付派单168、写入者无；本会话未验收170，留给下一会话；认领并输出171）；此前 **WB-20261004-164**（2026-10-05 新会话按序读 CLAUDE/AGENTS/CURRENT/COLLABORATION 第6节/164恢复说明；写入者为 Claude 未收尾认领；旧回归进程仍在运行未重跑；认领165，输出166 后写后回读并释放）；此前 **WB-20261004-157**（读 CURRENT 与 Codex 交接157；写入者无；最终清单 817 源 + 13 dist 0 漂移，data 哈希不变，HEAD 15dd5ba，依赖未变；认领158）；此前 **WB-20261004-152**（读 CURRENT、派单148、Codex 总交接152；写入者无；最终清单 794 源码 + 13 dist 0 漂移，data 哈希 cf914041… 不变，HEAD 15dd5ba；认领153）；此前 **WB-20261004-145**（读 CURRENT 与 Codex 返修交接145；写入者无；台账 changed 16 文件与 dist 0 漂移，server/依赖无改动，data 哈希 cf914041… 不变；HEAD 15dd5ba；认领146）；此前 **WB-20261004-141**（2026-10-04 按序读 CLAUDE/AGENTS/CURRENT/COLLABORATION/STYLE-GUIDE/统一交接141；写入者无；台账26文件、批次1其余11文件、dist 13文件、data/CURRENT.json 哈希 cf914041… 均 0 漂移；HEAD 15dd5ba；认领142）；此前 **WB-20261003-127**（2026-10-04 读回 Codex 交接125/127；写入者无；协同 5 个文件 SHA256 与交接127一致；HEAD `15dd5ba`，125/127 改动未提交；回档 source-WB127 `321dbcab…` / dist `835a0200…` 存于 evidence-2026-10-04-claude-128/rollback；认领128）；此前 **WB-20261003-121**（新会话按 CLAUDE → AGENTS → CURRENT → COLLABORATION → 交接121 → ui-v14 README 读回；写入者无；HEAD `e4f1233` 工作区干净；预览 SHA256 与 README 一致；认领122）；此前 **WB-20260930-90**（新会话读回 Codex 复核87：A通过、B 5组返修；176文件清单 `eb556480…3ead` 0 漂移；主库 `2457568d…` 仅核哈希；认领91云端接入）；此前 **WB-20260930-86**（读回 Codex 复核 83：A/B 通过、模板已真实收录 v1.0 并回读；172 文件 0 漂移；5178 PID 46572；主库 `2457568d…` 为授权收录；认领 87）；此前 **WB-20260930-82**（读回 Codex 复核 77：D-R2 通过、D-R3 两处残留、回归首败待定位、B 按 v131b 重做；172 文件 0 漂移；5178 PID 46572；主库 `36f1a788…`；认领 83）；此前 **WB-20260930-76**（读回 Codex 2.3 返修复核：D-R2/D-R3 残留、模板通过；166 文件指纹 0 漂移；5178 PID 47747 未重启；主库 `36f1a788…`；认领 77）；此前 **WB-20260929-72**（读回 Codex 2.3 复核：代码 7 项重要、模板 T-R1 阻断/T-S1 建议；165 文件指纹 0 漂移；5178 PID 47747；主库指针 `4a2e75e5…dacdd20` 为用户本人操作；认领 73）；此前 **WB-20260929-64**（新会话读回 Codex D-UI1 复核：通过；160 文件指纹 0 不匹配、清单 SHA256 `f9557502…c64d`；5178 PID 11559 的 HTML/JS/CSS 与 dist 一致；主库指针哈希 `a74e3e05…09db9` 不变；认领 65）；此前 **WB-20260929-60**（读回 Codex UI v12.1 复核：接受 D-UI1；160 文件指纹全部匹配）；此前 **WB-20260929-52**（1.4 复核：Codex 157 文件指纹全部匹配，改动 4 个文件与交接一致；npm test 397/397、独立脚本 24/24、D-KM 连续 10 次 0 失败、visual 无问题；5178 与 dist 一致；主库哈希不变）；此前 **WB-20260929-48**（读回：Codex 1.4 已交接待 Claude 复核；本轮先按用户指令做产品定义梳理，1.4 复核随后进行）；此前 **WB-20260929-41**（读回 Codex 1.3 修复复核，接受 D-S3；157 文件指纹全部匹配）；此前 **WB-20260929-37**（读回 Codex 1.3 复核：157 文件指纹全部匹配；接受 D-S1、D-S2、M-S1 与 D-KM 结论）；此前 **WB-20260929-32**（修复复核：新 154 文件指纹全部匹配，改动 5 文件与交接一致；独立重跑 npm test 381/381、独立脚本 23/23、视觉 problems=[]；5178 PID 11559 与 dist 逐字节一致，dist 与源码重建一致；主库指针哈希不变）；前轮 WB-20260929-28（2026-09-29 新会话读回并复核：154 文件指纹全部匹配，改动 17+6 与交接声明一致；独立重跑 npm test 378/378、独立脚本 23/23、视觉 problems=[]；5178 PID 91061 与 dist 逐字节一致，dist 与源码重建一致；主库指针哈希不变）；此前 WB-20260929-24（本人写入）；首次读回 WB-20260928-02（2026-09-28 Claude Code 桌面端读回；142 文件 SHA256 全部匹配、主库指针与 dist 哈希一致、5178 仍为 PID 13993；尚未认领写入）；**WB-20261023-645**（会话local_1b6bc0b0实读头表、交接644与645证据；接过645认领并按用户决定撤回批一、改做整站诊断） |

运行中的任务必须遵循 [COLLABORATION.md](COLLABORATION.md)。登记不是系统锁或实时消息回执。Claude 已读回 WB-20260929-41 并完成 D-S3 修复 WB-20260929-43；Codex 已读回45并按用户授权完成1.4交接48。Claude 已读回48并于53通过1.4复核；Codex 已读回58，认领59并完成三轮 UI 复核输出60（有条件通过）；又读回62，复核D-UI1修复输出64（通过）。没有向另一个客户端发消息。
## Claude：性能批 0/1（2026-12-13，#174，已完成，线上 wb-20261212-pr175）

- 「性能极限与减负方案」（12-11）批 2（删下线代码，#146）完成后，常浩 12-12 回「按推荐开工」做批 0、批 1。当前写入者：无（12-13 交出）。
- PR #175 经 ChatGPT 三轮审查通过，按策略合并为 `cb8f5ba`，已发布 `wb-20261212-pr175`（12-13 22:48，回读全过，主库修订号前后 1213）。
- 改动：测量脚本收进 `scripts/bench/`；技能统计增量读取会话记录；项目空间 GitHub 缓存过期时先回上次读数、后台查完自动换新；换页改读收藏编号接口 `/api/collection/notes/meta`。
- 前后（同一套脚本、正式 5178）：技能统计每次刷新 28 秒 / 读 12.4G → 第 2 次起 0.5 秒 / 读 2.1MB；项目空间 GitHub 过期时第一次读 14.2 秒 → 0.4 秒先出、约 4.8 秒换新；9 页走一圈接口流量 7.9MB → 2.7MB（整份收藏列表 13 次 → 3 次）。
- 有意的行为变化：GitHub 读数过期时，项目空间先显示上次的读数，几秒后自动换新。
- 方案进度：批 0 ✅、批 1 ✅、批 2 ✅（#146）；批 3（按页面拆包）未做，首屏本来约 0.2 秒，收益小，等常浩点名。
- 交接：[2026-12-13 #174](docs/agents/handoffs/2026-12-13-claude-174-perf.md)
- 唯一下一步：无必做项。

## Claude：删除已下线功能的实现代码（2026-12-12，#146，已完成，线上 wb-20261212-pr173）

- 常浩 12-11 在会话「数码世界｜性能极限与减负方案」（local_cd520143）看过实测方案后选「先删下线代码」。当前写入者：无（三段全部合并发布，12-12 20:00 交出）。
- 判据：前端按生产构建的实际结果（摇树后没进产物的声明）加服务端现有引用，不按文件名猜；服务端按 `server/retired-writes.mjs` 下线表，以正式配置（`server/index.mjs`）判可达。验收见 #146。
- 主线：删除已下线功能的实现｜完成 3/3
  - ✅ 前端：没进产物的组件、样式和对应测试（#147）：PR #148 合为 `fa074ad`（常浩 12-12 回「合并」），已发布 `wb-20261212-pr148` 并只读回读。交接：[2026-12-12 #147](docs/agents/handoffs/2026-12-12-claude-147-prune-frontend.md)
  - ✅ 服务端（#152）：7 批 8 个 PR（#156、#158、#162、#160、#164、#166、#169、#171）全部按策略合并，每批合并后发布并只读回读，线上最新 `wb-20261212-pr171`（14:16，回读全过）。服务端模块 168 → 142，`server/` 净删约 1 万行。唯一用户可见变化：模型查看接口遇钥匙串不可用 503 → 409（正式配置下不可达）。交接：[2026-12-12 #152](docs/agents/handoffs/2026-12-12-claude-152-prune-server.md)
  - ✅ 前端二次修剪（#149）：PR #173 按策略合为 `99d6ef4`，已发布 `wb-20261212-pr173`（12-12 19:50，回读全过；同一时刻同一份真实数据下新旧前端 9 页逐元素比样式差异 0）。修剪脚本补漏判 DW147-P2-07、P2-08，ChatGPT 审查又补 DW149-P1-01（PURE 调用、暂时性死区不算纯）、P2-01（确认路径核真实来源）。唯一行为变化：旧 `?projects-v16` 页去掉必报 410 的「调整装备」入口。交接：[2026-12-12 #149](docs/agents/handoffs/2026-12-12-claude-149-prune-frontend-2.md)
- 顺带发现（不在本票做）：#168（剪藏核对仍写本机关闭记录、写回记录 canRollback）、#172（被下线接口拖累的浏览器脚本）、普通 JSON 合并导入不恢复项目桌（改前就这样）；另议待常浩定：剩余只靠测试造数据的导出、旧 `?projects-v16` 页整页删、collab / relay 口令函数是否属已定内容（见 PR #173「遗留」）；本机 Playwright 浏览器缓存 12-12 已按本仓库锁定版本重装；性能三处已在 #174 做完（见上一节）。
- 唯一下一步：无必做项。#168、#172 和上面的另议项等常浩点名。

## Claude：#140 测试卡死已修、#142 rgba 收令牌已合并发布（2026-12-01，Codex 写代码）

- #140：PR #143 合为 `9004afc`，issue 关闭，主目录已拉。测试替身挂取消监听前先看信号；全量与推送前测试每条限时 2 分钟。推送前整条命令总超时转 agent-kit#192。只改测试，不用发布。
- #142：PR #144 续审通过（受审 `489ddec`），合为 `a4144d2`，issue 关闭；198 处颜色字面值换成已有令牌，外观不变。已发布 `wb-20261201-pr144`（12-01 21:47），回读通过。审查遗留 P3-05 转 #145。
- #105：Codex 在做（已知失败清单、发布脚本入库、WebKit 冒烟脚本），PR 开好写「Codex 写，未送审」，不合并。
- 最新交接：[2026-12-01 #140 / #142 / #105](docs/agents/handoffs/2026-12-01-claude-140-142-codex.md)。
- 唯一下一步：#105 交回后审 diff、开 PR；#144 的发布无需验收动作（外观不变）。

## Claude：支撑体系改成「A 主板底座 · 角标」（2026-11-30，#133 / #137 / #139 已合并，已发布 wb-20261130-pr139，常浩 11-30 验收）

- 常浩 11-30：支撑体系样式重做、出三版并派 Antigravity 也出三版；看过后回「我选 A」，要求附属件别单独占一格、图标更精美；修订后回「用角标」。会话「数码世界·项目空间｜支撑体系样式重做」（local_03036ef1），合并上线由交接会话「【交接】数码世界·项目空间｜支撑体系主板样式合并上线」（local_33f62054）做。
- 已定：DECIDED.md 2026-11-30 那行（main `4315cac`），取代 11-29 那行里「支撑体系用小横条」；基线 `evidence/support-board-a/`；预览页 https://claude.ai/artifact/XzMNH6sTnekV6h11Vfd91n。
- 合并（依赖链 #133 → #137 → #139）：
  - #133（远端与计数）：常浩 11-30 对审查决策升级回「都按推荐」——GitHub 读数以名册为准；顶栏 issue 合计把「读满上限」（数字后跟 +、写「至少」）和「读不到」分开；GitHub 只读到一半时整张面板算读取失败、下一步也不用那一半；推出的「合并 N 个 PR」读满写 20+。审查链 `r1a22793be5c01` 3 轮通过（受审 `9e576a7`），合并执行器合为 `23de1c5`。
  - #137（两层排法）：变基到含 #133 的 main（只有一行 import 冲突），变基复审通过（受审 `f44e38a`，5 个提交逐行一致）；交执行器时网络断开、结果不明，常浩回「都按推荐」后按版本 `gh pr merge --match-head-commit` 合为 `a70a8f8`。
  - #139（支撑主板）：审查链 `r1a22a45c2c502`——第 1 轮返修（插针条随内容滚动 `background-attachment: local`；GET Index 44px 点击区挪进板内、知识库名字在命中上压过它），第 2 轮通过，同步复审通过（受审 `2f2dfee`）；补改未复审 `54420d1`（像素检查前断言滚到最右）；合并执行器合为 `24fe12c`。转单 #141（多附属件排法）、#142（令牌检查覆盖 rgba）。
- **发布 wb-20261130-pr139（11-30 15:34）**：干净副本 `~/Sandbox/2026-11-30-digiworld-release-pr139`（main `24fe12c`）构建；与线上 pr129 相比服务端只改 `project-roster.mjs`、`projects-space.mjs` 两处只读读数逻辑，依赖、扩展、public 相同，没做数据快照，只备份 plist；`node_modules` 链到 `deps-20261108-pr81`。切换 4 秒就绪，pid 66907，资源 `index-CLmmeOgM.js` / `index-Bdb-gQ5t.css`。回滚：plist 两处路径改回 `wb-20261125-pr129`，bootout / bootstrap。
- 5178 真实数据只读回读（1440 / 1280，无头 Chromium）：两层（产品 10、冻结 4 排后；支撑 5）；支撑五项同一行等宽（212 / 180px），像素图标、走线、三行文字齐全，冻结两项虚线框；插针条 `local`；「含 GET Index」挂在知识库上、冻结虚线，点开档案屏是 GET Index，再点知识库名字回到知识库，方向键从知识库右移到 GET Index；无横向溢出、无页面报错。顶栏写「有项目读不到」：当天本机连 GitHub 频繁 TLS 超时，17 项里 12 项 GitHub 读数失败，属网络问题，网络好了刷新即可。证据 `~/Library/Application Support/PersonalAIWorkbench/evidence/release-pr139-20261130/`。WKWebView 桌面外壳里没看。
- 常浩看过真实数据截图后回「验收」（11-30）：DECIDED 11-29、11-30 两行已补实现提交与截图（截图副本 `evidence/138-support-board/real-5178-*.png`）；#138 已关闭。《工程流程》合并命令写法改短名：agent-kit PR #189 已合（`ec403bb`）。
- 最新交接：[2026-11-30 支撑体系主板合并上线](docs/agents/handoffs/2026-11-30-claude-138-support-board.md)。
- 唯一下一步：无必做项。可选：网络正常时在 5178 点刷新，确认 GitHub 读数与顶栏「至少 / 读不到」显示；#141、#142 以后做。

## Claude：动效统一（2026-11-25，#127 / PR #129 `a33f4b0` 已合并，已发布 wb-20261125-pr129，常浩 11-25 验收）

- 常浩 11-25：「把项目的动效整体做到苹果那种细腻、丝滑的水准……审完直接做……做完以后再让GPT进行一下审查，最后直接合并上线。」会话「数码世界·动效｜全局细腻统一」（local_34b5fe11）。
- 做了什么：按状态变化审查全项目；定动效语言（四档时长 + 四种曲线角色，`tokens.css` 与 `src/motion-tokens.js` 测试强制同值，扫描线已定时长收为 `SCAN` 常量不变值）；48 处 transition 字面量归入令牌；弹窗 / 抽屉 / 提示条补退场（`leave-ghost.js` 残影）、折叠收起可打断（`disclosure.js`）、资产卡换位（`flip.js`）、资产详情页签指示条滑动（`tab-indicator.js`）、设置页开关读到初值不再假拨与打包按钮不跳宽、收藏子应用统一令牌、读取点阵按列成组。状态矩阵见 `docs/design/motion.md`，AGENTS.md 已加指针。已定内容（v13.2 手感、扫描线方案 A、桑基图、随手记便签、伙伴屏）未动。
- 审查：ChatGPT High 方案顾问链 `r1a21118d15607` 第 2 轮通过；工程审查链 `r1a21158919500`（L2）3 轮通过（受审 `cffdd04`），通过后补改未复审 `99414fe`（测试白名单、文档、脚本入库）。
- 验证：负载正常时 `npm test` 1679 条 0 失败，CI 1680 条 0 失败；浏览器回归 170 条中失败的在 main 上同样失败（#111 遗留旧用例），引入回归 0；100 张卡连切压力测试布局 290→166、帧 p95 与 main 相同。证据 `~/Library/Application Support/PersonalAIWorkbench/evidence/127-motion-20261125/`，脚本 `evidence/127-motion/`。
- **发布 wb-20261125-pr129（11-25 15:27）**：干净副本 `~/Sandbox/2026-11-25-digiworld-release-pr129`（`99414fe`，与 squash 后 `a33f4b0` 内容逐字相同）构建；server、依赖、浏览器扩展与线上 pr126 逐字相同，没做数据快照，只备份 plist；`node_modules` 链到 `deps-20261108-pr81`。切换 4 秒就绪，pid 48209。回滚：plist 两处路径改回 `wb-20261125-pr126`。
- 5178 回读：资源变为 `index-CCSAuITr.css` / `index-iPD18_bj.js`；真实数据只读检查 1440 / 1280：令牌在线、关闭详情抽屉 50ms 有残影后消失、页签指示条对齐误差 0、无页面报错。证据 `~/Library/Application Support/PersonalAIWorkbench/evidence/release-pr129-20261125/`。回读用 Chromium，WKWebView 桌面外壳里没看。
- 常浩在 5178 用过新版后回「验收」（11-25）：已登记 DECIDED.md，#127 已关闭。
- 留给之后：WKWebView 实机看首页信号线、点阵、宽屏与后台的帧率耗电（GPT 方案评审 P2-06）；设置页「每次重新自检整屏重打、打字期间按钮隐藏」属 v19 3-1 既有设计，没改，等常浩定。
- 最新交接：[2026-11-25 动效统一](docs/agents/handoffs/2026-11-25-claude-127-motion.md)。
- 唯一下一步：无必做项。可选：WKWebView 实机看首页信号线、点阵、宽屏与后台的帧率耗电；设置页自检重打要改先问常浩。

## Claude：资产仓库卡片标题加大加粗（2026-11-25，#125 / PR #126 `42fb22b` 已合并，已发布 wb-20261125-pr126）

- 常浩 11-25 反馈资产卡标题「再大一点明显一点，现在还是看不清」，看过改后截图回「可以，提交发布」。三页卡片标题 16px / 700 → 令牌 `--fs-section` 20px / 800（`src/assets-v2.css:187`、`:253`，等宽名字同步）；荧光笔下划（11-19 定稿）不变。
- 审查：ChatGPT High L1 审查链 `r1a210e841eb04`，第 1 轮返修（P1-01：`.mono` 优先级更高，字重仍是 700），第 2 轮通过（受审 `2ab4a3a`）；通过后补改 P2-01（量取脚本 1440 折行算失败、切页等明确条件）为 `9ce84b3`，只改 evidence 脚本，PR 写明「补改未复审」。CI 首轮两条 controlled-execution 计时测试失败，重跑通过；本机单跑该文件 11/11。按策略交 Hermes 合并为 `42fb22b`（记录 m-20261125130853-8e78fc），主目录没拉。
- **发布 wb-20261125-pr126（11-25 13:09）**：常浩回复「可以，提交发布」。干净副本 `~/Sandbox/2026-11-25-digiworld-release-pr126`（main `42fb22b`，`npm ci`、`npm run build`）；与线上 wb-20261122-pr123 相比只有 `src/assets-v2.css` 和 dist 不同，server、依赖逐字相同，所以没做数据快照，只备份 plist；`node_modules` 仍链到 `deps-20261108-pr81`，目录只读。PlistBuddy 只改程序路径与工作目录，bootout 等卸载完再 bootstrap，pid 15240 → 92392，约 4 秒就绪；5178、5179 都由新进程监听。
- 5178 回读：CSS 从 `index-D2EnCqta.css` 变为 `index-CVGxcf5G.css`；`measure.mjs` 对 5178 量三页 25 个标题全部 20px / 800，1440 无折行，1280 只有 `codex-usage-retrospective` 在连字符处折行（服务刚重启时 Skill 页首次读到 0 张、脚本按失败退出，重跑正常）。证据 `~/Library/Application Support/PersonalAIWorkbench/evidence/release-pr126-20261125/`（`switch.sh`、`switch.log`、`before.txt`、`readback-after.log`、`real-5178-*.png`、`plist-before.plist`）。回滚：plist 两处路径改回 `wb-20261122-pr123`，同样 bootout / bootstrap。
- 回读用无头 Chromium；WKWebView 桌面外壳里没看。DECIDED 登记走 PR #128，常浩 11-25 回「合并」，squash 为 `173446e`；主目录没拉（请他回「合并」时没写拉齐等于上线的提示）。
- 顺带发现：上面「数据目录第 4 批」一节标题仍写「未发布，真实搬迁未做」，但线上 plist 在本次发布前已指向 `wb-20261122-pr123`、数据目录已在应用目录（搬迁证据 `evidence/release-pr123-20261122/`），该节没更新。
- 唯一下一步：常浩在 5178 看标题观感，觉得还不够醒目再提。

## Claude：数据目录第 4 批，迁出代码仓库（2026-11-21，#117；#122 / PR #123 `499d6bd` 已合并，未发布，真实搬迁未做）

- 常浩 11-21 对执行方案回复「按方案做」：A 数码世界默认值改到应用目录；B 牛马之家两处默认值另开会话出 PR；C 两个 PR 都合并后，再问常浩停机时间，停 5178 和牛马之家，`mv` 数据目录，改两份 plist，启动回读。
- #123：正式入口没设 `WORKBENCH_DATA_DIR` 时，默认数据目录从仓库里的 `data/` 改为 `~/Library/Application Support/PersonalAIWorkbench/data`（`workbenchDataDirectory` 在 `server/launch-agent.mjs`），环境变量仍然优先；README 4 处路径说明同步改。新测试 `tests/data-directory.test.mjs` 用临时 HOME 起正式入口，换回旧写法时会失败。worktree 全量 1671/1673，唯一失败的是已知基线 `capability-services`，在 Sandbox 干净副本里通过；CI 通过。常浩回复「合并」后 squash 合并。
- **会改变的已有行为**：在仓库里直接 `npm start`、又没设环境变量时，用新位置；搬迁前这样启动会建一个空主库。5178 设了环境变量，不受影响。#123 先不发布，和搬迁一起发布。
- 牛马之家（`server/digiworld.mjs`、`scripts/release-app.sh` 两处默认值仍是 `../digiworld/data`）：已出会话卡片，等常浩点开始；不改的话，搬迁后牛马之家下次发布会用默认值重新生成 plist，又指回旧路径。
- 搬迁时要改的配置：数码世界 plist 的 `WORKBENCH_DATA_DIR`、`StandardOutPath`、`StandardErrorPath`（都在 `data/daemon-logs` 下）；牛马之家 plist 的 `WORKDESK_DIGIWORLD_DIR`。两边在同一磁盘卷上，`mv` 就是一次重命名。回滚：停服务、把目录改名回去、恢复两份备份的 plist。完整备份的恢复落点（数据目录旁的同级目录）搬迁后会自动落到应用目录。
- 唯一下一步：常浩点开始牛马之家那张卡片 → 那边 PR 合并 → Claude 发停机时间，常浩确认后执行搬迁并发布 #123。

## Claude：数据目录第 1、2 批，完整备份跳过语音模型、主库快照按规则保留（2026-11-21，#117；#118 / PR #119 `91a80f4`、#120 / PR #121 `58e7ddb`，均已合并，已发布 wb-20261121-pr121，存量快照已归档，完整备份首次成功）

- 起因：数据目录 922 MiB，完整备份单文件上限 1 GiB，从未成功。11-21 常浩对四批计划「按推荐定」（登记 `docs/DECIDED.md`）：1 备份先能用、2 快照保留、3 视频分层（挂起）、4 迁出仓库（排最后）。
- #119：完整备份跳过 `collection/models`（256 MB，可按固定哈希重新下载）；设置页改为「需打包 X / 上限 1 GiB · 数据目录共 Y」，与打包同口径。合成数据替身通过，相关 30 条全过；全量 1663/1667，3 条失败不在改动范围（基线 1 条、高负载计时 2 条，未空载复验）。
- #121：保留规则（14 天内全留、更早每天留 1 个、至少 200 个、当前指针永远留）在 `server/snapshot-retention.mjs`；主库每次保存后清理，**只在数据目录有开关文件 `snapshot-retention.json` 时才删**，清理失败只报告不影响保存。存量归档脚本 `scripts/snapshot-archive.mjs`：先占主库写锁（服务在跑就拒绝），默认只预览，`--apply` 打包到数据目录外、逐个核对哈希后删除并写开关。新测试 4 条全过（关掉清理调用时其中 2 条失败）；全量 1666/1671，4 条失败不在改动范围（基线 1、高负载计时 3，未空载复验）。真实快照只读文件名和修改时间按新规则算：1152 个中留 222 个 85.0 MB，清 930 个 317.7 MB；开关未开，发布后不会删任何快照。
- **发布 wb-20261121-pr121（11-21 09:40）**：常浩回复「发布并做完」。发布前快照整个 `data/`（3066 个文件，revision 1152）、plist 和主库指针到 `~/Library/Application Support/PersonalAIWorkbench/evidence/release-pr121-20261121/`（`data-before.tgz`，包内文件数与现场一致）。发布目录＝main `2b20630`，干净副本（`~/Sandbox/2026-11-21-digiworld-release-pr121`，`npm ci`，vite 6.4.6）构建的 dist；运行依赖没变，`node_modules` 仍链到 `deps-20261108-pr81`；目录只读。复核：干净副本全量 1667/1671，3 条计时类失败（负载 44–75），main CI 通过。PlistBuddy 只改两处路径，bootout 等卸载完再 bootstrap，pid 19639 → 99890；revision 1152、快照数 1152 切换前后不变（开关未开，没删快照）。线上 `/api/storage/status`：数据目录 966.8 MB，需打包 643.0 MB。
- **存量快照归档（09:41）**：停 5178，`node scripts/snapshot-archive.mjs` 先预览（留 222 个 85.0 MB，清 930 个 317.7 MB），再 `--apply`：930 个打成 `~/Library/Application Support/PersonalAIWorkbench/snapshot-archives/snapshots-r1-r952-2026-11-21.tar.gz`（112 MB，同名 `.manifest.json` 记每个 sha256），解包逐个核对通过后删除，写开关 `data/snapshot-retention.json`。重启后 pid 15757，**启动用了约 55 秒**（负载约 60，比平时慢）；revision 1152 照常可读，快照 222 个，收藏与 5179 正常。数据目录降到 649.2 MB，需打包 325.3 MB。日志 `archive-preview.log`、`archive-apply.log`。
- **完整备份首次成功（09:43–09:50）**：经服务生成 `full-backup.zip`（265.8 MB，352 个文件，跳过模型与逆向证据），设置页「上次备份」变成成功。**用了约 6 分 20 秒，期间主库写队列被占，界面保存要等**；服务进程内存峰值约 519 MB。离线用 `restoreTo` 恢复到新目录：352 个文件哈希全部一致，恢复出的主库 revision 1152 可打开、指针与线上一致，恢复目录有保留开关、没有模型目录；演练副本已删，日志 `restore-drill.log`。这份备份留在证据目录。
- **模型重新下载在 5178 环境下不通**：模拟 launchd 无代理环境请求 huggingface 20 秒超时，有代理 1 秒返回 200（`model-reachability.log`）。从备份恢复后要手动复制 `collection/models`（线上目录和 `data-before.tgz` 里都有）；要让它自动下载，得按 G-19 给 plist 加代理变量，属于改服务配置，未做。
- 遗留：生成备份 6 分多钟、阻塞保存（流式打包或放到写队列外，另议）；定时自动备份没定；随手记便签「炼入焚决」按钮没动；#116 待采纳建议入口做法没定；被封口功能的后端实现、旧页面和测试还在。
- 代理：常浩 11-21 回复「先不加」，5178 的 plist 不加代理变量；从备份恢复后手动复制 `collection/models`。后续见上方「第 4 批」一节。

## Claude：写接口统一封口与界面入口清理（2026-11-20，#111；#112 / PR #113 `9c8e349`、#114 / PR #115 `66d971f`，均已合并，已发布 wb-20261120-pr115，常浩 11-20 验收）

- 起因：11-20 项目评估后常浩「按推荐定」八项遗留功能的去留，再回「按计划做」批准封口三批（先封口、再清入口、最后发布）；封口后的三处取舍同日「按推荐定」。两次决定都已登记 `docs/DECIDED.md`。
- #113 后端封口：`server/retired-writes.mjs` 一张下线表，命中的写路径在路由最前面统一回 410（会话校验之后），不读请求体、不碰主库和适配器；原实现暂时保留。覆盖 Agent 写入、Skill 副本与来源、规则模板装入、工作流部署、AI 逆推启动、读书摘要、模型能力、夜巡 v1 / v2、受控执行、知识写回与整理、Vault 写入、日历建改删、接力包准备、投递与装备、存档点。只读和「停止」类动作不封；`/api/deliveries` 只按资产类型拒绝 Skill，设计 Skill 旧版 ZIP 包照旧可交付（#93 定）。夜巡调度器不再启动。
- #115 界面入口清理：孵化面板只剩孵成资产、归档；设置页去掉资产交付目标，自检 10 行变 6 行，能力开关只剩常驻服务；资产详情去掉共享池发布、发布到 Agent、规则「装入项目」、工作流「部署到项目工作区」；带 ZIP 包的旧 Skill 资产详情只读（只留查看和导出 ZIP，资产卡和首页不显示它的复制按钮）；`AGENTS.md`「AI 接入」与 `GET /api/ai-access` 同步为「本应用当前不调用 AI」；删掉不再被引用的前端文件 16 个。
- 验证：`tests/retired-writes.test.mjs` 逐条断言 410 且主库、指针不变；全量 1667 条里 1664 过，2 条失败与本改动无关（`capability-services`「生产 factory 具体接线」在基线副本上同样失败；`reverse-ai-process`「真实 Swift 编译」在本机负载均值 38 时 60 秒超时，**未在空载下复验**）。界面只在合成数据、无头 Chromium、1440×900 下验过（替身通过），截图在 `evidence/111-retire-ui/`。
- CI 偶发：#113 变基后第一次 CI 失败在 `controlled-execution.test.mjs` 两条（等执行器调用只给 100 毫秒），重跑通过，未改测试。高负载下 `rea-update.test.mjs` 曾挂住一个多小时，单独跑三遍全过。
- 遗留：随手记便签「炼入焚决」按钮没动；个人说明 MCP「待采纳建议」没有处理入口，另开 #116（做法没定）；被封口功能的后端实现、旧页面和测试还在，删除另开票；主目录 `node_modules` 比锁文件旧（vite 6.4.3 对 6.4.6），在主目录推送会被 pre-push 拦。
- **发布 wb-20261120-pr115（11-20 23:43）**：常浩回复「发布」。先做快照：整个 `data/`（3057 个文件，634 MB，revision 1152）、plist、主库指针存到 `~/Library/Application Support/PersonalAIWorkbench/evidence/release-pr115-20261120/`（`data-before.tgz`，sha256 见同名文件；包内文件数与现场一致）。发布目录 `releases/wb-20261120-pr115`＝main `7951f54` 用 `git archive` 取 browser-extension、index.html、package*.json、public、server、src、vite.config.js，加干净副本（`~/Sandbox/2026-11-20-digiworld-release-pr115`，按锁文件 `npm ci`，vite 6.4.6）构建的 dist；运行依赖没变，`node_modules` 仍链到 `deps-20261108-pr81`；目录只读。PlistBuddy 只改 `ProgramArguments:1` 和 `WorkingDirectory`；bootout 等卸载完成再 bootstrap，pid 12244 → 19639，5178 返回 200（`no-store`），5179 在监听。主库 revision 1152 与收藏库切换前后不变。
- 发布复核：CI 在 `7951f54` 上 1667 条 0 失败（63 条 macOS 专属用例跳过）。本机干净副本全量 1661 过 / 5 败 / 1 跳过，当时负载均值 80 到 130（别的会话在跑测试和编译）；5 条都是计时类（`controlled-execution` 2 条、`dispatch155-diff-line-counts` 与 `triage-long-diff` 各 1 条 5000 行耗时上界、`reverse-ai-process` Swift 编译 60 秒超时），串行重跑仍不稳，**未在空载下复验**；它们在当天负载较低的全量里通过过。
- 线上回读（真实数据，证据在同一目录 `readback-api.log`、`readback-ui.log`、`real-*.png`）：下线表 80 条写路径逐条请求全部回 410，项目名册 GET / POST 回 410，未带会话令牌回 403；保留的读接口回 200；`/api/ai-access` 的 `callsAi` 为 false；回读前后主库 revision 都是 1152。界面（无头 Chromium 1440×900，只读操作）：设置页自检 6 行、没有资产交付目标；孵化面板只剩孵成资产、归档；首页常用列表里带包 Skill 没有复制按钮；旧 Skill「验收 · 原生 REA 全能力」详情是只读收录加导出 ZIP，页签为内容预览、文件、历史，没有编辑；接口与页面无报错。
- 未验 / 观察到的：WKWebView 桌面外壳和 Safari 里没看；内置浏览器首次加载时 `GET /api/reverse/status` 回过一次 500，之后连续 6 次都是 200（耗时 3 到 16 秒，这个接口不在本次改动里）；设置页显示「完整备份从未成功 · 主库 966.3 MB / 1 GiB 上限」，主库快到上限，要尽快处理（主线第 3 项「数据目录与快照保留」）。
- 回滚：把 plist 的两处路径改回 `wb-20261120-pr110`（或用证据目录里的 `plist-before.plist`），bootout 等卸载完再 bootstrap；这次发布不改数据格式，数据不用动。
- 验收：常浩 11-20 看过真实 5178 回读表和两张截图后回「验收」，已登记 `docs/DECIDED.md`，#111 关闭。桌面外壳和 Safari 里仍没看。
- 唯一下一步：按主线做第 3 项（主库快到 1 GiB 上限）或第 5 项（删除被封口功能的后端实现、旧页面和测试）。

## Claude：收藏图片 OCR 与视频转写改到后台补（2026-11-20，#107 / PR #108 `05b768a`、#109 / PR #110 `05386d9`，均已合并，已发布 wb-20261120-pr110）

- 起因：11-20 插件收藏 9 张图的小红书卡住约 2 分钟，9 张 OCR 全丢（一次跑、总超时 120 秒，负载高时超时）。常浩选「保留 OCR，逐张识别 + 先存卡片后台补」。
- 结果：收藏图片下载完即写卡片（`mediaStatus: pending`）并返回插件；`server/collection/ocr-worker.mjs` 后台逐张识别，重启后续补；详情「内容文稿」识别中显示「图片文字识别中…」。新收藏的自动分类不再参考图片文字（现有 22 条测得影响 0 条）。
- 验证：收藏相关单测和 15/16 浏览器回归在合成夹具上通过（`collection-redesign-browser` 的 R1 断言在 main 基线上同样失败）；全量 1730/1740，9 条失败都不在收藏模块。**正式 5178 未发布、未用真实插件实测。**
- 范围外：主目录 `node_modules` 过旧（vite 6.4.3，锁文件要求 6.4.6），用主目录依赖的 worktree 推送前检查会挂；11-20 那条 DESIGN.md 收藏的 OCR 为空，发版后重新收藏可补。
- #109：视频收藏只下载即写卡片（`videoStatus: pending`，本地可播），转写由 `server/collection/media-worker.mjs` 后台补（图片、视频两条独立队列）；转写期间「重新分析」返回正在分析。新收藏视频自动分类不再参考文稿（现有 22 条测得 3 条会不同），常浩 11-20 定不补重新分类。验证同上：合成夹具替身通过，全量 1738/1745（6 条非收藏既有失败）。
- **发布 wb-20261120-pr110（11-20）**：常浩回复「发版，而且我让改资产仓库那一轮优化，也没有发版到最新」。发布目录 `releases/wb-20261120-pr110`＝main `b1220b7` 用 `git archive` 取 browser-extension、index.html、package*.json、public、server、src、vite.config.js，加干净副本（`~/Sandbox/2026-11-20-digiworld-release-pr110`，按锁文件 `npm ci`，vite 6.4.6）构建的 dist；运行依赖没变（#85 只升了构建用的 vite），`node_modules` 仍链到 `deps-20261108-pr81`；目录只读。相对线上 pr102 首次带上：#93 资产仓库改版第一至第三批（#94、#95、#97）、#83 收藏扩展只接受真人点击、#85 安全审计、#108、#110。复核：干净副本全量 1745 条，1736 过 / 8 败 / 1 跳过（负载约 28）；8 条所在文件串行重跑只剩 Swift 编译超时 1 条（基线同样失败）。备份 plist、主库指针和收藏库到 `~/Sandbox/2026-11-20-digiworld-release-pr110-backup/`；PlistBuddy 只改 `ProgramArguments:1` 和 `WorkingDirectory`；bootout 等卸载完成再 bootstrap，pid 4368 → 12244，5178 返回 200（`no-store`），5179 在监听。主库 revision 1146 启动前后不变，收藏库未变。线上只读核对（内置浏览器 1440）：资产仓库显示 Prompt 5 / Design 1 / Skill 19 与分类芯片，个人收藏 22 条正常，控制台无报错，接口全 200。
- **真实插件实测（11-20 19:09–19:10，常浩用插件收藏，Claude 11-21 回读）**：视频「4个skill让ai拥有高级审美」19:09:45 视频下载完、19:09:46 卡片写好并返回插件（操作记录 media / video 均为 pending），之后后台补成 OCR 614 字、文稿 357 字，两项都是 ready；图文 `6af5585b…` 19:10:12 图片下载完、19:10:14 返回（pending），后台补成 OCR 522 字、ready。结论：通过（真实环境）。
- **实测中顺带发现**：① 图文那条标题为「未命名收藏」（正文 281 字、作者都在），插件没读到标题，与本次改动无关，未查；② 视频那条 GET 解析停在 `paused`：「GET接入未配置或钥匙串不可用」，发生在已提交、等结果阶段（19:10:23，当时负载约 90）。11-21 核对：两个钥匙串条目都在、钥匙串已解锁，单独读取 0.03 秒，推断是高负载下读钥匙串超过 5 秒超时，未证实。卡片上「重试」只取结果、不重新提交。
- 插件 #83（只接受真人点击）要从新发布目录重新加载插件才生效，加载路径本机未查到，仍待常浩确认。
- 唯一下一步：常浩决定是否在那条视频卡片上点 GET「重试」（或让 Claude 代点）；「未命名收藏」要不要查另议。

## Claude：知识目录身份误报与重新确认入口（2026-11-19，PR #88 已合并 `b164572`，已发布 wb-20261119-pr88；11-20 补丁 #99 已发布 wb-20261120-pr99）

由跨项目复盘会话 local_fed776da 派给本会话（local_c3531d33，worktree `.claude/worktrees/knowledge-identity-reconfirm-53435d`，分支 `claude/knowledge-identity-reconfirm-53435d`）。起因：常浩开个人说明 MCP 时被「重叠知识目录需重新确认」挡住，界面上又找不到能重新确认的地方。没有改动「当前写入者」和头表。

- 根因（只读核对，见 `evidence/I-identity-20261119/根因证据.md`）：① 知识来源的持久身份含 `stat.dev`，11-12 重启后 dev 从 16777229 变成 16777230，目录没变却被判变化，共享和个人说明开放被一起关掉；② 能力设置的祖先链在内存里固定了完整 mode，11-17 执行 `chmod 700 /Users/nat` 后每次读取都 409；持久日志还含各级 dev 和 `/`（系统更新会换 `/`），旧授权对不上；③ 重新确认只在已经下线的知识仓库页里，待处理列表 10-23 起也没有地方显示。
- 修法：知识来源的持久身份改成 `路径 + inode + 创建时间`（`knowledgeRootIdentity`，`vault-write` 不再自带一份公式）；能力设置的祖先链去掉 dev 和 `/`，权限只看「组 / 其他人可写」；设置页自检「知识开放」在有来源待确认时标「要处理」，知识开放面板显示「需重新确认」，来源「管理」顶部放确认表单，个人说明 MCP 面板给「去重新确认」；`pending.js` 两条 `to:"knowledge"` 改为 `to:"settings"`。
- 验证：新增 4 条单测（L-08），其中 3 条在旧代码上失败、新代码上通过；`~/Sandbox` 干净副本先构建再全量：分支 1633 条全部通过（1 条本来就跳过）；HEAD `cbca30e` 1629 条，有 1 条 `controlled-execution` 计时用例失败，分支上同一条通过。浏览器 `tests/knowledge-reconfirm-browser.mjs`（已按现行界面改写，需要 `PLAYWRIGHT_CHROMIUM`）在隔离服务里实测通过，截图在 `evidence/I-identity-20261119/shots/`。worktree 路径下 `capability-services` 有一条失败，放到 Sandbox 下就过，是路径环境问题，不是这次改动。
- 发布后常浩要做的：① 设置 → 自检「知识开放」点「管理」→ 个人说明 MCP「接入与授权」→「去重新确认」，勾选并点「确认重新连接」；② 回到「接入与授权」，勾选后点「开启 MCP 读取」；③ 自检里 Vault 写入、Agent 配置、模型 / API、常驻服务四项，要用的逐项重新开启（旧授权日志的身份口径对不上，这是一次性的）。
- **合并与发布**：常浩 11-19 在「人机协作｜减轻认知负担方案」会话里对拍板清单回复「全部按推荐」，#88 一项的推荐是「合并并发布」，由该会话转达。PR #88 squash 合并为 `b164572`。发布目录 `releases/wb-20261119-pr88`＝线上 pr89（`148df4b`）+ #88 的 7 个代码文件，**没有**带上已合并、但还没发布的 #93 第一到第三批（#94、#95、#97）；用 `git archive` 取已跟踪文件，依赖仍是 `deps-20261108-pr81`。plist 用 PlistBuddy `Set` 只改两处路径；bootout 等卸载完成后 bootstrap，pid 5340 → 78711，5178 返回 200，5179 在监听。启动时 revision 1109 → 1110，只有名册同步（`connections.projects`），知识来源和授权都没动。线上只读回读：自检「知识开放」标要处理，能力设置读取恢复正常，Vault 写入、Agent 配置、常驻服务显示「申请未生效」。发布说明、回滚步骤和备份（改前 plist、data-before.tgz）在 `~/Library/Application Support/PersonalAIWorkbench/evidence/release-pr88-20261119/`。发布源码的全量测试在高负载下有 21 条超时类失败，负载降下来以后串行重跑全部通过。
- **已恢复（11-20）**：常浩本人在 5178 完成重新确认（revision 1111，Obsidian 来源 `confirmed`）并开启个人说明 MCP（revision 1112，`profileSharing: true`）；本会话只读回读，设置自检「知识开放」显示「已开放：常浩的知识库、个人说明」。Vault 写入、Agent 配置、模型 / API、常驻服务四项按需由常浩逐项重新开启，本会话未核对。
- 本轮新坑：L-08。
- **11-20 补丁（PR #99 已合并 `2c66f1e`，已发布 wb-20261120-pr99）**：常浩在线上直接点了「开启 MCP 读取」，被拦下才发现提示在面板顶部、离按钮太远。他回复「改一下」后：个人说明面板在重叠目录待确认时，把提示和「去重新确认」放在勾选框正上方，勾选框和开启按钮不可用；判定和服务端同一口径（`pendingReconfirmFor` 移到前后端共用的 `src/knowledge-zones.js`，服务端 `pendingIdentityOverlap` 改为调用它）。证据在 `evidence/I-profile-guard-20261120/`。常浩回复「合并并发布」：CI 通过后 squash 合并；发布目录 `releases/wb-20261120-pr99`＝pr88 + #99 的 5 个代码文件，仍**没有**带上 #93 第一到第三批。发布源码全量 1634 条，1633 条通过，1 条跳过。pid 1772 → 67575，revision 仍是 1110（没有写入）。线上只读回读：提示和「去重新确认」在勾选框正上方，开启不可点。发布说明、回滚步骤和备份在 `~/Library/Application Support/PersonalAIWorkbench/evidence/release-pr99-20261120/`。

## Claude：#93 资产仓库改版第三批 Design 页两种形式（2026-11-19，PR #97，CI 通过后合并）

由会话 local_8883061c 执行。只登记本节，没有改动「当前写入者」和状态编号。

- **改动**：分支 `claude/93-design-page`（基于 `689d16f`）。设计 Skill 只登记 skill 名 + GitHub 地址 + 可选子目录，复制时按定稿模板生成调用指令；设计 Prompt 原样复制；每个设计可传一张效果图做卡片封面（存数据目录 `design-images/`）；Design 页加说明、调用指令模板与形式筛选；新建不再上传 ZIP，旧 ZIP 数据照旧可读、可交付。行为变化与验证见 `docs/agents/handoffs/2026-11-19-claude-93-design-page-batch3.md`。
- **验证**：`npm test` 1661 条，1656 过 / 4 败（2 条基线已知 + 2 条偶发，单跑通过）/ 1 跳过；浏览器测试与第二批结果对照（`evidence/93-design-page/compare-final.txt`），第二批通过的 16 个全过，新测试通过；1440 合成数据截图在 `evidence/93-design-page/shots/`（只在 Chromium 验过）。
- **未发布**：正式 5178 未动。
- **合并**：常浩 11-19 回复「CI 过了就合并」；仓库不允许 GitHub 自动合并，CI 通过后由 Claude 压缩合并，合并提交号以 PR #97 页面为准。#93 还剩第四批（猛鬼兽批量导入）。

## Claude：#93 资产仓库改版第二批 Skill 页接 my-skills（2026-11-19，已合并 `3e9960a`）

由会话 local_e3148c06 完成代码与验证，交接会话 local_8883061c 提交并开 PR（上游 local_d5913f60）。只登记本节，没有改动「当前写入者」和状态编号。

- **改动**：分支 `claude/93-skill-page`（基于 `9acb852`），提交 `0f29401`（my-skills 只读读取与 `/api/my-skills`）、`8e048b3`（`skillMeta` 与标识）、`4d80568`（Skill 页界面）及测试 / 证据 / 文档提交。Skill 页只读展示 my-skills（本机 17 个），卡片只有置顶和「复制调用名」，没有详情和删除；原 Skill 资产不在 Skill 页显示（数据保留，可从全局搜索打开）；新建只给 Prompt / 设计；导航计数按 my-skills。行为变化与验证见 `docs/agents/handoffs/2026-11-19-claude-93-skill-page-batch2.md`。
- **验证**：`npm test` 1655 条，1653 过 / 1 败（基线已知：生产 factory 接线）/ 1 跳过；浏览器测试与第一批结果对照（`evidence/93-skill-page/compare-final.txt`），第一批通过的 14 个全过，新测试通过；1440 合成数据截图在 `evidence/93-skill-page/shots/`（只在 Chromium 验过）。
- **未发布**：正式 5178 未动；没有写 my-skills。
- **已定**：`vault-backup` 的 SKILL.md 读不到（`DENIED` 排除「backup」路径），常浩 11-19 选保持现状，不放宽 #74 安全规则。
- **合并**：常浩 11-19 回复「合并」，PR #95 已 squash 合并（`3e9960a`）；正式 5178 仍未发布。#93 还剩第三批（Design 页）、第四批（猛鬼兽批量导入）。

## Claude：#93 资产仓库改版第一批（2026-11-19，已合并 `9acb852`）

由会话 local_e3148c06 执行（local_d5913f60 交接）。只登记本节，没有改动「当前写入者」和状态编号。

- **改动**：分支 `claude/93-asset-library-v2`，提交 `fe30dc4`（分类与状态标识）、`8369dc4`（三页 + 定稿新卡片）、`1572d8a`（浏览器测试适配）。资产仓库只留 Prompt / Design / Skill，工作流、规则、焚决、MCP 数据保留但不在仓库显示；Prompt / Skill 共用分类芯片；NEW / HOT / UPD / IDLE 自动点亮；置顶 / 删除 / 复制常驻。行为变化与验证见 `docs/agents/handoffs/2026-11-19-claude-93-asset-library-batch1.md`。
- **验证**：`npm test` 1639/1644（2 条基线已知失败 + 2 条高负载偶发，单跑通过）；资产相关浏览器测试与基线对照，基线通过的全部通过；1440 实测截图在 `evidence/93-asset-library/shots/`（只在 Chromium 验过）。
- **未发布**：正式 5178 未动。
- **合并**：PR #94 已 squash 合并（`9acb852`）；第二批见上一节。

## Claude：随手记行距收紧与 5178 发布 pr89（2026-11-19）

由常浩直接安排（会话 local_b468e8e0）。只登记本节，没有改动「当前写入者」和状态编号。

- **改动**：常浩反馈随手记待办条目间隔太宽、便签栏头部「钉住」「收起」两个按钮要紧凑些。PR #89 squash 合并 `148df4b`：待办行去掉 32px 最小行高（单行行距 36 → 27px，点击区 32 → 28 高，勾选框仍对齐首行）；头部两个按钮 44 → 36 宽并去掉 8px 间隔（间距 52 → 36px，点击高度仍 44）。随手记页和悬浮便签栏共用这条样式。`npm test` 1628 通过 / 1 跳过 / 0 失败；改前改后截图在 `evidence/2026-11-19-随手记待办行距/`。
- **发布**：常浩 11-19 回复「你来合并并重建」。新建只读发布目录 `releases/wb-20261119-pr89`（main `148df4b` 的 server、src、public、browser-extension 等 + 新构建 dist；`node_modules` 链到 `deps-20261108-pr81`）。与上一版 `wb-20261108-pr82` 相比只差 `src/floating-notes.css`、`src/notes-types.css` 和 dist，server 与依赖逐文件一致；没有发 data 快照，未核对重启后的 data revision。plist 只改 `ProgramArguments[1]` 和 `WorkingDirectory` 两处路径；一次 bootout，等卸载完成后 bootstrap，新 pid 5340，首页 200，5178 / 5179 都已启动。之后曾重开独立的 `~/Applications/随手记.app`（重启前它没在运行），结果在菜单栏多出图标、桌面多出一个悬浮球；常浩日常用的是驿窗程序坞自带的随手记，11-19 已把这个独立 App 退出，它没有 launchd 任务，不会被自动拉起。以后发布不要重开它。
- **已核对**：在 5178 悬浮便签栏（380 宽、真实便签）实测：单行待办行距 27px，两个按钮间距 36px，未注入任何样式。截图与改前 plist、10-28 旧 dist 备份在 `~/Sandbox/2026-11-19-digiworld-dist备份/`。
- **发布中处理的两处问题**：① 直接复制工作区时带进了被 git 忽略的扩展私钥 `browser-extension/collection.pem` 和 `.DS_Store`，已从发布目录删除（pr82 也没有这两个文件）；下次发布建议用 `git archive` 或按已跟踪文件复制。② `plutil -replace ProgramArguments.1` 对数组是插入而不是替换，参数列表多出一项旧路径，已 `-remove` 掉并重新加载（cp74 那次记录的「参数列表多带一个旧路径」很可能也是这个原因）。
- **回滚**：用 `~/Sandbox/2026-11-19-digiworld-dist备份/cn.personal-ai-workbench.server.before-pr89.plist` 覆盖 `~/Library/LaunchAgents/cn.personal-ai-workbench.server.plist`，bootout 并等卸载完成再 bootstrap，再重开悬浮窗；server 代码与 pr82 相同，不需要恢复 data。
- **待常浩**：在桌面便签栏上看一眼新行距和按钮间距，满意就算验收。

## Claude：#57 收尾，#62、#63 合并（2026-11-05 至 11-14）

由常浩的巡检会话派给本会话（会话 local_1abe2ee3）。只改测试、文档和残留目录，没有改动「当前写入者」和头表；状态编号不另占，避免和写入者的编号冲突。

- **#57（npm test 不再卡住，关闭 #6）**：11-05 本机 Mac 安全路径下验证。main `d9040ad` 在 #6 用例失败后整套被拖住；PR 分支原样 `npm test` 4 次都在 2～4 分钟跑完，#6、「预检15秒预算」都通过（证据见 PR #57 评论「本机 Mac 对照验证」）。PR 描述已按审核更正：那 21 条的原因是副本真实路径链上有组或他人写权限，不是符号链接。常浩说「合并」后 squash 合并 `bf93143`。
- **当时剩下的 3 条失败已归类为偶发**：LCS 无公共行、REA 超时与错误代码、projects-space，空闲时在 PR 分支和 main 上单跑各 3 次全部通过，只在整套并行、本机负载高时失败，不是 #57 带进来的。
- **#57「要常浩定的事」5 条**，常浩 11-05 决定全按推荐：
  1–2. 干净副本用 `git worktree` 建在 `~/Sandbox/<日期>-<主题>/` 并查权限链；不加 `pretest`，先 `npm run build` 再 `npm test`：写进 README，#58 / PR #62，11-14 合并 `f4e3012`。
  3. 不加 `--test-force-exit`，给停止清理用例加单条超时：#60，已由 PR #64 合并（见下节）。
  4. 服务关闭暂不等待后台技能统计：待办 #61，未做。
  5. 删除误提交的 `tests/fixture-daemon*-*/` 并忽略：#59 / PR #63，11-14 合并 `c389784`。
- **#62、#63 合并前验证**：两 PR 都有 Codex 只读审查「可合并、零发现」（PR 评论）。变基到 origin/main 后，#63 在 `~/Sandbox` 安全路径下：capability-daemon 两个文件 22/22；先构建再 `npm test` 1629 条、1628 过、0 失败，55 秒跑完，无遗留假进程。强推变基分支被权限拦下，改为直接 squash 合并；核对合并后的树与已测的变基版本一致。
- **主目录未拉齐**：`git pull --ff-only` 被未跟踪文件 `docs/design/projects-space-v3/项目关系-定稿.html` 挡住（本地版本与远端 #82 带入的版本内容不同，11-08 修改，不是本会话的文件），按流程没动它，主目录 main 仍落后 origin/main。处理方式等常浩定。

## Claude 689–693：#60 停止清理用例加单条超时，PR #64（2026-11-07，已合并 `374a81a`）

常浩 11-07 从驿窗 L5 候选里选定的第 2 单，由父会话派给本会话（worktree `.claude/worktrees/silly-tu-4e9a8f`，分支 `claude/60-stop-cleanup-timeout`，基于 origin/main `bf93143`）。与逆向 v5 的写入范围不重叠（PR #56 不碰这些文件），没有改动「当前写入者」。689 里写的「接力第 1 次发送就出错、已交还」与事实不符，本节更正。

- 第 1 版 `eaff44b`：两条用例加 `{timeout:60000}`，断言不变，没加 `--test-force-exit`；超时时借 `t.signal` 调 `stop()` 并强杀孙进程（实测只加 timeout 时活着的子进程占着管道，文件不退出、整套仍卡住）；`t.signal` 正常通过也会中止，所以 finally 收尾完才摘监听。
- 驿窗接力第 1 轮（handoff `h1a1b20460cf01`）：01:59:53 交审，02:01:23 记录一次「ChatGPT 插件没能完成：timeout」，随后驿窗自动重送成功（02:03:52 发出），02:07:04 回信「需修改」：P1 兜底仍靠被测的 `stop()`，服务端 kill 回退时假 AI leader 会一直活着；P2-01 超时不回收临时目录；P2-02 未证明全量通过；P3 pid 复用。全部同意。
- 返修 `8369bc6`：fake-ai / fake-rea 的 tree 模式 leader 先原子写出自己的 pid；`tests/process-terminated.mjs` 新增 `processIdentity` / `killIdentified`（pid + 启动时间，只杀身份一致的）；超时时直接强杀 leader 与孙进程并删临时目录。验证：在临时副本里把服务端 kill 改成空操作，第 1 版 ai-process 60 秒仍卡住、遗留 leader 和临时目录；返修版约 9～10 秒以 exit=1 退出，零遗留进程和目录。低负载全量：本分支 tests 1640 / pass 1637 / fail 3（63 秒），原版 tests 1640 / pass 1636 / fail 4；3 条都是 worktree 环境（无 `dist/`、无 `.claude/worktrees/wiki-local`、capability-services `unknown`≠`verified`），原版同样失败。早先高负载（load average 40～66）时为 1613/1640 对原版 1580/1640。
- 第 2 轮：02:26:32 交复审，02:29:16 回信「需修改」：P2-01、P2-02、P3 收口；P1 仍有一处遗漏，即 leader 的身份要等读到孙进程 pid 后才登记，孙进程没写出 pid 且服务端 kill 同时失效时，leader 不会被杀，仍会卡住。要求在等孙进程 pid 期间就登记 leader，并补「不生成 child.pid + 服务端 kill 失效」的反向验证；另建议给 `processIdentity` 的 `ps` 加短超时（不阻断）。我认为这条成立。驿窗按「满 2 轮」停下交还常浩，本会话没有再改。
- 第 2 轮之后：驿窗 02:29 按满 2 轮停下；07:20:50 常浩在驿窗里手动把第 2 轮意见转回本会话（`auto=False`），本会话按意见返修 `6013af0`：等孙进程 pid 期间就登记 leader；leader 是被测服务 detached 启动的进程组组长，兜底核对身份后按进程组 SIGKILL，一并清掉没登记 pid 的孙进程；`ps` 加 2 秒超时。反向验证（服务端 kill 失效 + 孙进程不写 pid，超时用真实 60 秒）：上一版 `8369bc6` 约 61 秒退出、但 ai 与 runner 各遗留孙进程 1 个；本版约 61 秒退出、零遗留进程和目录；审核所说的上一版会卡住没有复现（上一版读到 leader.pid 就登记 leader），已在送审里照实说明，审核认可。全量 tests 1640 / pass 1637 / fail 3（同上 3 条环境失败）。另：第 1 轮验证时上一版 `eaff44b` 遗留的假 AI leader（pid 5251）清理脚本报已杀、实际一直活到这轮才发现并清掉。
- 第 3 次送审：07:32:45 发出，07:35:26 回信「需修改」，只剩 1 项阻断：`own()` 读到 pid 但 `ps` 那次没读到身份时会缓存 pid、不再重试登记，若此时服务端 kill 又失效，leader 杀不掉。成立（概率很低，修法约一行：把「已读 pid」和「已登记身份」分开）。非阻断：leader 已退出时组杀会跳过、留下不占管道的孙进程；`terminated()` 里的 `ps` 没有超时。驿窗这次没有自动转回（halt 仍在），本会话未再改。
- 第 3 次送审之后：常浩回复「改完再送审」。返修 `c0dc726`：`own()` 把「读到 pid」和「登记成功」分开记，`ps` 某次没取到身份时下一轮照样重试，读到孙进程 pid 后再给没登记上的最多 2 秒补登记；`terminated()` 的 `ps` 也加 2 秒超时。定向反向验证（第一次查 leader 身份故意失败、之后恢复，服务端 kill 失效，超时 60 秒）：上一版 `6013af0` ai-process 120 秒仍卡住、遗留 leader（已清掉）；本版 ai-process 与 runner 都约 61 秒以 exit=1 退出、零遗留。全量 tests 1640 / pass 1637 / fail 3（同上 3 条环境失败）。非阻断的「leader 已退出时组杀跳过」说明理由后未改，审核同意。
- 第 4 次送审：07:50:49 发出，07:52:07 回信「结论：通过」（只认 HEAD `c0dc726`；注明不等于授权合并，也不等于全量全绿）。接力共 4 次送审：第 1、2 次由驿窗自动往返，第 3、4 次在驿窗满 2 轮停下后由常浩手动续接。
- 范围外发现（未改，记在 PR）：reverse-runner「关闭覆盖启动doctor等待…」「REA超时与错误代码区分…」、reverse-ai-process 的 Swift 编译用例、「stop request and a late execute result…」在高负载下抖动；`tests/agent-write.test.mjs` 跑完在仓库根留下未跟踪的 `outputs/`；本机有一个 10-26 起的孤儿 node 进程（pid 13128），不是本次产生，没动。
- 合并（693）：常浩回复「合并」。推送前检查 `origin/main..main` 为空；PR 分支变基到 `56546df`（之后 main 只多了 CURRENT.md），变基后测试文件与审核通过的 `c0dc726` 逐字相同；全量 tests 1640 / pass 1637 / fail 3 / cancelled 0（同上 3 条环境失败）；`--force-with-lease` 推分支（`785a2fb`），squash 合并为 `374a81a`，#60 自动关闭；合并后 main 的文件树与已测的 `785a2fb` 一致（tree `0ed4f06`）；主目录 `--ff-only` 拉齐。未发布到 5178。
- 下一步：无（#60 已完成）。范围外发现若要处理，另开 issue。

## Claude 685：合并 #54（2026-11-04）

用户说「合并」。推送前检查 `origin/main..main` 与 `main..origin/main` 都为空；分支之后 main 只改了 CURRENT.md（PR 不碰此文件），未变基，直接 squash 合并（`5e768ad`，#53 关闭）。核对合并后 main 与已测试的分支头 `b5a40ff` 只差 CURRENT.md。主目录拉齐时，v6-C 样稿 4 份未跟踪原件（`reverse-v6.css/js`、`逆向-v6-C-工作流总控.html`、样稿截图）和 PR 收进的同名文件冲突；逐字节核对一致后删掉原件，再把未推送的 CURRENT 提交接到 `origin/main` 之后。worktree `.claude/worktrees/reverse-flow-page` 保留，可随其他已合并 worktree 一起清理。未发布。

## Claude 684：逆向 v5 第 3 批页面换成 v6-C（2026-11-03，PR #54 已合并）

用户 11-03「按推荐开工」。#53，分支 `claude/53-reverse-flow-page`，worktree `.claude/worktrees/reverse-flow-page`。新页面 `src/ReverseFlow.jsx` + `src/reverse-flow.css`：六步轨道与每步件数、按步骤排的清单、拆解档案（待过目横条、五格读数、现在 / 下一步、能力清单、八格、证据、历次、产出）；新建后直接弹开场话术、下一步按阶段复制话术并记一轮、待过目预览采纳 / 退回、手动粘贴回执、搁置与恢复。回执写回规则抽成 `adoptReport` 纯函数，服务端与手动粘贴共用。删掉 `ReverseHatch.jsx`、`reverse-hatch.css`、旧浏览器测试；v6-C 样稿与落代码截图收进 `docs/design/ui-v19/`。验证：build 通过；新浏览器测试 `tests/reverse-flow-browser.mjs` 通过（本机 Playwright 1.62.1 要 chromium 1234，缓存只有 1228 / 1248，用 `PLAYWRIGHT_CHROMIUM` 指定 1248 headless shell）；`npm test` 1636/1639，3 条失败为环境原因或负载偶发（wiki-local、检出路径、预检预算单跑 7/7）；`tests/browser.mjs` 未跑（同一浏览器版本问题）。存 Skill 入口与复刻对照采纳留到第 4 批。未发布。

## Claude 682：合并 #50 与 #43（2026-11-03）

用户 11-03 说「合并两个」。推送前检查 `origin/main..main` 为空。#50 已含最新 main，直接 squash 合并（`22d8ca2`，#49 关闭）。#43 变基到新 main 后专项 65/65、全量 1636/1639 通过（3 条失败同 681 记的环境原因）；`--force-with-lease` 推分支被权限拦下，改为不推变基、直接 squash 合并（`39bba4b`，#42 关闭），核对合并后 main 的文件树与已测试的变基提交 `aa27356` 一致（tree `6849ef4`）。主目录 `--ff-only` 拉齐。worktree 里 `claude/42-reverse-skill-delete` 本地分支是变基后的版本，和远端不同步，可随 worktree 一起清理。未发布。

## Claude 681：盘点进度，PR #50 解冲突（2026-11-03）

11-03 主目录 `2f33ba7` 把仓库改名为 digiworld（6 个文件里的链接和路径），和 PR #50 分支的 CURRENT 表头冲突。在 worktree `.claude/worktrees/reverse-report` 合并 origin/main（`cc74191`）：CURRENT 冲突取分支内容，GitHub 链接换成 digiworld，其余 5 个文件自动合并。专项（reverse-flow / reverse-report / reverse-hatch / reverse-hatch-skill / controlled-execution）57/57 通过；全量 1634/1638，4 条失败查明是环境原因：digital-world-ui 要 `dist/`（worktree 没构建）；knowledge-writeback 依赖已不存在的 `.claude/worktrees/wiki-local`；controlled-execution 并发下偶发（单跑通过，同 #6 一类）；capability-services 依赖检出路径（同一提交 `cc74191` 换到 scratch 路径 18/18 通过）。表头按实际状态更新：第 1 批已合并，第 2 批 PR #50 待合并，#43 可合并，5178 还没发布 #45/#48/#52。未改业务代码，未发布，未动主目录里其他会话的未跟踪文件。

## Codex 智能体群复刻认领533

用户已明确要求复刻。修改范围：智能体群、接力提示与会话读取、Agent迁移适配及其路由、专项测试和交接。固定基线 work/agents533/baseline.json；既有dirty原样保留。使用 implement 与 visual-app-development-sop，继承现有卡片、表单、抽屉、预览确认组件，不另造视觉方向。仅合成资料和隔离适配器验证；不读取或写入真实Agent内容，不构建到正式dist、不重启5178。

## Codex AI执行器认领490

用户授权先R3再487，前置489已完成。487严格只读CLI与进程树隔离为实施前门禁；记录work/reverse490/contract.md，候选和假CLI测试隔离，正式PID55062与数据不动。

## Codex R3工程交回489

服务可从精简PATH定位npx并补齐Node路径；MCP探针同修，launch错误可读503。44相关、1285全量、三宽提示和双轴通过；五项冻结见work/reverse488/r3-manifest.json。正式dist/数据/PID55062保持，未采用；继续487，见最新交接。

## Codex 逆向v4返修交回475

- 473 R1/R2完成：doctor合法JSON解析统一8MiB，≥72KiB exit1 identity夹具覆盖runner状态/开始及更新检查；短命令、逐文件单行进度、短证据可展开/复制、JS文件统计及旧记录兼容。
- 最终1279/1279，1440/390/320专项与原主流程通过；Spec/Standards 0未关闭问题，T2 VISUAL_PASS。14源/17候选无漂移，首败留存。详见最新交接与work/reverse474/report.html。
- 正式dist、主库指针与5178 PID50894未动；用户确认收藏插件另一项改动，保留。终核收藏库有11:18:49完成导入、revision70，本轮只读保留，不宣称其与基线一致。无真实REA/setup/更新/配置/提交/推送；候选未采用。
- 唯一下一步Claude仅复验R1/R2和合成夹具真实冒烟，后续采用/首次真实目标取证由常浩授权；其他既有待验保留。交接回读后写入者释放为无。

## Codex 473返修认领474

R1/R2按验收单闭环，合成大doctor/真实格式进度先红绿，保留完整argv和证据；全量及受影响三宽/双轴T2。start_head和前像见work/reverse474，正式5178不动。

## 派单173工程交付179（待Claude逐区验收）

- 四型逆向、真实合成媒体、严格配方、immutable复刻评分与可调默认90、真实Skill炼成及固定含图本机交付已实现；旧32项功能保留。Assets.jsx保护SHA不变，原dirty保留。
- 最终冻结B-stable：839/839单测，72/72浏览器入口串行退出0，visual problems=[]，src/server/tests/dist 441文件前后SHA相同；A阶段178回档独立保留。历史首败与未知首因未隐去。
- 12组1440/390逐区叠图、8张同输入前后全页图、差异理由、功能映射、精灵用途与断言diff/SHA在179证据。盲复刻0原件、实际媒体字段、旧功能折叠、移动主按钮固定和媒体raw ZIP限制已明说。
- 5178零访问/探测/启停，data只CURRENT.json哈希不变，无真实Vault/会话/凭据；未提交/推送/安装/云任务。工程回归不代签Claude/用户验收，不证明目标服务采用。
- 按正式175顺序接下一批；其余9份queued不自动认领，不发送Claude。

## 派单148统一工程交付152（历史，已由154验收与155新派单承接）

- 切片0前序150已完整交接；本轮切片1完成十二项数据/功能，636/636单元、60浏览器逐个、visual0并回档；切片2四契约先写、五个独立默认关闭开关、预览/备份/回读/回滚/留痕，合成开发完成。
- 切片2最终文案版build、741/741单元、66浏览器逐个、visual0，0跳过/延时放宽；第一次全绿后发现三页旧说明，修文案和精确断言后重跑全量也全绿。新安全15反例含实际写/删前撤权、过期和外部inode替换，旧CRUD/IME/busy保留。
- 项目内证据：切片1/2各35主对比，切片1另8丰富数据/详情，切片2另14原生视口预览对比与6滚动末页，原整页图也保留。两片资产主卡墙/银饰1440与390整图0差，银饰源码/样式与styles.css不变；21旧测试逐条调整、前后SHA、首败/修后及首用清单均在总交接152。
- 工程回归不代表真实采用或验收：5178未连接/探测/停启；真实API/CLI/Swift/钥匙串/launchd/Agent/Vault读写0。价格仅公开官方文档核查。未提交/推送/加依赖/云任务，真实data仅CURRENT.json哈希不变。
- 明确限制：无真实用量即未知费用；复杂/加密书元数据与PDF正文、不支持Agent映射、未体检范围仍待接入；night仅受支持nativeClaude，停止阈值非最终账单保证；常驻不传自定义MCP环境，非默认者暂缓接管。既有保护主卡连续ASCII溢出与共享nav38px登记，不冒称全部合法输入/全站控件合格。
- 当前写入者已释放；唯一下一步：交 Claude 统一验收。本人首次真实使用按总交接清单，尚未做；没有外部发送Claude或声称已接手/验收。

## 不可丢的决定与未完成项

资产复用 ＞ Agent 管理 ＞ 项目/知识连续性 ＞ 持续执行。工作台不是主聊天入口，Skill 交付仅限本机；项目 Current、原始知识和 Agent 配置保留各自事实源。未经精确授权不读真实 Vault、不安装/修复/切换真实 Agent，不接收费模型、飞书或公网服务。

前轮 Claude 复核有条件通过；D1/M1 修复已由 Claude 复核通过。M2 读取时执行隐私启发式的架构维护债保留，本轮只增加兼容门；S1 阶段/动画体验与 S4 斜杠列举备注待真人确认，S2 时间下限和 S3 目标 Agent 未扩展。原1.2已按路线v2并入1.E，真人验收未启动，后续大切片遵循 ROADMAP 的阶段验收门。

v0.17 来源维护工程验收已完成，Claude已于53独立复核通过，第一阶段真人验收仍待1.E；真实资产复用、真实 Agent 采用与项目接续仍待专门验收，不由本轮回归代签。

## 历史下一步（157快照，现行以头部表格为准）

**交 Claude 复验**。Claude先实读CURRENT157（写入者无）、派单155、总交接157、STYLE与COLLABORATION第6节，核对源/dist/SHA、C-01～C-11、68组对比与首败，认领后给通过或返修；通过后再交用户按非技术终验清单首次使用。未发送跨客户端消息或代签Claude已读。

## Codex 认领124（WB-20261003-124）：UI v14e 项目空间

- 输入123，实际读回与用户交接一致，无写入者；基线 start_head `15dd5ba70877180fcf251150cb460e5dfda4ba4c`，工作区干净。v14e SHA256 `bd1f6fbbd5a3cc01ba1a264684765b8288953100de1ea8b8d899bdb31286cb53` 与归档一致。
- 用户本轮指令：“请先存好当前这版，以便后续回档。然后确认认领，开始做项目空间。”该指令授权继续项目页，不代签此前知识页真人验收与机械系角色身份确认。
- 已在项目外保存回档：`/Users/nat/Documents/Codex/2026-10-03/1-codex-personal-ai-workbench-users/outputs/rollback-WB-20261003-123/`；675个Git当前版本文件与13个dist文件均从归档逐文件回读验证，详情manifest.json。不含主库、私人材料、node_modules或未跟踪内容；未创建提交、未推送。
- 最小任务契约：将已批准的v14e项目空间视觉接到现有项目发现、状态、复核与开工口令功能。现有规则、按钮名、字段口径与权限保持；项目近30天活动无每日数据，展示明确空态，不编造、不扩展接口。输出项目页实现、隔离验证与前后截图、前后指纹、独立审查及交接。
- 视觉权威：继承 `docs/design/ui-v14/v14e-preview.html` 与交接123公共层；Gate1记为 SATISFIED_BY_APPROVED_AUTHORITY / SATISFIED_BY_EXISTING_AUTHORITY；用户已否定v14c收敛稿，v14e与最新取舍优先于旧评审。生图预算0，不重绘或更换角色。
- 拟改文件：`src/DiscoveryPages.jsx`、`src/ProjectStatus.jsx`、`src/project-status.css`、必要时项目专用样式/组件及 `src/ProjectGithub.jsx`；相关测试、dist、CURRENT与本次交接/证据。公共层只复用，若确需改动先界定影响；不实现协同、智能体群、首页，不动银饰与日历。
- 验证：使用合成资料/隔离发现适配器；固定改前截图；相关项目测试、npm test、全部浏览器脚本逐个、visual，320/390逐元素溢出/44px/axe/动态减动画，Standards/Spec双轴与T2；保留首次原始结果，失败不放宽断言。
- 权限：根代理串行写入，子代理只读分析；不读取真实主库/Vault/凭据/私人会话，不访问真实看板API，不改真实Agent配置，不安装、不付费、不派云端、不提交/推送、不停止或重启5178。前端构建属于本轮授权，静态文件采用单独回读确认。

## Codex 完成 UI v14e 协同，待用户验收（WB-20261003-127）

- 仅完成协同页。读入125→保存工作字节回档→认领126→输出127，用户已确认浏览器拒绝预览后的源码替代检查。
- 607/607单元、51/51浏览器、6宽17页visual problems=[]、Standards/Spec无阻断、T2 VISUAL_PASS。首次失败及运行器修复保留在交接127与证据中，不以最终全绿抹去。
- 项目空间此前未提交改动保留，公共层/characters字节不变，银饰截图一致。未改服务端/业务逻辑/接口/依赖。5178静态文件采用最终dist，无重启、无真实业务API访问；主库指针仅核哈希，未变。
- 唯一下一步见顶表：常浩验收协同后确认下一页，智能体群与首页未实施；没有提交、推送或云端任务。

## Claude 认领 128（WB-20261004-128）：UI v14e 智能体群 + 首页

- 输入127（Codex 协同页，待验收），读回：写入者“无”；HEAD `15dd5ba`，工作区含 125/127 未提交成果（原样保留，不提交、不 reset）。先存回档（679 文件 + dist）。
- 范围：智能体群（DiscoveryPages 的 Agents、AgentContents、AgentRoles、agent-contents.css、silver-agents.css）与首页（Home.jsx、ProjectBrief 呈现、相关 css）；必要的测试断言调整逐条记交接；dist。不改 server/、数据口径、依赖；银饰页、日历页不动。
- 验证：每页 npm test、全部浏览器脚本逐个、visual；专项补 44px、320/390 逐元素溢出、axe、减少动态效果运行中切换。数据缺口只占位。5178 不停不重启；推送前告知用户。

## Claude 交接 129（WB-20261004-129）：UI v14e 收尾

- 输入128。智能体群：名册（单选组）+ 档案（像素载入、扫描光带、倒影、内容检查液晶读数，未检查显示横线）+ 派活推荐一条栏；内容清单与本机入口检测保留。首页：删除“今日”区（HomeSchedule 一并删除），待处理液晶、简报、世界地图、存档槽、热点跑马灯；主卡不动。按用户当轮要求删除换页闪光特效（元素与样式全删）。
- 测试断言调整 4 处（silver-agents、nav-zones、calendar-todo、digital-world-ui 单元），逐条见交接“六”；新增 ui-v14-agents-home-browser。
- 验证：npm test 607/607；浏览器脚本逐个 52/52；visual problems=[]；首轮失败与处理见交接“七”。5178 未停未重启，根 HTML 与 dist 一致；`data/CURRENT.json` 只核哈希不变。未提交、未推送。写入者释放为“无”。详见[交接129](docs/agents/handoffs/2026-10-04-claude-129.md)。

## Claude 130（WB-20261004-130）：UI 第二阶段派单与分工规则

- 仅文档：新增 `docs/design/ui-v14/STYLE-GUIDE.md`（主视觉、硬性规范、每页交付物、剩余页隐喻与顺序），COLLABORATION 新增 §6 分工规则（Claude 定方向与验收，Codex 做大量开发）。未改代码、测试、dist。
- 派单：批次 1 = 资产仓库、待处理、版本归档；之后按 STYLE-GUIDE 第三节顺序推进。写入者保持“无”，由 Codex 认领。

## Claude 131（WB-20261004-131）：剩余 10 页设计预览 v14f

- 仅文档：新增 `docs/design/ui-v14/v14f-preview.html`（资产仓库、待处理、版本归档、逆向工程、AI HOT、学习成长、随手记、日历、设置、夜巡；合成数据；沿用 v14e 材质与脚本，不设换页特效）。390 宽 10 页逐元素无越界、无脚本错误。
- 用户要求视觉先由 Claude 出、预览确认后再让 Codex 落地；批次 1 派单暂停，等用户确认。写入者“无”。

## Claude 132（WB-20261004-132）：v14g 九页重新设计

- 用户否定 v14f（处处液晶、模板化，且改坏了最满意的资产仓库），并提醒不要走到另一个极端、变成全都像资产仓库。v14f 已删除。
- 新增 `docs/design/ui-v14/v14g-preview.html`：资产仓库不动；九页按用途选形式——待处理（分诊队列）、版本归档（时间线 + 行内差异）、逆向工程（看板 + 批注剪报）、AI HOT（日报版式）、学习成长（书架 + 阅读清单）、随手记（速记栏 + 便签墙）、日历（周历）、设置（系统设置两栏）、夜巡（24 小时表盘）。390/320 逐元素无越界，无脚本错误。
- STYLE-GUIDE 主视觉一节改为“按页用途设计、不模板化，资产仓库是品质标杆”。仅文档，写入者“无”。

## Claude 133（WB-20261004-133）：v14h 加回数码世界元素

- 用户评价 v14g 及格以上（待处理、版本归档、逆向工程、AI HOT 尤其符合），但缺数码宝贝世界元素，夜巡与世界观无关。v14h 保留 v14g 结构，每页只加一处贴合用途的元素：待处理（数码蛋伙伴提示、来源用蛋/纹章）、版本归档（诚实纹章“历史只追加”、八角存档节点）、逆向工程（交回报告的 Agent 头像、剪报贴纸）、AI HOT（“数码世界日报”报头与滚球兽）、学习成长（知识纹章进度、学完盖章）、随手记（数码蛋图钉）、日历（今晚夜巡标签与猛鬼兽）、设置（新设计“数据之门”）、夜巡（深度重做：表盘中央是荒野营火与熟睡的亚古兽/Hermes、像素月亮与山、任务用纹章）。按用户要求这九页不用暴龙机外形。
- STYLE-GUIDE 补充“不走另一个极端；暴龙机只用于首页与协同”。仅文档，写入者“无”。

## Claude 134（WB-20261004-134）：还原 v14g

- 用户否定 v14h：只是往页面上随手加小插图，生硬、粗糙。按要求还原 v14g（用原片段重新组装，SHA256 `935d48bc…3d93` 与原版一致），删除 v14h。STYLE-GUIDE 记下：数码世界元素须融进页面结构，不得随手贴图。仅文档，写入者“无”。

## Claude 135（WB-20261004-135）：夜巡推翻重做（方案 B）

- 用户选方案 B：先把夜巡一页做“数码世界融进结构”的深度设计。新增 `docs/design/ui-v14/night-v2-preview.html`：整页主体是一幅数码世界夜景，夜景本身就是时间窗口（左端开始、右端最晚停止，地平线上是小时刻度，天色从深夜到黎明），像素地形、数码塔、方块像素的数据极光；起点营地是待命的亚古兽（Hermes），终点是未建成的“晨间接管”。下方“补给”（预算上限）与“巡逻任务书”（允许处理的内容），以及调度 / 预检 / 停止 / 晨间接管四个“未建成的关卡”。只用现有字段，不编任务。320/390 整页无横向溢出（窄屏夜景为横向滚动条），无脚本错误。仅文档，写入者“无”。

## Claude 136（WB-20261004-136）：用户选方案 A，派单 Codex

- 用户在本会话回复“方案A”：v14g 直接交 Codex 开发（与 135 另一会话记录的“方案 B”并存：night-v2 预览保留，夜巡放最后一批，由用户在 v14g 版与 night-v2 之间决定）。
- 批次：1 = 待处理、版本归档、逆向工程；2 = AI HOT、学习成长、随手记；3 = 日历、设置；夜巡待定。资产仓库与银饰页不动。分工按 COLLABORATION §6（Codex 开发、Claude 验收、用户终验）。仅文档，写入者“无”。

## Claude 137（WB-20261004-137）：夜巡定用 v14g 版

- 用户决定夜巡用 v14g 版（24 小时表盘），并入批次 3（日历、设置、夜巡）。night-v2-preview.html 不采用，保留作参考。仅文档，写入者“无”。


## Codex 认领138（WB-20261004-138）：v14g 批次 1

- 输入137、当前无人写入；用户确认137为基线并确认夜巡采用v14g。HEAD `15dd5ba70877180fcf251150cb460e5dfda4ba4c`，125/127/129未提交变化原样保留，不提交/推送/reset/stash。
- 前置：顺序读取AGENTS→CURRENT→COLLABORATION§6→STYLE-GUIDE全文→交接129；浏览器file://被安全策略拒绝，用户明确允许HTML/CSS/交互脚本源码点检替代。三页源码点检完成，不声称浏览器点击完成。
- 回档：`/Users/nat/Documents/Codex/2026-10-04/ai-ui-users-nat-documents-chatgpt/outputs/rollback-WB-20261004-137/`，679源码文档文件＋13dist文件逐项从tar回读SHA256一致；data仅计算CURRENT.json哈希，不备份主库。
- 最小契约：三页按批准v14g呈现，复用页头与令牌；只改前端，不改业务/数据口径/接口/依赖。拟改PlannedPage、WorkspacePages对应入口、ReverseEngineering、AssetHistory仅新增归档页可选呈现（资产仓库默认不变）、本页CSS/组件、专项测试、dist、交接与CURRENT。
- 验证：先固定改前dist的同口径合成截图，再build；npm test、全部浏览器入口逐个、visual；专项44px、320/390逐元素边界与裁切、axe、减少动态效果含运行中切换；保留首败，不延长超时/跳过/放宽断言。
- 数据缺口：待处理无分诊级别/统一时间、逆向无素材草稿/复制回执/Agent身份/原文锚点，均标待接入，不按标题推测；长文本差异无精确行数则占位。
- 视觉权威：v14g＋STYLE-GUIDE，Gate1 SATISFIED_BY_APPROVED_AUTHORITY，生图预算0；Claude为方向及T2验收者，Codex仅工程核验。
- 权限：根代理串行写入，子代理仅只读；不读真实Vault/凭据/会话；data仅CURRENT.json哈希；不访问真实业务API；测试必须隔离所有默认适配器；5178不停不重启。


## Codex 交接139（WB-20261004-139）：v14g批次1，交Claude验收

- 待处理、版本归档、逆向工程三页前端呈现完成；5个JSX＋3份页内CSS，3个既有测试适配新呈现，新增专项与固定合成fixture。本轮实现/样式/测试13文件，前后SHA256、数据缺口、偏离理由与逐条断言变更见交接139。
- 最终build通过、npm test 607/607（fail/skip=0）、全部53浏览器入口逐个53/53、visual problems=[]。新增专项含44px、320/390逐元素边界与隐藏裁切、axe、运行中reduce、失败保留/成功追加旧版本不覆写、成功反馈一次、无效回复、长正文键盘可达。首败日志保留，不放宽、不跳过、不加超时。
- 同固定输入：三页1440/390共6张前后对比，“前”为WB137回档dist；资产仓库/银饰1440/390四张保护页图前后逐字节相同。默认资产历史组件六类合成资产SSR相同。回档其余671个源码文档文件原字节保留，服务端和依赖未改。
- 5178 node PID507，根HTML与最终JS/CSS静态字节一致；未停/重启或调用真实业务API。10个未引用主题PNG受既有静态白名单限制404，已登记。data仅CURRENT.json哈希，仍cf914041e9395a8e77ed286847494122b38b74157cbe6090967086f28e8a52e4；未读主库、Vault、凭据或私人会话。
- 缺分诊级别、统一时间、素材草稿、复制回执/Agent身份、原文锚点与长文本精确差异行数，页面均如实占位且已登记。设计稿浏览器点击未做；用户授权源码点检替代。未提交/推送，125/127/129未提交改动保留。
- 工程只读复核无未闭合阻断；Claude视觉验收与用户终验均未做。批次2/3及夜巡未做；夜巡定用v14g。交接已写共享状态，待Claude读取，不假定跨客户端自动消息或验收回执。
- 当前写入者：无。唯一下一步：**交 Claude 验收批次 1**。本轮在此停止，不领下一批。


## Codex 认领140（WB-20261004-140）：批次2、3统一开发

- 输入139、写入者无；用户新指令覆盖“每批先等Claude”的停止点：先完成批次2和3，再统一Claude验收；夜巡采用v14g。批次1未被验收，保留待验。
- 根代理串行写入；子代理仅并行只读分析与工程复核。范围LifePages中AiHot/Learning、WorkspacePages中Notes/Night/Settings、Calendar呈现、新页作用域CSS/组件与专项测试、dist、交接与CURRENT；只前端呈现，不改业务、接口、服务、依赖、公共资产仓库/银饰/批次1页面。
- 基线回档outputs/rollback-WB-20261004-139（本聊天目录），源码文档与dist逐文件tar回读SHA256一致，含所有已有未提交变更；不提交/推送/reset/stash。data仅CURRENT.json哈希。
- 验证：每批先build，再npm test、全部浏览器入口逐个、visual；专项44px、320/390逐元素无越界无裁切、axe、运行中reduce、一次成功反馈。改前dist同固定合成输入1440/390对比；逐文件前后指纹、断言变化、缺口及偏离理由。
- 视觉：v14g与STYLE-GUIDE全文为批准权威，Gate1继承，生图0。沿用用户允许的源码点检，不绕过浏览器file安全拒绝；Claude统一做T2/验收。
- 保持现有颜色数据语法/学习未标记状态/AIHOT仅收藏/夜巡草稿不执行/日历授权与写后回读等业务不变量；预览合成统计/封面/任务不编入真实数据。5178不停止不重启，不读真实Vault/凭据/私人会话，不派云任务。


## Codex 批次2中间完成（WB-20261004-140，认领继续）

- 批次2三页呈现、11文件前后SHA和六张1440/390对比已记录于交接140；最终607单元、54浏览器、visual全绿。首败/连续保存时序疑点如实留痕，不改资产仓库、不延长超时。
- 资产仓库/银饰四张保护图逐字节一致；其余基线文件原样保留。用户授权两批做完统一验收，本阶段继续持有认领，Claude与用户尚未验收。


## Codex 交接141（WB-20261004-141）：批次2、3完成，统一交Claude验收

- 用户授权已完成：批次2（AI HOT、学习成长、随手记）和批次3（日历、设置、夜巡v14g）；批次1仍待Claude验收。夜巡只保存草稿，不启用。方向/验收由Claude，Codex工程复核不代签视觉通过。
- 最终冻结构建：npm run build通过；npm test607/607，fail/skip/cancel=0；全部55个浏览器入口逐个55/55；visual problems=[]。292个源码/测试/服务端/依赖与13个dist SHA256回读无漂移；原125/127/129及批次1未认领文件字节保持，HEAD仍15dd5ba。未提交/推送/reset/stash。
- 专项含44px、320/390逐元素边界/裁切、axe、运行中reduce、长文字/空态/键盘回焦、一次反馈/失败保留、日历七天/全天/跨日/重叠/真实15分钟/红线、IME与busy重复Enter、单抽屉Tab循环与外部提示焦点、缓存后读取失败、夜巡跨午夜/同日/相等时长和不执行。保留首败，不改测试凑通过、不跳过、不加超时；设置/日历/夜巡新增Dialog可选焦点回收默认关闭，不改变其他页默认行为。
- 两批12张1440/390前后图，另引用批次1六张，共18张。前均取各批改动前dist；统一包补拍批次2最终dist。批次3银饰390有21个圆角边缘像素差，188可见元素计算样式/坐标相同，原因未证实；未掩盖或裁图。其他3张保护图相同，资产仓库/银饰源码及共享样式未改。
- 5178 node PID507，未停止/重启；只读静态HTML/JS/CSS三项200且与最终dist一致，未访问真实API。真实Vault/凭据/私人会话未读；data仅CURRENT.json哈希，仍cf914041e9395a8e77ed286847494122b38b74157cbe6090967086f28e8a52e4。默认宿主适配器测试中隔离，只用合成数据。
- 逐条测试调整、前后SHA、数据缺口、未做项和v14g/STYLE-GUIDE偏离理由见批次2/3与统一交接。目录大小/上次备份/访达、图书元数据/正文/进度、夜巡结构化任务/执行时点/回执等不编数据。资产置顶首败保留为未确认运行时原因的既有时序疑点，原脚本改前/改后重跑均10/10通过，不据此宣称消除竞争。
- Claude与用户均未验收；v14g浏览器点击未做，沿用用户允许的源码点检替代。运行服务真实业务闭环、真人输入法/日历/网络/书架未验证，不接云端。
- 正式交接：[统一验收141](docs/agents/handoffs/2026-10-04-codex-ui-unified-141.md)、[批次3](docs/agents/handoffs/2026-10-04-codex-batch3-141.md)、[批次2](docs/agents/handoffs/2026-10-04-codex-batch2-140.md)。证据：docs/agents/handoffs/evidence-2026-10-04-codex-batch3-141/。
- 当前写入者释放为精确“无”；唯一下一步：**交 Claude 统一验收批次 1、2、3**。已写共享状态，待Claude实际读取；未自动发跨客户端消息或代签已读。在此停止，不领新批次。


## Codex认领144（WB-20261004-144）：Claude验收143返修

- 输入143、写入者无；实际读取验收143第五节。用户授权F-01学习书架单列、I-01日历色块标题/点击、I-02逆向批注，并同批处理S-01/S-02/S-03/S-04/S-06/S-08；S-07导航名等待用户决定，不做。
- 回档：本聊天outputs/rollback-WB-20261004-143/，源码文档与dist逐文件tar回读SHA一致；含所有原未提交变化。data只CURRENT.json哈希，不读取内容或回档主库。
- 根代理串行写；子代理仅只读分析/复核。范围learning-v14.css、Calendar.jsx/calendar-v14.css、reverse-v14.css/ReverseEngineering.jsx、WorkspacePages.jsx/night-v14.css、PlannedPage.jsx/inbox-v14.css、AssetHistory.jsx仅timeline呈现、受影响正式专项/浏览器测试、dist、交接/证据/CURRENT。styles.css、资产仓库与银饰页面、服务端/接口/依赖/业务逻辑不改。
- 验证：先固定改前dist合成截图；F-01六宽度320/390/700/800/1024/1440封面比例/状态单行；I-01实测全文能容纳、短块无截字、鼠标原编辑与Esc回焦、只读聚焦原清单、原拖动/CRUD/IME/busy不减；I-02徽标<40%、卡间距<=12px、长中英文无越界。保留44px、逐元素/axe/动态reduce专项，build后npm test、全部浏览器逐个、visual；不放宽、不延长超时、不跳过，保留首败。
- 受影响七页补1440/390前后图，学习另1024；最终图与前后SHA/逐条断言变更/未做项同时放项目证据目录和用户outputs。视觉权威v14g/STYLE-GUIDE，Claude复验，Codex不代签通过。
- 不碰5178、不读真实Vault/凭据/私人会话；data只CURRENT.json哈希；只合成临时目录随机端口并隔离默认宿主适配器。不提交/推送/reset/stash，不接云端，不造数据。


## 验收143返修交接（WB-20261004-145，Codex）

- 输入143写入者无，703文件源码及13文件dist回档逐项SHA回读后认领144；输出145释放写入者。本轮10前端+5测试文件与CURRENT有变，其余687基线文件无漂移，125/127/Claude129既有改动保留。
- F-01书架仅页面CSS重置单列；I-01日历真实块实测全文显示、点击原编辑/只读聚焦、透明44px命中组与原拖动并存；I-02徽标内容宽、行内荧光、12px卡间距。S-01/S-02/S-03/S-04/S-06/S-08同批完成，S-07导航名不做。
- 最终build成功，npm test607/607、55/55浏览器脚本逐个、visual六宽度17页problems=[]；专项含44px、320/390逐元素、axe、运行中reduce及六宽书架/日历点击与动态重测。保留CRUD/IME/busy与恢复原断言，不加超时/跳过/放宽。
- 受影响七页1440/390及学习1024共15张前后图，前来自WB143 dist；原九页统一包和18张最终对比已复制项目证据目录。四张资产仓库/银饰保护图逐像素一致。
- 5178本轮未操作、连接或核验，不宣称返修已被运行服务采用；data仅CURRENT.json哈希cf914041…e4，不读取真实资料。未提交、推送、云端任务。Claude复验与用户终验未做。
- 正式交接：[返修145](docs/agents/handoffs/2026-10-04-codex-fix143-145.md)。唯一下一步：**交 Claude 复验验收143返修。** 已写共享状态，待Claude实读，未代签接手或验收。


## 派单148阶段交接（WB-20261004-150，Codex）

- 停在完整切片0边界：P01导航统一设置；P02书封3:4、书名稳定配色及极长书名完整字号适配；P03共同说明唯一且间距--s-5；P04日历平衡换行。LifePages.jsx补封面纯渲染与测量；不改业务/schema/接口/依赖。切片1、2未开始，四类新契约/能力未交付。
- 最终build通过，npm test607/607、55/55浏览器入口逐个、visual problems=[]。页内44px、320/390逐元素、axe、运行中reduce及六宽书架、254字节连续W书名和运行中resize通过；F01/CRUD/IME/busy原断言保留；两导航测试等价改名，其余新增约束。首轮长书名失败与截图安全门首败保留。
- 148开工回档706源码/13dist逐项SHA回读；7前端+5测试+CURRENT共13基线文件变化，其余693不变。149切片0回档和150最终回档可追溯，旧125/127/Claude129与后续未提交改动保留。
- 项目证据含17路由1440/390及学习1024共35组完整前后图、35合成对比；另3张极长书名图。银饰/资产主体像素与几何0差；1440整图仅设置导航文字534像素差，390整图0差，无遮罩。
- data仅CURRENT.json哈希cf914041…e4，零真实资料读取/系统调用/写入。5178零操作/连接/核验；不宣称已被目标服务采用。不提交、不推送、不加依赖、不派云端、无reset/stash。
- 切片1十二项与切片2四类契约/能力及首次真实运行清单全部待开发；本轮未解决真实数据缺口。唯一下一步：**交 Claude 统一验收**。已写共享状态，待Claude实读；未称已接手或验收。


## Codex认领151：续做派单148切片1与2

- 实读CURRENT150、AGENTS、COLLAB第6节与阶段150交接，707源码和13dist逐项SHA0漂移；复用150开工回档并封存改前dist。用户明确继续两片，覆盖150的待验收下一步，不把切片0工程通过当Claude验收。
- 切片1范围：pending/Home/PlannedPage/WorkspacePages/ProjectStatus/version-diff/ReverseEngineering/LifePages/Calendar/Settings(DiscoveryPages/App)/AgentContents/Assets详情、相应CSS、本机统计/解析/导出服务、schema、http路由和tests；INBOX-TRIAGE契约。银饰源码样式保护，资产卡墙保持，仅抽屉功能。
- 切片2先各写NIGHT-RUN/MODEL-API/AGENT-CONFIG-WRITE/VAULT-WRITE契约，再实现默认关闭、预览、备份、回读、回滚、留痕与钥匙串凭据；src/server/schema/tests所需适配，未知拒绝、费用硬停，不生成虚假的成功。
- 每片build→npm test→所有浏览器入口逐个→visual全绿留回档；新功能专项含失败/未知/权限/越界、44px、320/390逐元素、axe、运行中reduce；改前150dist与最终dist同合成数据1440/390前后图存项目，SHA/断言逐条/缺口/未做项总交接。
- 开发只合成fixture、所属临时根与随机端口，零真实Vault/凭据/会话读取与模型/Agent/夜巡调用、真实配置/知识写入或launchd操作。data只CURRENT.json哈希。5178完全不碰；不装依赖/提交/推送/云任务/reset/stash。子代理仅只读分析/验证及聊天候选，根代理串行应用。


## Codex认领169：派单168 UI v16 智能体群

- 输入168，start_head=15dd5ba70877180fcf251150cb460e5dfda4ba4c；基线源码/测试/视觉权威/dist已保存到本会话 work/dispatch168/baseline.tar.gz 与逐文件 SHA 清单，data 仅 CURRENT.json 哈希。
- 范围：智能体页面及所属样式、角色映射/精灵、会话适配器/提示词规则/必要HTTP接口、既有组件按Agent筛选接入、专项与需求变更断言、dist、项目内证据/交接/CURRENT。根串行写，子代理仅只读官方来源/功能清单/测试隔离审查。
- 视觉权威：用户确认的 v16 三稿、v16.css、sprites.json；复用素材，生图预算0。五层结构与除派活推荐外所有功能保留；默认点击才读，打开即读开关默认关。
- 验证：合成jsonl与隔离目录/运行器、规则与凭据过滤、复制逐字一致、只打开不输入发送、44px/320/390/axe/运行中减少动态效果、三状态×1440/390叠图及逐区差异、同输入改前后图、npm test/所有浏览器脚本逐个/visual全绿。原断言不放宽，需求改变逐条留前后SHA；首败保留。
- 禁止：不读真实会话/Vault/凭据，data仅CURRENT.json哈希；不访问或启停5178；不提交/推送/安装依赖/云任务/reset/stash；不代签Claude和用户验收。


## Codex认领430：资产圆角令牌等值修复

- 输入429/无写入者；当前HEAD与未提交工作区前像保存在 work/asset-radius430/baseline.json，目标CSS/CURRENT/台账及完整dist备份已保存。
- 源码仅 src/ui-v14.css 根补全块新增6px圆角令牌、src/assets-quick-copy.css 引用；样式数值、功能、数据、项目来源标识保持。
- 验证原令牌测试、完整单元、合成1440/390同场景像素对比与computed 6px、构建和原5178静态字节回读。只读独立复核；不增加测试豁免。
- 不提交、推送、安装依赖、重启后端；不动真实数据；保护所有既有改动。


## Codex认领432：项目列表单一来源标识

- 输入431/无人写入。work/project-source432/baseline.json 与 before/、dist-before/ 保存现有工作区和完整构建前像。
- 只改 src/ProjectsV16.jsx 左侧class/文案展示和移除右侧GIT、src/projects-v16.css 清理废弃标记样式；不改筛选、分类、项目路径、操作、功能与数据。
- 全量单元、原项目浏览器、既有来源专项按新展示断言验证1440/390/320、同场景前后图；构建及5178静态采用与保护回读。
- 不提交、推送、安装依赖或重启后端；既有改动和数据保留。


## Codex认领434：项目来源筛选与计数统一

- 输入433/无写入者；保存2065文件189链接保护基线、目标JSX/正式测试/CURRENT/台账及完整dist前像到 work/project-source434。
- 根因：433仅按当时仅展示授权修改左标，local计数和过滤仍按本地路径，导致与左标不一致。本轮用户明确授权统一筛选与数量，规则改为GitHub关联互斥分类。
- 源码仅 src/ProjectsV16.jsx：共用单一来源判据，数量、匹配和左标一致；筛选为全部/LOCAL/GIT，移除重复已关联入口。正式 tests/browser.mjs 按新3/1/2规则验证两筛选和刷新；不改底层数据/项目扫描合并/Git能力。
- 验证完整单元、正式综合浏览器与原项目浏览器、三宽来源专项和截图、构建和原5178回读；只读独立复核。
- 保留既有未提交改动，不提交/推送/安装依赖/重启后端。


## Codex认领444：REA第一阶段

- 输入443，无写入者；start_head与源码/测试/正式dist前像见 work/rea444/baseline.json 和 before/。
- 范围：src/reverse-recipe.js、src/ReverseV16.jsx及所属CSS、server/reverse-schema.mjs、server/schema.mjs、server/http.mjs、新增只读目标校验模块、相关单元/浏览器fixture、REVERSE-RECIPE.md、台账及交接。
- 接点：从严格数据校验、只读HTTP路径检查到录入/任务包/回贴/炼成纵向验证；临时合成目录与隔离适配器，不运行REA。
- 根代理串行写入，子代理只读审查。全量单元串行、受影响浏览器、1440/390成对图、两轴审查与最终保护回读。
- 后端变更先产候选dist在work/rea444，正式5178及dist保持，不重启或读写真实业务数据；不安装依赖、不读Agent配置/Vault、不提交推送。

## Codex REA第一阶段交回445

派单443范围本地候选完成：FN的REA目标、只读路径检查、本机伙伴任务包、证据/未知项、快照失效及炼成边界。最终1230/1230和新旧浏览器通过，两轴重要项关闭、同构建T2通过。工作台不运行REA；正式dist/5178未采用，未真实取证或代签验收。756基线文件和189链接保全，既有dirty保留。正式交接见最新445；写入者无，唯一下一步Claude验收REA第一阶段。

## Codex认领448：REA返修R1–R3

- 输入447无人写入，用户明确授权返修；只修改reverse-recipe.js、ReverseV16.jsx、必要局部CSS、REA单元与浏览器测试、REA契约及状态交接。保护基线work/rea448/baseline.json，实际前像work/rea448/before。
- 用户可观察结果：网站录入可复制独立Chrome/CDP命令，任务包交代用户手动启动/关闭和字面回环端点；64位证据通过、短示例拒绝；徽标明确“证据”并复制完整ID。
- 验证seam为公开任务包/配方解析与隔离浏览器真实录入/复制/回贴/回读；保留首败，定向及全量单元、候选构建/三宽浏览器/前后对比、固定diff双轴与T2。视觉path3继承既有数码世界，生图0。
- 不改正式dist、不重启5178、不运行REA或启动真实调试浏览器、不安装提交推送；不读取Vault/凭据/私人会话；441真人验收独立。447已明确无需Claude复验。

## Codex认领450：REA正式采用

- 449无人写入，用户明确授权构建、正式采用REA第一阶段含447返修及5178一次重启；精确授权留痕work/rea450/authorized-once.json。
- 范围仅本轮证据、正式dist及CURRENT/tracker/交接；11项完整REA交付冻结不变，不修改源/测试/依赖。start_head与实际dirty/保护指纹保存在work/rea450。
- 重建隔离候选与448已验17文件逐字节比较，通过后保留旧dist再采用。核对固定LaunchAgent、PID、工作/数据目录和空闲任务，写一次意向后只执行一次kickstart；结果未知只查询不重放。
- 完成以新PID/目录身份、17磁盘与公开HTTP、真实页面新录入控件和只读REA目标检查API回读为准；保护主库指针、收藏state和服务配置。不装依赖、不提交推送、不运行REA或写真实测试记录；真实REA/真人验收及441待验仍独立。


## Codex认领560：设计资产类型

输入559/无人写入。用户已批准C粉色像素画框并明确授权设计类型、完整包上传与两种复制逻辑。start_head、原文件前像、dirty清单与契约见work/design560；根代理串行写入，子代理只读。候选构建与合成验证，正式release555/5178/真实数据保持；不安装依赖、提交、推送。


## Codex认领566：设计类型ChatGPT用法纠正

输入565/无写入者，已核对565交接与20文件指纹。用户最新纠正覆盖调用名要求。9文件在本聊天隔离候选完成，最终1391/1391、设计主路径三宽及两轴/T2通过。根代理串行合入7源+2测试；保留565全部成果，不采用其待审界面更新。正式包只在563完整437文件上合入本次修正。基线和精确清单见work/design566；不安装Skill、不试写真实资产、不改Agent/Vault、不提交推送。


## Codex设计ChatGPT纠正交回567

9源测试文件合入，完整1391/1391、集成45/45、设计主路径三宽与两轴/T2通过。正式563→567单次切换，437文件和公开资源匹配，数据revision669及原生随手记保持。实际空表单去除调用名并显示ChatGPT默认生图说明，未创建真实资产。565的20文件完整保留、尚未采用；其旧563基底发布包不得覆盖567。详见最新567交接。写入者释放，用户自然验收未代签。


## Codex 认领572：原生 Codex REA

输入571，无写入者。用户明确授权开发，澄清不要求同一聊天同步，要求逆向分析能力、模型、规则和权限一致。范围为 reverse 会话适配、HTTP、schema、页面、必要测试与交接；根代理串行写入，子代理只读。基线 work/reverse-native572/baseline.json，保留全部既有 dirty。验证使用合成资料/隔离目录与非5178端口；不读取真实会话、Vault或凭据，不安装/修改Agent配置、不提交推送、不切换正式571。

## Codex认领578：七板块精简

输入577，无写入者。用户再次明确开始，自动检查保持暂停。基线及精确范围见work/seven578/baseline.json与contract.md。保留既有dirty、最新REA与图片随手记；源码/测试/交接串行写入，子代理只读。

## Codex认领580：三类型便签

输入579，写入者已释放。用户“一致”确认图片与功能规则，继而明确“你直接开发”；本轮由Codex直接实现。此前在独立候选保存848项当前未提交源码前像，18项便签改动与579逐文件比较无重叠冲突后接入。范围：便签模型/schema/API、网页/便签栏/编辑器/剪贴板/草稿与原生多窗、相应测试和交接；不改导航与无关模块、不改真实数据、不安装/重启/提交。start_head e6e5d8b74474ea408ebb171ab70415e32d57ada4；正式采用及真人验收单列。

## Codex 安全审计 11-18 · 隔离 PR 交接

- 隔离交接编号：`WB-20261118-CODEX-AUDIT-1118`。输入状态 `WB-20261108-699`；本节只在 `codex/audit-fix-1118` 分支，不改主目录既有认领，不表示 Claude 或正式服务已采用。
- 用户范围：安全审计、修高危与小范围行为不变的中危、推分支开 PR，不合并。正式 5178/5179、launchd、本机配置、真实数据均未改。
- 主线：审计取证 ✅（报告逐项证据）；9组修复 ✅（代码 `a2a74b5`，48项新增回归）；全量/报告/PR ✅（[草稿PR #85](https://github.com/Natsukashii1997/digiworld/pull/85)）；最后删除本轮worktree为本会话收尾动作，实际清理回执以本机主报告为准。
- 已修：D01 source-map-js、D02 Vite、D03 SQLite硬链接、D04快照目录链接、D05写回死锁、D06完整凭据脱敏/目录标题、D07同句柄白名单读取、D08 GET回显Key拒绝、D19钥匙串exists类型回读。
- 最终固定代码 `a2a74b55fefab4839e78f0f761e047ebdacf0a1f`；`npm test`：1677 tests / 1676 pass / 0 fail / 1 skipped（仓库外wiki-local集成未具备）；独立Standards/Spec均PASS。构建成功，仅本worktree产物。后续文档提交不改变15个源码/测试/依赖文件指纹。
- 报告：[安全审计11-18](docs/security/2026-11-18-audit.md)；本机要求的主报告 `/Users/nat/Sandbox/2026-11-17-codex-quota/audits/digiworld.md`；日志及SHA清单在同级 `evidence/digiworld/`；关联 issue #84、草稿PR #85（不合并）；分支通过Git Data API逐个保留本地提交SHA上传，原因是GitHub主站Git连接超时，API正常。
- 未修与原因：D09/D10高风险读取边界、D11多Vault保护、D12覆盖顺序、D13诊断保留、D14新建原子可见性、D16媒体保留、D18 MCP身份、D20/D21 synthetic夜巡隔离/恢复需单独决定；D15低危未修，D17待核实。上轮收藏点击高危已有独立PR #83，不在本轮重复或合并。
- 唯一下一步：常浩审阅报告的“需常浩决定”，先确定D09/D10/D11/D18的读取信任模型；本PR不自动合并，不推main，不运行采用。

### 2026-11-20 Claude：按独立审查返修并变基（PR #85 仍未合并）

- 来由：常浩清 PR 积压时回「你来修」。11-20 独立审查结论「修完再合」，意见全文在 PR #85 评论里。
- 变基到最新 main：`server/cockpit-read.mjs` 顶部导入行两边各加了一行，都保留。上面那节写的「#83 为独立 OPEN PR」已过时，#83 已合并。
- 修了审查的中等问题：`server/knowledge-writeback.mjs` 写回执那一步不再比主库版本、不再看预览过期和候选状态。原来文件写进 Vault 后、回执记下前，别处提交一次主库或预览刚好到期，就返回 409 并留下一条解不开的未决记录。现在和合并前 main 的做法一致：文件写了就记回执，再核对结果。
- 补 2 条用例（`tests/security-knowledge-deadlock.test.mjs`）：写入后有无关提交、写入后预览过期。修前 2 条都失败（`targetExists:true`、`applied:0`），修后通过。
- 测试：`npm test` 1730 tests / 1727 pass / 2 fail / 1 skipped。2 条失败都不是本 PR 的：入口测试要先 `npm run build`，构建后单跑 12/12 通过；`tests/capability-services.test.mjs` 那条在 main 上单跑同样失败（本机环境，原因没查，main 的 CI 是绿的）。以 CI 为准。
- 没修的审查意见（都是低危）：超时用固定毫秒数、驾驶舱读取遇变化不重试、属主和硬链接检查误拒会挡住启动、Key 回显的报错文案、目录身份含创建时间。上面那节列的未修项和「需常浩决定」不变。

## 更早的交接

正文里的日期都早于 2026-11 的小节，原样归档在 [docs/history/CURRENT-2026-10及以前.md](docs/history/CURRENT-2026-10及以前.md)；查常浩定过什么时和本文件一起搜。带编号的最近 20 节留在本文件，协作看板的标题链要读。
