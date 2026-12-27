# 2026-12-22 Claude：#216 其余旧浏览器脚本的去向，回归基线 129 个

## 时间与授权

- 接 [#180、#172 的交接](2026-12-22-claude-180-browser-tests.md)「未做」第一条，由协调会话 12-22 派单。只改测试和说明，不改界面和产品行为。
- 分支 `claude/216-legacy-browser`，从 `0269ce6` 开始，合并前变基到含 #215 的 `76dcc9c`，之后随主干变基，之后到含 #234 的 `f8e160a`；12-25 起改为合入主干，之后合入 #252 的修复。

## 结果

不在原基线里的 77 个旧脚本：改写 51 个、删除 25 个，`project-catalog-live-browser.mjs` 连接正式的 5178，保留但不跑。另新写 `cockpit-browser.mjs`，把 #215 修好后转绿的 `notes-save-retry-browser.mjs` 也收进来，加上 #215 自带的 `notes-save-failure-browser.mjs`，基线由 61 个增加到 115 个，加上 #232 自带的 `tool-wheel-browser.mjs`、#234 自带的 `settings-ai-line-browser.mjs` 、#240 自带的 `floating-notes-slip-browser.mjs`（合入主干时登记）和 #242 自带的 `notes-selection-browser.mjs`，合计 119 个。#252 把查出的产品问题修好后，8 个留红脚本转绿进基线，另有它自带的 `product-fixes-browser.mjs`、`collection-desk-guards-browser.mjs`，现在是 129 个。

不在基线里的还有 2 个：`cockpit-narrow`、`narrow-fit`，量的是 1280 以下的宽度。产品只做电脑版，按规定不修，断言保留。其余 8 个（`notes-toggle-busy`、`notes-copy-ime`、`cockpit-contrast`、`small-controls`、`collection-drop-busy`、`search-reload`、`notes-reconnect-retry`、`projects-heading`）曾因产品问题不通过，#252 修好后都已通过。为绕开这些问题加的「已知未达标」放行和大部分等待、重读已撤掉。仍留着四处，产品修好后已不是必需，留着只为机器很忙时少误报，没有放宽断言：`project-status-browser.mjs`、`seed-projects.mjs` 在目录核实不了时重读；`collection-cocktail-browser.mjs` 拖放前先滚一段；`collection-plate375-browser.mjs` 拖入前等网络静下来。

## 隔离

`tests/isolated-host.mjs` 统一给出 Agent 指令、规则、项目名册、my-skills、日历、GitHub 查询、AI HOT 和设计灵感采集器外网、AI 接入探测的替身，所有直接起服务的浏览器夹具都在 `discovery` 最前面展开它。补好之前没有运行点名的 6 个脚本，也没有运行 `agent-inventory-browser`、`agents-inventory-browser`。

GitHub 查询是带探针运行时发现的：`project-status-fixture.mjs` 原来只换了远程可见性，GitHub 面板会用本机已登录的 `gh` 去查合成仓库名（只读，没有带出本机内容）。

`tests/browser-scripts.test.mjs` 随 `npm test` 核对：替身和 `fixture()` 起的服务都不返回家目录里的内容；起服务的夹具都把替身展开在 `discovery` 最前面；能单独运行的脚本都进了基线，例外要写原因。

## `collection-import-recovery-browser.mjs` 为什么并行时失败

脚本抢跑，不是产品的并发故障。刷新后分组读取仍被脚本桩成 503；机器忙时分组先读失败，本机还没有已保存的分组可对照，这时点「核对上次收藏」，页面按设计拒绝覆盖分组。旧脚本只看了一次恢复按钮在不在，没等到就往下走。单独跑时分组请求恰好落在恢复之后，所以能过。改为等确定状态：改前 4 个并行 12 次失败 6 次，改后 24 次全过。

## 最终连跑时处理的三处偶发失败

- `notes-context-format-browser.mjs`：看到服务端写入就离开，页面还没收到保存回执，重开时按设计恢复到编辑状态。改为等「已保存」。回执延后 1.5 秒：改前必失败，改后通过。
- `projects-space-browser.mjs`：热力条偶发 0 格。曾让合成夹具在 Git 读取超时、目录身份核实失败时重读；#252 放宽产品自己的时限后已去掉重读。失败当场没有留下接口返回，原因是推断，依据是人为造出两种超时都会让提交读数变成「读不到」。
- `notes-rich-browser.mjs`：见产品问题第 14 条。曾改成等正文稳定再选字，#242 修好产品后已去掉，恢复原来的「选中后立即炼入」。去掉后连跑 12 次失败 1 次，查出的是第 24 条，曾改为勾第二个任务前等上一次保存收尾，#252 修好后已去掉。

12-27 又处理五处，都是脚本隔着进程去抓一闪而过的状态或等得太短，产品没有问题；判断有没有放宽，都用改坏的产品副本或坏样本试过：

- `transfer-reduce-browser.mjs`、`interaction-browser.mjs`：复制成功的火花只跑 420–580 毫秒。改为在页面里记时刻、拉长演出计时。
- `collection-redesign-browser.mjs`：新收藏的高亮标记只挂 600 毫秒。改为收录前先在页面里盯着。
- `ui-v14-checks.mjs` 的「减少动效后 SVG 不再变」：取样期间正好有读数返回会误判。改为没有请求进出时才比较，没有请求却变了照样失败。
- `batch-b-browser.mjs`：等 76 MiB 恢复包的预览放到 90 秒，依据写在脚本里。

## 连续复制两张 Design 卡

`assets-design-browser.mjs` 拦住第一张的回包再复制第二张，核对第二张带旧版本号、返回 409、转为「可补记」、没有写入；点「补记记录」后各计一次，不再复制。原来说由 `assets-copy-browser.mjs` 核对的注释已改准。

## 删除的脚本

表里的「界面没有覆盖」指界面已不存在，没有可核对的对象。

| 脚本 | 原来核对什么 | 现在由哪里覆盖 |
|---|---|---|
| agent-inventory-browser | Agent 家目录与 Skill 来源清单、受阻与缺失、只读 | `agent-inventory.test.mjs:20,57,95,167,256,305`；现行 Agent 页 `cockpit-browser.mjs`。界面没有覆盖（#147） |
| agents-inventory-browser | 内容清单分组、链接分类、开关预览、只读 | `agent-contents.test.mjs:43,72,96,108,142,165,201`。界面没有覆盖（#147） |
| agent-roles-browser | 角色卡编辑保存 | 字段与校验 `agent-roles.test.mjs:17,26`。编辑保存没有覆盖，编辑界面已删（#147） |
| ui-v14-agents-home-browser | 旧名册与档案；首页四块、44px、窄屏 | 首页 `home-v16-browser.mjs`（八种宽度、44px、axe）和 `ui-final-254-browser.mjs`；Agent 页 `cockpit-browser.mjs`。旧名册动画没有覆盖，已删（#147） |
| aihot-learning-browser | 拉取前说明、列表、不可信链接、失败保留缓存、关闭网络 | `aihot.test.mjs:66,88,167,181,221,260,348`；关闭网络的界面 `ui-v14-batch3-browser.mjs:77-121`。列表界面没有覆盖（#147） |
| aihot-v16-browser | 四种状态、标题完整、原文链接、收藏 | `aihot.test.mjs:66,88,221`、`aihot-latest.test.mjs:8,42,55`、`aihot-recovery.test.mjs:18-25`、`aihot-v16.test.mjs:2`。列表界面、从 AI HOT 收藏没有覆盖（#147） |
| calendar-v16-browser | 周视图、规划块编辑、提醒、到点提醒、授权 | 读取与授权 `calendar.test.mjs:20,41,83,94,125,144`（助手失败只核对状态与规划块，没有核对周视图和提醒列表的返回）；时间精度与旧提醒保留 `calendar-v16.test.mjs:4,5`；写接口回 410 `retired-writes.test.mjs:84,101`；授权界面 `ui-v14-batch3-browser.mjs:123-145`。周视图与到点提醒界面没有覆盖（#180 前页面已删） |
| collab-board-browser | 八站状态、来源依据、口令复制与留痕 | `collab-board.test.mjs:50,87,155,180,237,297,408,489,537`；现行复制与留痕 `projects-v16-browser.mjs:17-32` |
| collab-snapshot-browser | 口令与留痕绑定同一份快照、回执丢失补记 | 留痕的状态编号、哈希与剪贴板一致且不含正文 `projects-v16-browser.mjs:19-22`（复审后补）；重读不一致不复制不留痕 `projects-v16-browser.mjs:29-30`；回执丢失同 ID 补记 `projects-v16-browser.mjs:59`；协作页编辑稿没有覆盖，页面已删（`5361d68`） |
| collab-template-browser | 九站模板、锁版与升级、跳站、返修、待议清单 | `collab-protocol-v1.test.mjs:64,75,98,120,153,172,189`、`workflow-template.test.mjs:11,26,46`。绑定与升级界面没有覆盖（`5361d68`） |
| collab-v16-browser | 冲突、缺失交接阻断、复制前重读、离页不迟到打开 | `collab-protocol.test.mjs:72,92,146,165,292,312`；重读与复制失败 `projects-v16-browser.mjs:29-32`；离页后不复制、不迟到打开 `projects-v16-browser.mjs:48-58`（复审后补）。协作页界面没有覆盖（`5361d68`） |
| ui-v14-collab-browser | 线路图七宽、未知前序、复制失败不留痕 | `collab-protocol.test.mjs:117,127,187`；复制失败 `projects-v16-browser.mjs:31-32`。线路图界面没有覆盖（`5361d68`） |
| inbox-v16-browser | 待处理抽屉、建议采纳与拒绝、旧链接 | 建议接口 `knowledge-profile.test.mjs:231,263`；未存档天数 `inbox-v16.test.mjs:4`；旧地址回首页 `nav-zones-browser.mjs:141-148`。抽屉界面没有覆盖，已无入口（`5361d68`，#116） |
| knowledge-browser | 连接、扫描、切源、版本冲突、部分结果 | `knowledge-connections.test.mjs:98,134,157,188,205,226,286,320`、`knowledge-http.test.mjs:114,187`；设置页「重新确认目录」用的同一张表单，回包丢失、版本冲突后先刷新核对、不自动重发 `knowledge-reconfirm-browser.mjs:11-58`（复审后补）。其余界面没有覆盖（#180 前页面已删） |
| knowledge-query-browser | 正文查询的失败、过期、迟到、分页 | `knowledge-query.test.mjs:26,95,144,246,314`、`knowledge-search.test.mjs:101,127,164,189,206,227`、`knowledge-http.test.mjs:60`。界面没有覆盖（#180 前页面已删） |
| knowledge-agent-bright-browser | 各 Agent 的 MCP 接入状态 | `knowledge-agent-status.test.mjs:29,54,76`。界面没有覆盖（#180 前页面已删） |
| knowledge-feishu-browser | 飞书核验、跨源检索、撤权 | `knowledge-feishu.test.mjs`；连接模块的普通入口拒绝飞书地址、不读取账号，由同一文件「普通连接入口不接受飞书地址」核对（合并前审查后补，测的是模块入口，不是 HTTP 接口）；默认关与未核验不能开放的界面 `knowledge-v16-browser.mjs` 第 3 段。登记与检索界面没有覆盖（#180 前页面已删） |
| knowledge-feishu-space-browser | 飞书整库登记与核验 | `knowledge-feishu-space.test.mjs:80,114,132,145`。界面没有覆盖（#180 前页面已删） |
| knowledge-zones-browser | 三区统计、划分规则、个人说明 MCP、建议采纳 | `knowledge-zones.test.mjs:18,35,45,89,207`、`knowledge-profile.test.mjs:124,144,180,207,231,263,308`；个人说明 MCP 界面 `knowledge-v16-browser.mjs` 第 1 段。三区与采纳界面没有覆盖（#180 前页面已删，#116） |

| 脚本 | 原来核对 | 现在的覆盖 |
|---|---|---|
| seven-sections-browser | 九页导航、旧地址、搜索、不读撤下模块 | 并入 `nav-zones-browser.mjs:88-212` |
| visual | 逐页截图、溢出、留白、弹层、顶栏标题 | 并入 `accessibility.mjs`。夜巡卡片、设置能力表格的版面检查：页面或表格已不存在。Agent 与项目详情抽屉的截图没有迁；项目详情由 `project-status-browser.mjs` 核对 axe |
| ui-continuous362-r4-browser | 首页日历现在线与文字间距 | 没有覆盖，功能已不存在（`0f03467`） |
| ui-layout564-browser | 溢出、首页收藏计数间距、空槽等高与说明、AI HOT 日期 | 溢出：`accessibility.mjs`；空槽焦点：`project-status-browser.mjs`；`.hx-summary-total`（`f418d22`）、`.pj-empty-hint`（`fb1a665`）、AI HOT 页（#147）已不存在。日期字段清洗：`aihot-latest.test.mjs:56-58`，显示没有覆盖 |
| audit-ui-preservation | 10-22 一次改动前后两份 dist 的版面对比 | 一次性工具，依赖不存在的 `work/audit602/`。溢出与 axe：`accessibility.mjs`（只有桌面宽度） |
| audit-navigation-browser | 窄屏设置分类、旧伙伴卡的横滑提示与方向键 | 两个控件都已不存在（`4d4b5b1`、`5361d68`）。现在的 Agent 切换：`browser.mjs:229-240`（鼠标）、`accessibility.mjs`「只用键盘选 Agent」 |

随它们删除的助手和夹具：`agents-v16-helpers`、`aihot-v16-fixture`、`calendar-v16-helpers`、`collab-v16-helpers`、`inbox-v16-fixture`、`knowledge-fixture`、`night-v2-fixture`、`savepoints-v16-fixture`、`target-fixture`、`ui-v14-batch2-fixture`，都已没有引用。

## 改写时换掉的主要断言

| 旧断言 | 现在 | 依据 |
|---|---|---|
| 导航、首页、搜索里有资产仓库、项目空间、Agent、规则、参考 | 断言不出现；页面用地址打开后核对 | DECIDED 2026-12-17 |
| Skill 的复制、交付、恢复 | 旧 Skill 只读、可导出；交付和计次改用走同一段代码的旧版 ZIP 设计 | DECIDED 2026-11-20 |
| 资产类型页签 7 个、新建 7 类、标签筛选 | 页签 3 个、新建 2 类、分类筛选 | #93 |
| 随手记控件一律 44×44 | 待办勾选 44×28、便签栏按钮 36 宽 | DECIDED 2026-11-20 |
| 同上 | 复制和删除 28×28、标题右侧新建按钮 44×40、加粗 32×44、主标题输入行 44×32；其余仍 44 | **没有已定依据**，只是现有样式（`0f03467`、`7fd2048`、`5085bf8`）。基线里逐个登记，只防继续变小；44px 的要求由 `small-controls-browser.mjs` 核对，#252 后已通过；加粗和主标题输入行已满 44×44，登记已撤 |
| 资产页控件一律 44×44，卡片置顶 32×32 | 五种小控件和新建设计里的「选择效果图」（高 36）按现有尺寸登记，置顶 30×30；其余仍 44 | 同上，来自 `9acb852`（#93） |
| 便签复制时不出现任何未捕获错误 | 只在「中文输入未完成时点复制」这一步放过一句原文，其他照旧 | 产品问题第 12 条；#252 修好后这段放行已删 |
| 三个新工具标「待定」、是占位页（本次改写时的状态） | 没有待定标记，各自有功能区；悬浮窗在普通浏览器里只有说明 | #199、#200 |
| 设置页「AI 接入」抽屉写「数码世界不调用在线 AI」 | 抽屉里切换执行方，重开页面后仍有效，文件整理器跟着变 | #199、#200 |
| 与本机旧发布包比较（`notes-copy-layout` 逐像素、`notes-paper` 比卡片几何） | `notes-copy-layout` 核对绝对的位置和尺寸关系；`notes-paper` 只核对颜色和内容，几何由前者核对 | 旧包只在一台电脑上有，样式 10-28 已改 |
| 搜索 400 份在 500 毫秒内，在测试进程计时 | 上限和「一轮必须达标」都不变，改在页面内计时；再次搜索仍等到全部来源读完，但先等打开浮层时的主库重读结束再起算 | 不把测试进程自己的往返算进去；连同重读一起算的原有核对没有删，移到 `search-reload-browser.mjs`，机器忙时不通过，见产品问题第 18 条 |
| 脚本的默认等待上限 5–15 秒 | 约 40 个脚本改为 15–60 秒（`scan-coordination374` 为 60 秒），`accessibility` 不变，`ui-final-254` 由 30 秒收到 20 秒 | 机器忙时页面几秒才出来。它是找元素的兜底时间，不是性能要求；代价是变慢类的退化要更久才会失败。写明的时限没有加长：提示消失 6 秒、复制动效收尾 4 秒（画布失败时点击后 2.3 秒）、「打开前读取超时」10 秒内出现、搜索 500 毫秒 |
| 等保存、等状态收敛的轮询上限 | `evolution-loop`、`notes-rich`、`notes-v16` 由 50 次改 200 次，`notes-quick-create` 由 60 次改 200 次，`collection-redesign` 由 5 秒改 15 秒，`scan-coordination374` 等停稳由 10 秒改 60 秒，`projects-freshness` 等请求发出由约 1 秒改约 10 秒 | 与上一行同理；等到之后的内容断言不变 |
| `scan-coordination374` 的合成接口延迟 | 调短，例如 900→700、200→100 毫秒 | 仍能区分快慢两种读取 |
| `ui-refine351` 空槽高度不超过存档的一半 | 空槽只占一行，69 像素以内 | 改成卡带槽（`fb1a665`）后存档本身只剩一行高；依据是 `docs/design/ui-v17/SYSTEM-BRIEF.md` |
| 共用的溢出检查（`ui-v14-checks`） | 不查筛选标签横滑轨道 `.filter-tabs-row` 里面的元素 | 轨道本来就横滑，由 `filter-tabs-browser` 核对 |
| `ui-refine358` 首页间距从 `header` 底边量起 | 有「今天」一栏时从 `.hx-today` 底边量起 | 首页在标题和内容之间多了这一栏，量的仍是相邻两块的间距 |
| 停滞阈值改后读一次项目状态就断言 | 只有返回「项目目录无法核实」时重读，最多 20 次；核实之后的判断断言不变 | 产品问题第 2 条：`diskutil` 当时限时 2.5 秒，机器忙时读不到目录身份，与停滞判断无关；#252 已放宽到 10 秒，重读仍留着 |
| 运行中开启「减少动态效果」，150 毫秒后没有动画（只查知识仓库一页） | 16 页逐页查，切换后 9 帧内没有动画、微尘已清空，之后 20 帧也不再动；先等侧栏 160 毫秒的文字变色过去再切换 | 旧脚本也是页面静下来才切换；见产品问题第 15 条 |
| 读取失败的页面用 axe 全部规则，只放行第三个机架的标题跳级 | 规则范围不变，只放行 `.projects-v16` 里的 `h3` 和第一个机架的 `h4` 标题跳级 | 机架 `h4` 是同一个跳级，位置随合成数据变了；`h3` 是 `fb1a665` 去掉「在推进」那个 `h2` 后新出现的，见产品问题第 20 条。#252 修好后两处放行都已删，`projects-heading-browser.mjs` 已通过 |
| 资料位置不符时点「重试」，本机草稿区写 0 次、记录逐字不变 | 等 1 秒后的自动保存也过去，逐次核对写入内容：都是原草稿、原资料位置，只多 `phase:'draft'`，共 2 次 | 点外面保存退出（`0d3c248`）；2 次**没有已定依据**，是现在的实际行为；原断言在 `notes-reconnect-retry-browser.mjs`，#252 修好后已通过，见产品问题第 21 条 |

下面是 #252 之前的情形，现在除 `narrow-fit`、`cockpit-narrow` 两个 1280 以下的脚本外都已通过并进了基线。当时这些要求在改写后的脚本里没有守住，原样留在不进基线的脚本里。这些脚本在主干上都不在基线，所以没有哪条要求是从基线里移出去的；要让它们进基线，得先改产品或登记为已定，两样都不在本次范围内。

**12-25 更新**：清单审查指出其中 15 处放宽没有常浩同意的记录。常浩回「按现状登记并合并」，已分 7 行写进 `docs/DECIDED.md`，按已知未达标处理，不是永久认可；改好产品后把原要求移回基线。`notes-rich` 选字前的等待不在这 15 处里，清单审查单独指出；常浩回「先修这个毛病」，已由 #242 修好产品，等待也已去掉。上文和下文写的「没有已定依据」「没有登记依据」是登记之前的情况。

| 改写后的脚本 | 没守住的要求 | 留红的脚本 |
|---|---|---|
| `accessibility` | Agent、规则页 `#5d6987` 文字的对比度 | `cockpit-contrast` |
| `assets-pin`、`assets-warehouse`、`notes-copy`、`ui-dispatch155`、`ui-v14-batch2` | 若干控件至少 44×44（置顶按钮 32） | `small-controls` |
| `collection-redesign` | 320、1024 宽展开确认删除后按钮不越界 | `narrow-fit` |
| `notes-copy` | 中文输入未完成时复制没有未捕获错误 | `notes-copy-ime` |
| `ui-final-254` | Agent 页、名册读不到时的项目空间，390、320 宽不溢出 | `cockpit-narrow` |
| `ui-refine351` | Agent 页 390 宽不溢出 | `cockpit-narrow` |
| `ui-refine351` | 名册读不到时的项目空间，窄屏不溢出 | `narrow-fit` |
| `nav-zones` | Agent 页有内容时 390 宽不溢出（现在只核对读取失败的版面） | `cockpit-narrow` |
| `ui-v14-batch2` | 320 宽两个新建按钮的文字放得下 | `narrow-fit` |
| `notes-reconnect` | 点重试写 0 次、记录逐字不变 | `notes-reconnect-retry` |
| `notes-rich` | 上一次勾选还在保存时，再勾另一个也生效（当时改成等上一次收尾再勾；产品问题第 24 条，不在上面 15 处里；#252 修好后等待已撤） | `notes-toggle-busy` |
| `search` | 主库重读算在内的 500 毫秒 | `search-reload` |
| `ui-refine358` | 存档标题 `h3` 不跳级 | `projects-heading` |

原基线脚本自己的断言没有放宽，但改写时有几处改动让它们比以前更容易通过。#252 之后的现状：

- 已撤：`tests/projects-space-fixture.mjs` 在目录核实失败或读 Git 超时时重读 10 次。
- 仍在：`tests/seed-projects.mjs` 登记合成项目时目录核实不了最多重读 20 次，仍不行就报错（以前是不报错地漏登记；只在 macOS 上这样，其他平台读不到卷标识，照旧跳过），用到它的有 `project-catalog`、`project-relations`、`projects-space`、`projects-tiers`、`ui-v14-projects`。
- 已撤：`collection-plate375` 等上一次收藏收尾再拖入、拖放前先滚一段；拖入前等网络静下来仍在。连续拖入的情形由 `collection-drop-busy-browser.mjs` 核对。
- 仍在：`collection-cocktail` 拖放前先滚一段，避开产品问题第 22 条的自动滚屏边区。
- 仍在：`notes-context-format` 等页面显示「已保存」再离开。

`seed-projects.mjs` 和 `project-status-browser.mjs` 的重读对着产品问题第 2 条：机器忙时 `diskutil` 超时，页面显示目录无法核实。#252 已放宽时限，但这两处重读仍可能盖住这条的退化。

## 验证

最终代码的 SHA、`npm test`、两轮基线、清单审查和独立审查结论写在 [PR 229](https://github.com/Natsukashii1997/digiworld/pull/229) 正文，绑定到那个 SHA；本节只记跑法和过程，不代替正文里的结果。

- 基线跑法：2 个并行，连跑两轮，每个脚本起跑前等 1 分钟负载降到 40 以下，假家目录加已装的 Chromium。
- 探针（第一轮，挂在每个脚本的进程里）：没有启动真实 `gh`、日历或逆向助手，`gh` 只有合成桩；没有访问真实的 `~/.claude`、`~/.codex`、`Documents`、`Library/Application Support`。
- 破坏检查：复审后补的几处断言逐个改坏产品代码，都会失败；审查方另在自己的副本里做过。
- 独立审查：没参与写代码的 Claude，逐版复审。清单审查另查出计时起止点、动效核对范围等几处放松，均已恢复或单独留红。

达到两轮全过之前的完整连跑也如实记下，失败都已在上文说明原因或处理：

| 提交 | 两轮结果 | 失败原因 |
|---|---|---|
| `7a93a6c` | 115/0、114/1 | `notes-copy`，产品问题第 12 条 |
| `7ae0193` | 115/0、115/0 | 之后主干合入 #200，需重跑 |
| `8acc638` | 113/2、113/2 | #200 的设置页改动，产品问题第 13 条和过时断言 |
| `40f383b` | 115/0、100/15 | 第二轮合盖睡眠，作废 |
| `40f383b` | 114/1、110/5 | `notes-context-format` 抢跑；另 4 个在负载过百时超时，单跑全过 |
| `c51ed1f` | 114/1、115/0 | `projects-space` 热力条；`npm test` 另有 1 条计时测试超限（`scripts/hooks.json` 已注明忙时会超时），单跑 3 次全过 |
| `36e2330` | 115/0、114/1 | `notes-rich`，产品问题第 14 条 |
| `efd575a` | 115/0、115/0 | 之后按清单审查补强断言，需重跑 |
| `c85599a` | 112/3、第二轮跑 37 个时 2 个失败后停 | 负载 53–175，等待超时；其中 `collection-plate375` 见产品问题第 17 条 |
| `7575d95` | 第一轮跑 28 个时 `collection-plate375` 失败后停 | 产品问题第 17 条 |
| `4cda529` | 115/0、114/1 | `projects-space` 等技能统计超过 15 秒，与大量调用 `diskutil` 的 `project-status` 同时跑；当时没有留下请求记录，原因是复现后的推断。平时这一步约 4 秒，`diskutil` 被多个进程同时调用时拖到 32 秒。15 秒上限保留，没有放宽 |
| `200c60c` | 116/0、114/2 | `ui-v14-batch3`（与主干完全一致）查出设置页「AI 接入」一行截断，就是产品问题第 13 条：这一行读完得早才会量到，3 个并行、共跑 24 次也失败 1 次；修好之前基线会偶尔因它失败，没有放宽。`search-c1` 等「打开前读取超时」的提示 10 秒没等到；失败时的截图上提示已经显示，所以点击生效、产品也给了提示，只是没在 10 秒内被脚本等到，是页面计时晚了还是测试工具没及时看到，没有查明。同一段在 5 个进程里共循环 225 次，点击到提示都在 8 秒出头；另写的点击循环 200 次、整份脚本 24 次，都没有复现。脚本改为失败时报出当时的页面，时限不变 |
| `97bef49` | 第一轮跑 68 个时 1 个失败后停 | `collection-cocktail`（原基线脚本）拖卡片后没有进组。推断是落点贴着窗口底边，触发自动滚屏，松手慢了就落空：停 1.5 秒再松手，两次都复现；先滚开边区后停同样久也能进组。`collection-plate375` 有两处同类，一并改 |
| `4cff17c` | 116/1、116/1 | 两轮都是 `ui-dispatch155-data`（本次改写的脚本）：首页列表只放 5 份，都没用过时按版本时间排，夹具里 7 份资产靠相差 1 毫秒分先后，落在同一毫秒时要点的那份排不进去。失败当时没有留下资产时间，这个原因是推断；同样的造数据步骤作者跑 40 次有 16 次排不进，审查方重跑 40 次有 2 次，随机器快慢变化。改为把其余几份写成更早的时间，断言没有动，改后作者和审查方各跑 40 次都排得进；另查了从首页列表打开资产的 19 个浏览器脚本（含 `browser.mjs`），都不受影响 |
| `5a0de9e` | 117/0、117/0 | 两轮全过，`npm test` 1464 项全过；之后合入主干的 #236、#238、#240 并登记 15 处，最终代码的结果见 PR 229 正文 |

机器负载很高时，仍可能有脚本等待超时，已知的有 `batch-b`（产品问题第 11 条）和 `projects-space`（产品问题第 2 条）；`batch-b` 只把等备份下载的上限放宽到 90 秒（76 MiB 的包在忙机器上要 17 到 34 秒）；`projects-space` 的夹具重读已去掉。

CI 曾经卡住：合成项目登记失败时直接报错的写法在 Linux 上每次触发，`project-relations.test.mjs` 失败后服务没有关闭，`npm test` 到 15 分钟被取消。本机是 macOS，`npm test` 一直全过，所以改夹具后要看 CI，不能只看本机。

## 发现的产品问题（除 1280 以下的第 9、19 条外都已修好）

第 13 条由 #234、第 14 条由 #242 修好，其余由 #252 一次修完。第 9、19 条只在 1280 以下出现，产品只做电脑版，不修。第 8 条只改了说法：个人说明建议目前没有采纳入口，另见 #116。第 16 条的外观尺寸基本不变，可点范围放到 44×44；待办勾选 44×28 按 2026-11-20 的决定不动。下面保留当时的记录。

1. **安全体检没读到 Git 状态时仍写「未发现问题」**（`src/ProjectStatus.jsx:183-191`）。
2. **机器很忙时项目状态整屏变未知**：`server/directory-identity.mjs:14` 给 `df`、`diskutil` 限时 2.5 秒，超时就当目录无法核实。实测单次 `diskutil` 平时 0.12 秒，16 个并发 0.88 秒，28 个并发约 2.5 秒；每次读项目都会重新调用。
3. **Agent 页、规则页辅助文字对比度 2.85–3.59，要求 4.5**（`src/tokens.css:59` 的 `--faint`）。断言在 `cockpit-contrast-browser.mjs`。
4. **卡片「复制全文」的 TRANSFER OK 铺满整张卡片约 1.3 秒**，遮住标题和正文：`.asset-copy-labeled`（`src/assets-v2.css:223`）没有定位，覆盖层落到了卡片上。没有断言。
5. **个人收藏第一次读取分组失败后点「重新读取分组」**，没有草稿也弹出「丢弃未保存的分组草稿」，取消就不重读（`src/collection/app/components/DeskView.tsx:811`）。没有断言。
6. **Agent 页、规则页的行数在文件末尾有换行时多算 1**（`server/cockpit-agents.mjs:71`、`server/cockpit-rules.mjs:153`）。
7. **规则页点「本页目录」后高亮跳到下一块**（`src/RulesPage.jsx:217`，原因是推断）。
8. **提示指向已不存在的入口**：个人说明写「进入待处理」（`src/KnowledgeZones.jsx:101`，#116），飞书来源要求登记节点（`src/KnowledgeV16.jsx:35`）。
9. **1280 以下放不下**：收藏阅读面板操作条（320、1024）、新建便签按钮（320）、项目空间「名册读不到」提示里的长路径（320–430）、规则页（390）在 `narrow-fit-browser.mjs`，Agent 页（390、320）在 `cockpit-narrow-browser.mjs`。产品只做电脑版，12-25 登记为已知未达标，两个脚本保留。
10. Agent、资产、提示词、随手记四页标题跳级，不违反 WCAG A/AA，已在 `accessibility.mjs` 按页登记。
11. **生成完整备份时整个本机服务停住**：`server/full-backup.mjs` 的 `packDirectory` 用同步压缩，76 MB 数据约占 3.3 秒 CPU，机器忙时几十秒，期间其他请求都在等。本机空闲时实测一次，生成期间另一个请求等了 3.9 秒。`batch-b-browser.mjs` 每步 12 秒的上限没有放宽，机器很忙时会因此失败。
12. **便签正在输入中文时点「复制」，偶尔冒出未捕获错误**：`src/note-clipboard.js` 的 `copyNote` 把同一个失败分给纯文本、HTML 两份剪贴板内容，浏览器没来得及接手就报错。45 次里 3 次，提示每次都正常显示。`notes-copy-browser.mjs` 只在这一步放过这一句原文；不放过任何错误的断言在 `notes-copy-ime-browser.mjs`（连续点 200 次）。
13. **设置页「AI 接入」一行显示不全**（#200 起）：约需 1094px，1440 宽只有约 748px，1280 宽约 588px，后半句被截成省略号，也没有悬停提示。常浩 12-23 点名修这一行，已由 #234（PR #235，`f8e160a`）修好；`settings-ai-line-browser.mjs` 随之进基线，设置页的截断检查恢复为不放行任何元素。

14. **随手记里选中一段字后，页面一重绘选区就没了，再点「炼入焚决」会变成整条炼入**：没有富文本结构的便签（现在新建的普通、待办便签，以及旧便签）每次重绘都重新生成行编号（`src/note-document.js:8,49`，`src/NotesV16.jsx:34`、`src/NoteEditor.jsx:25`），整段正文被换掉。按代码，卡片任何一次重绘都会这样；用探针派发一次窗口 `focus` 可稳定触发，切走窗口再切回来走的就是这条重新读取（`src/App.jsx:250-264`）。对话框会照实显示整条内容。存有富文本结构的便签（时间轴、带样式、用工具栏切过列表或粘贴过富文本的）不受这一条影响。常浩 12-25 回「先修这个毛病」，已由 #242（PR #251，`826534f`）修好；`notes-selection-browser.mjs` 随之进基线，`notes-rich-browser.mjs` 选字前的等待已去掉。
15. **侧栏切页的文字变色不会被运行中开启的「减少动态效果」打断**：`.nav-item` 的 `color` 过渡 160 毫秒，会照常播完。样式规范写「动画全部停止，包括运行中切换」，这种短暂变色算不算没有写明。没有断言。
16. **小于 44×44 的控件**：资产页的分类筛选（高 36）、卡片置顶和删除（30×30）、卡片分类下拉（高 22）、复制全文（高 36），新建设计的「选择效果图」（高 36），随手记的复制和删除（28×28）、新建按钮（高 40）、加粗（宽 32）、标题输入行（高 32）。样式规范写「控件至少 44×44」；12-25 按现有尺寸登记为已知未达标。断言在 `small-controls-browser.mjs`，在 320、390、1280、1440 宽核对；改好产品后移回原脚本，之前保留。
17. **个人收藏上一次收藏还没收尾时，再拖进一张会被忽略，也没有提示**：`src/collection/app/components/DeskView.tsx` 的 `runImport` 在 `importInFlight` 或 `isLoading` 时直接返回，不发请求。机器忙时这段收尾会拉长到几秒，按代码，刷新后刚加载时同样如此（没有单独断言）。断言在 `collection-drop-busy-browser.mjs`（把收尾的健康检查推迟 4 秒，稳定复现）；原基线脚本 `collection-plate375-browser.mjs` 因此偶发失败，已改为等加载结束再拖。
18. **每次打开搜索都重读整个主库**（`src/useSearchSources.js`）：合成 22 MB 时，机器空闲约 0.3–0.5 秒，负载 70–100 时 1.5–9 秒，期间结果照常显示，只是仍标着读取中。原有的「首次、再次搜索各不超过 500 毫秒，重读算在内」移到 `search-reload-browser.mjs`，起止点和上限不变，多数时候是首次搜索超；机器空闲时能过，忙时不过。
19. 新建设计的「选择效果图」在 320 宽被挤成 45×106，文字竖着折行。产品只做电脑版，仅记录。
20. **项目空间旧页（`?projects-v16`）的存档标题从 `h1` 直接跳到 `h3`**：`fb1a665` 去掉「在推进」标题后出现，不违反 WCAG A/AA。断言在 `projects-heading-browser.mjs`。
21. **悬浮便签资料位置不符时点「重试」，会把原草稿再写 2 次本机草稿区**，记录多出 `phase:'draft'`；内容没有丢，也没有串到另一个位置。断言在 `notes-reconnect-retry-browser.mjs`。
22. **收藏拖到窗口上下边 110 像素内会自动滚屏，停一下再松手可能放不中原来对准的分组**。没有断言。
23. **设置页「完整备份」一行末尾被截断**：合成数据下 1280 宽需要 617px，只有 588px，1440 宽放得下；正式 5178 上 1440、1280 宽都被截断（12-23 只读实测）（`src/settings-v16.css` 的 `.st-res`）。修 #234 时实测发现，常浩只点名「AI 接入」一行，这一行没有改，也没有脚本核对。
24. **随手记连着勾两个任务，第二下可能不生效**：上一次勾选还在保存时，`src/NotesV16.jsx` 的 `toggle` 直接返回，第二下被忽略；会短暂弹出「先核对或重试失败输入，再修改任务。」，但并没有失败的输入，原因是 `send` 一开始就把本次修改记进 `failure`（第 83 行）。保存期间页面还挂着「保存结果待核对，输入仍保留。」，只勾一次也会出现。把第一次保存的回应压住 1 秒可稳定复现，#242 改动前后都一样；平时保存很快，机器忙时才容易碰到。以前每次重绘都会重建整段正文，测试工具发现元素没了会自动重点一次，所以没有暴露（推断）。断言在 `notes-toggle-busy-browser.mjs`。

第 3、9、12、13、14、15、16、17、18、20、21、24 条由脚本复现，第 19、22、23 条实测，第 5 条用探针复现，第 11 条实测过压缩用时，其余来自改写脚本时的观察和读代码。

上一份交接登记的随手记两个问题已由 #215（`76dcc9c`）修好。改写时发现它还会让当场「核对并重试」存不上，修好后对应断言已通过。

## 未做 / 待办

- 1280 以下放不下的几处：产品只做电脑版，不修，两个留红脚本保留。
- `collab-protocol-v1.test.mjs:189` 里的 `SECRET-BODY` 断言是空转的，本次之前就有，没有动。
- 服务端仍计算「缺交接、写入者冲突时禁止复制」（`copyBlocked`），`src/` 里没有界面读它；是否有意去掉没有查到记录。
- 三条替代覆盖只在 macOS 上跑（`macOnly`），CI 的 Linux 环境会跳过，要在本机 `npm test` 才核对。
- `docs/history/`、旧交接和旧切片的验收记录里仍提到 `visual.mjs` 等已删脚本，属历史，没有改。
- `tests/` 里 `agent-audit-fixture`、`capability-fixture`、`fake-native`、`floating-notes-preview`、`source-audit-fixture` 在本次之前就没有引用，没有动。
