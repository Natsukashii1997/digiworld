# 2026-11-30 Claude｜#138 支撑体系「A 主板底座 · 角标」合并上线（PR #133 / #137 / #139）

- 输入状态：main `d665a48`（DECIDED 11-30 那行 `4315cac` 已登记）；PR #139 第 1 轮送审中，叠在未合并的 #137、#133 上。
- 执行者 / 范围：Claude，交接会话「【交接】数码世界·项目空间｜支撑体系主板样式合并上线」（local_33f62054，从 local_03036ef1 交接）。常浩 11-30 经驿窗回「本会话接手」，#133、#137 也由本会话推进；worktree `.claude/worktrees/132-gh-facts`、`134-two-tier`、`138-support-board`。
- 授权：交接简报（审查返修、合并、发布 5178、回读）；常浩 11-30 回「本会话接手」「都按推荐」（#133 以名册为准、顶栏分开标；#137 按版本合并；《工程流程》合并命令写法改短名）「验收」。

## 做了什么
- #139：第 1 轮返修——插针条从按视口定宽的 `.edge` 改成主板背景第一层 `background-attachment: local`；GET Index 44px 点击区上沿 -18px 落进滚动区，知识库 `.nm` 只有字宽并 `z-index: 3` 在命中上压过点击区（外观不变，1440 / 1280 逐像素比对一致）；三处橙色阴影改 `color-mix(var(--orange))`；补插针条、走线、命中、点击档案屏回归。第 2 轮通过后补 P3-04 像素检查（`0cad387`）；依赖合并后两次合并同步（不变基、不强推），同步复审通过（`2f2dfee`）；补改未复审 P3-05（`54420d1`）。审查链 `r1a22a45c2c502`。转单 #141、#142。
- #133：常浩定「以名册为准」（只读名册 github）；顶栏 issue 合计拆 `issuesPartial`（读不到）与 `issuesTruncated`（读满上限，数字后 `+`、标签「至少」）；GitHub 只读到一半时整体算失败、`pickNext` 不用那一半；推出的「合并 N 个 PR」读满写 20+。合计逻辑抽到 `src/projects-space-totals.js`（服务端也引用），纯逻辑测试进 CI。审查链 `r1a22793be5c01` 3 轮通过。
- #137：`git rebase --onto origin/main 36ba3ca` 去掉旧 #133 提交，冲突只在 import 一行；变基复审通过（审查链 `r1a22818802a04`）。
- agent-kit #188 / PR #189：《工程流程》第 5 节合并命令写明仓库只写短名（`digiworld#139@…`），执行器合为 `ec403bb`。

## 合并与发布
- #133 → `23de1c5`（合并执行器）；#137 → `a70a8f8`（执行器结果不明后，常浩回「都按推荐」，`gh pr merge --squash --match-head-commit f44e38a`）；#139 → `24fe12c`（合并执行器）。主目录已拉齐。
- 发布 wb-20261130-pr139（11-30 15:34）：干净副本 `~/Sandbox/2026-11-30-digiworld-release-pr139`；服务端只改两处只读读数逻辑，依赖、扩展相同，只备份 plist；4 秒就绪，pid 66907。回滚：plist 两处路径改回 `wb-20261125-pr129`。
- 真实数据回读与截图：`~/Library/Application Support/PersonalAIWorkbench/evidence/release-pr139-20261130/`（`switch.sh`、`switch.log`、`readback.mjs`、`readback-after.log`、`readback-gh.log`、截图）；截图副本 `evidence/138-support-board/real-5178-*.png`。常浩 11-30 回「验收」，DECIDED 11-29、11-30 两行已补实现提交与截图。

## 验证
- 浏览器回归：projects-tiers-browser 13 条、projects-space-browser 13 条、project-relations-browser 13 条 PASS；新测试拿改前代码跑会挂（插针条 390 下只有 3 次亮暗交替、部分失败两条）。
- `npm test`：本机当天负载 50–110，有计时类超时、每次不同；涉及的 projects-space 测试单跑全过；CI 全部通过。
- 回读用无头 Chromium，WKWebView 桌面外壳里没看。

## 未完成与风险
- 当天本机连 GitHub 频繁 TLS 超时，回读时 17 项里 12 项 GitHub 读数失败，顶栏显示「有项目读不到」；网络恢复后刷新即可，未在网络正常时复看。
- 数字分身 ADR-016、ARCHITECTURE.md、DECIDED.md 里 `merge_act.py auto <仓库#PR>` 同样含糊，那几份改了要先问常浩，未动。
- #141（多附属件角标排法）、#142（令牌检查覆盖 rgba，约 480 处存量）待以后做。

## 唯一下一步
无必做项。可选：网络正常时在 5178 点一次刷新，确认 GitHub 读数与顶栏「至少 / 读不到」显示。
