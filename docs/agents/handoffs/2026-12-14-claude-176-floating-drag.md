# Claude 交接：随手记便签栏拖动后记住位置（#176，PR #177，2026-12-14）

## 更正（同日）

- 原生 `随手记.app` 已在 2026-11-05 按驿窗 PostPane `docs/DECIDED.md` 停用，常浩日常用的是驿窗侧栏猫球挂件的小窗（`postpane/src/crates/host/src/float_notes.rs`）。本轮修的是停用的原生程序，装机后又把它启动了，出现两个球；常浩指出后已正常退出（进程 68563 结束），没有重建自启。DECIDED.md 已加更正行。
- 下面「登录自启登记不在了」不是遗留问题，是停用的结果，不要重建。
- 驿窗小窗本身也是每次打开摆回球旁、且没有拖动入口（窗口无边框、不给 IPC），需要在 PostPane 仓库另做。

## 结果

- 常浩 12-14 原话：「随手记要能实现可以拖动」（附桌面随手记便签栏截图）。
- 查明：便签栏顶栏从 10-23 起就能拖（`HeaderDragView` + `performDrag`），但每次展开都由 `placePanel()` 放回悬浮球旁，拖过的位置不保留。
- PR #177 经 ChatGPT 工程审查两轮（审查链 `r1a27288784200`，L1）通过，按策略合并为 `ba5fd30`（执行器记录 `m-20261214113108-3b0eb3`），#176 关闭。主目录已快进到 `ba5fd30`。
- 已替换正式原生程序 `/Users/nat/Applications/随手记.app`（由 main `ba5fd30` 编译，产物 `work/floating-release-ba5fd30/`），草稿区 `/Users/nat/Applications/FloatingNotesState` 原样保留。替换前正式版未在运行；替换后按 `start-at-login.sh` 同样参数启动一次（PID 68563，悬浮球可见）。

## 改了什么

1. `Preferences` 加可选字段 `panel`（屏幕 UUID + 左上角）。旧文件没有这个字段时为 nil，行为同原来。
2. 只记用户移动：移动通知 `queue:nil` 同步处理；程序摆放中（`placingPanel`）、窗口仍在程序摆的位置（`placedFrame`）、换屏 2 秒内、屏幕组合和上次摆放时不同，都不记。0.4 秒防抖写 `preferences.json`。
3. `placePanel()`：有记住的位置且那块屏幕还在，就在该屏内收回后打开；否则回到球旁。
4. 悬浮球菜单和应用菜单加「便签栏回到悬浮球旁」。
5. `Geometry.check()` 补越界和原样保留用例；`--diagnostics` 下记录 `panelMove` / `panelMoveDuringPlace`。

## 验证

- `build.sh` 编译通过，`--self-test` 输出 PASS（候选、正式各一次）。正式程序 `codesign --verify --strict` 通过。
- 候选版用隔离草稿区、无服务地址（离线页）实测，System Events 辅助功能操作、CGWindowList 读位置（屏 1920×1080）：首次展开不写 panel；移到 (600,200) 写入；收起重开、杀进程重启都在 (600,200)；可见时复位，诊断记录这次移动为 `panelMoveDuringPlace`，之后 panel 为空；越界 (5000,3000) 重开收回 (1540,403)。
- CI `test` 通过（只跑 Node，不编译 Swift）。

## 审查

- 第 1 轮返修 FN177-P1-01：监听挂 `.main` 队列，程序摆放可能被误记为用户拖动。第 2 轮已验证关闭，出口「通过」，受审 `2e70e521214c78388b691bc01b6c076e6b632bb3`。
- FN177-P2-01（物理拔插显示器）代码层面接受，留本人验收顺带验证；FN177-P2-02（真实鼠标拖动）转常浩本人验收；FN177-P2-03（换屏 2 秒内拖动不保存）判定不成立。

## 回滚

- 程序：退出随手记后，把 `work/floating-backup-20261214/随手记.app` 用 `ditto` 拷回 `/Users/nat/Applications/随手记.app`。
- 偏好：备份在 `work/floating-backup-20261214/preferences.json`。新字段对旧程序无害（旧程序解码时忽略），一般不用恢复。
- 代码：`merge_act.py revert digiworld#177`。

## 遗留

- **登录自启登记不在了**：`~/Library/LaunchAgents` 里没有随手记的 LaunchAgent，系统登录项也没有。谁撤的、什么时候撤的查不到。本轮没有重建（属于持久配置，未获要求），重启电脑后随手记不会自己起来。
- 常浩 12-14 用真鼠标试过后回「验收」，已登记 DECIDED.md。拔插外接屏仍未在真机验（FN177-P2-01）。
- 顶栏可拖区域原生层是顶部 52pt，网页顶栏高 58pt，最下面 6pt 拖不动，没改。
