# 2026-12-22 Claude：#180、#172 浏览器测试对齐现有页面

## 时间与授权

- 常浩 12-22 同意数码世界先做这一条。只改测试和说明，不改界面和产品行为。
- 分支 `claude/180-browser-tests`，从 `30a4d9d` 开始，合并前变基到 `9c63401`。

## 起因

- `tests/browser.mjs` 仍按 #93 之前的资产页写，主干第 39 行失败（期望 6 张卡，实际 2 张）。往后还有项目扫描、接力包、知识库、日历等已删除页面的断言。
- 三个脚本的准备步骤调用已回 410 的写接口；另有几个脚本测的页面在 `src/` 里已不存在。

## 改写的脚本

| 脚本 | 现在核对什么 |
|---|---|
| `browser.mjs` | 小工具合集主路径：提示词页、随手记、设置，加上隐藏但地址仍能打开的资产仓库、项目空间、Agent、参考 |
| `skill-source-browser.mjs` | 历史 Skill 的本机来源、个人改版的固定来源版本，导出 ZIP 的路径、字节、权限（DECIDED 2026-11-20） |
| `ui-dispatch151-assets-browser.mjs` | 固定来源版本与长标题边界，工作流部署包内容、固定旧版、SHA、缺依赖拒绝 |
| `rule-templates-fix-browser.mjs` | 项目详情里的装入情况：读取中、失败可重试、可升级、未确认的写入、没有装过 |
| `ui-v14-batch3-browser.mjs` | 设置：网络访问的草稿、保存、读取失败，日历与提醒事项授权 |
| `audit-a-browser.mjs`、`rea-update-recovery-browser.mjs` | 只把导航入口换成现在侧栏的名字，断言不变 |
| `assets-design-browser.mjs` | 断言不变。等第一次复制记完再复制第二份：连着点时第二次会因主库已变化转为「可补记」，机器忙时就失败（审查发现） |

`knowledge-v16-fixture.mjs` 补上与 `fixture.mjs` 相同的替身。原来用它的 `knowledge-reconfirm-browser.mjs`、`settings-knowledge-browser.mjs` 每次运行都会启动本机真实的 REA 体检和日历助手，体检还会读真实的 Agent 配置（审查发现）。

历史记录用 `tests/fixtures/agent-skill-records.json`（下线前的代码真实跑出的合成记录），直接写进隔离主库，不走已下线的写接口。

## `browser.mjs` 去掉或换掉的旧断言

| 旧断言 | 处理 |
|---|---|
| 资产页 6 张卡、收藏筛选 | 换成提示词页 2 张、三个类型页签计数、分类、置顶、搜索；主库仍有 6 份演示资产 |
| 界面导入 Skill ZIP | 收录入口已下线。往返导出改从首页打开历史 Skill 核对；缺 `SKILL.md` 的拒绝提示补进 `package.test.mjs` |
| 扫描项目目录、GIT / LOCAL 筛选 | 扫描已删除（#73）。换成按名册列出，刷新不改本机登记 |
| 接力包 | 写作入口已删除。换成四个 Agent 的只读档案；接口下线由 `relay-http.test.mjs` 核对 |
| 夜巡、知识库、历史、日历页面 | 页面已删除。换成旧地址回世界总览 |
| 两个标签同时编辑再冲突 | 现在同一时间只让一个窗口编辑。换成第二个窗口被拦，以及编辑期间别处改过时说明原因、拒绝覆盖，未保存的输入换窗口也能找回 |
| 自检里的模型连接 | 已下线（#111）。换成 7 行的完整名单 |

## 删除的脚本

| 脚本 | 原来核对什么 | 现在由什么覆盖 |
|---|---|---|
| `savepoints-v16-browser.mjs` | `#history` 存档点页的状态、选文件确认、凭据默认不选、未知结果查询 | 页面已不存在。留下的接口：`savepoints.test.mjs`（凭据、大文件、链接、冲突）、`savepoints-http.test.mjs`、`savepoint-relay-desk-calendar-records.test.mjs`（未知结果查询）；写入下线：`retired-writes.test.mjs` |
| `calendar-todo-browser.mjs` | `#calendar` 周视图、规划块与待办的写入和冲突、首次授权、首页今日卡 | 页面、写接口、今日卡都已不存在。读取与授权：`calendar.test.mjs`、`calendar-v16.test.mjs`；授权界面：`ui-v14-batch3-browser.mjs`；写入下线：`retired-writes.test.mjs` |
| `ui-dispatch151-calendar-health-browser.mjs` | 日历全天和跨日编辑、Agent 能力体检面板 | 两处界面都已不存在。体检接口：`slice1-records.test.mjs` |
| `agents-v16-browser.mjs`、`agents-v16-capture.mjs`、`agents-v16-fixture.mjs` | 旧 Agent 页的角色卡、技能清单、接力读取与预览；截图脚本和两者共用的夹具 | 页面已不存在。现在的 Agent 页：`browser.mjs`、`cockpit.test.mjs`；会话读取与脱敏：`relay-sessions.test.mjs`、`relay-http.test.mjs` |

`savepoints-v16-fixture.mjs`、`agents-v16-helpers.mjs`、`calendar-v16-helpers.mjs` 还有别的脚本引用，保留。

## 验证

- 新基线 [tests/browser-baseline.txt](../../../tests/browser-baseline.txt) 共 61 个脚本，返修后在 `541ee94` 上 3 个并行连跑两轮，两轮都是 61 PASS、0 FAIL（之后主干只多了文档提交）；补 `assets-design` 之前带探针跑过一轮，也是 61 PASS，没有启动真实 REA、日历助手，家目录里只查了 `claude`、`node` 可执行文件是否存在（探针看不到浏览器进程内部）。#148 基线的 41 个全部还在。
- `browser.mjs` 第一版末段约三分之一概率失败（审查发现）：没保存成的草稿由同一浏览器的窗口共用，旧断言只在草稿恢复前成立。改为核对恢复后的稳定状态，再连跑 18 次（12 次 3 个并行、6 次顺序）全过。
- `assets-design-browser.mjs` 改前 3 个并行 9 次全部失败，改后 24 次全过，人为把第一条记录的回包拖慢 400 毫秒也通过。
- 本机 `npm test` 1401 条全过。
- 破坏检查：在临时副本里改坏产品代码 8 处（ZIP 漏文件、来源跟随新版、读取中当成没有装入、不提示可升级、去掉单窗口锁、网络配置读取失败仍显示旧值、不恢复没保存成的草稿、冲突原因文字，各自重新构建），对应脚本都失败。其中有两组是两处一起改的。
- `collection-import-recovery-browser.mjs` 单独跑 4 次都过，3 个并行时两轮都失败，没有放进基线，原因未查。
- `project-catalog-live-browser.mjs` 连接正式的 5178，没有跑。

## 发现的产品问题（没有改）

1. 随手记保存失败后（写入出错或同一条已在别处改过），提示区出现英文内部错误，点侧栏也离不开这一页。发送那一刻的正文已经留在本机。原因在 `src/NotesV16.jsx` 的 `send`：触发按钮的节点被放进失败记录，保存草稿时无法序列化。
2. 冲突后的「用别处的」「另存为新便签」用鼠标点后冲突仍在、内容不变，「用别处的」用键盘回车有效。

`browser.mjs` 只核对冲突时不覆盖、输入可找回，没有核对这两处。修复时应补上对应断言。

## 未做 / 待办

- 基线以外的浏览器脚本仍按旧界面写，跑不通。#172 没有点名，这次没有动。其中 `accessibility.mjs` 等 6 个打开 Agent 页时会读真实的 Agent 指令文件，因为 `fixture.mjs` 没有给 `cockpitAgents`、`cockpitRules` 默认替身，修这些脚本前应先补上。
- `docs/DECIDED.md` 2026-11-20 条写「自检 6 行」，现在是 7 行（#185 加了 AI 接入），登记文字没有改。
- 工具合集下，历史 Skill 和工作流只能从首页「资产仓库」列表打开，列表最多 5 份；更早的历史资产在界面上不容易找到。按「隐藏不删」属已定行为，没有改。
