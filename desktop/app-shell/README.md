# 数码世界桌面应用（原生外壳）

`数码世界.app` 是一个 Swift + WKWebView 窗口壳（SwiftPM 构建），只加载常驻服务 `cn.personal-ai-workbench.server` 提供的 http://127.0.0.1:5178/，不自己拉起服务。写法照牛马之家（work-desk `desktop/macos/NiumaHome.swift`）。bundle id `cn.personal-ai-workbench.app`。

替代原来的 Safari「添加到程序坞」网页应用：网页应用打开会用磁盘里的旧首页，发布后黑屏（全局 G-16）；包内文件不能改（G-15）；Safari 不给网页用按需下载的系统字体。

## 划词翻译（#190）

- 常驻：关掉窗口、从程序坞退出（右键图标选「退出」，或 ⌘Tab 选中后按 Q，#245）都只收起窗口，菜单栏留图标（打开数码世界、工具轮盘、划词翻译开关、授权辅助功能、开机自动打开、退出）。装在「应用程序」或「个人应用程序」里的正式版第一次启动登记开机自启、弹辅助功能授权；`work/app-shell` 里的试装副本不碰这两项。
- 划词：别的应用里拖选或双击选中后，鼠标旁浮出小图标，点了才翻译（`Selection.swift`）。取字先用辅助功能读选中文字，不经剪贴板（`AXText.swift`）；Chrome 这类 Chromium 应用第一次读不到时先打开它的辅助功能树再读一次。辅助功能说不清的应用（微信、飞书，#193）：拖的不是窗口、不是滚动条之类的控件就照样浮出图标，点了图标才给原应用发一次 ⌘C，最多等 0.8 秒认领这次拷贝、读出文字，再按所有权还原剪贴板（`ClipboardBorrow.beginCopy` / `claimCopy`）；这类应用只给复制、不给替换。辅助功能只当加分项、不当门槛：它说没选中但按下时鼠标是文字光标（I 形），也照样浮出图标走拷贝；原应用按鼠标所在的窗口认（`AXText.pidUnderPointer`，跳过程序坞铺满全屏的透明窗口），点在后台窗口上直接拖选也算；按住 Shift 点击扩展选区也算。拷贝的 ⌘C 在核对原应用仍在前台后走系统键盘通道（`.cghidEventTap`）。
- 替换（`ResultPanel.swift`）：先核对原进程、原输入框、原选区（位置和文字，位置读不到就不给替换）都没变；优先经辅助功能直接写回，并只读原位置那一小段核对结果；只有明确没写进去、原选区再核对一遍仍一致，才借剪贴板（只在本机），⌘V 只发给原进程，等输入框有反应、剪贴板没被别人改过才还原，原本为空就清空；结果说不清时不补写。
- 判定逻辑（翻译方向、取字顺序与批次、辅助功能树、请求编号、替换核对、写回结果、粘贴确认、替换提示、剪贴板借用、小窗重载）在 `Sources/DigitalWorldCore`，`xcrun swift test --package-path desktop/app-shell --scratch-path work/app-shell/spm-test`（手动构建、测试都带 `--scratch-path work/app-shell/…`，和 `npm test`、`build.sh` 共用 `work/`，不在包目录里生成 `.build`） 跑单测（本机 Command Line Tools 只带 swift-testing）；`tests/app-shell-core.test.mjs` 在 macOS 上顺带跑它。
- 翻译：只用 Apple 翻译（`Translator.swift`，macOS 26+，本机完成，要先在系统设置下载中文、英文语言包）。中文译成英文，其他语言译成中文。语种判断见 `LanguageDirection.swift`：系统识别器对短词基本靠猜（「tommy」猜成瑞典语），所以很短的拉丁文字没把握、或英语拼写词典里有，就按英语；中英夹杂按汉字数和英文词数看哪种为主，英文词多过汉字又超过 4 个才当外文（三个词以上、带 the、to、now 这类虚词的短句也算），网址、邮箱、路径不计；其余没把握的只在 Apple 翻译支持的语言里挑。系统翻译服务闲置会退出，刚被拉起时已下载的语言包也会短暂报「没装」，所以隔 0.4 秒再试，约 2 秒后仍没有才提示去下载。Apple 翻译会把每处换行变成空行，段数和原文行数对得上时按原文还原（`LineBreaks`）。
- 拷贝取字最多等 0.8 秒：剪贴板变了但还没有文字就继续等（有的应用先清空、稍后才写；紧跟第一次变化 0.15 秒内的变化算同一次拷贝，再晚的当成用户自己复制的，不认领也不覆盖），到点仍没有才说「拷贝到的不是文字」，并在系统日志记下当时的剪贴板类型（不记内容）。
- 结果小窗：不抢焦点的浮窗加载本站 `#/translate`（`src/TranslatePopup.jsx`），按钮经 `dwTranslate` 消息交回外壳；只在选中时光标在输入框里才给「替换」。
- `#selection` 页经 `dwNative` 消息读状态（权限、语言包、开机自启）。
- 核对：`open work/app-shell/test/数码世界试装.app --args --try-translate "文字"` 不经划词直接弹结果小窗。
- 签名（#249）：正式版用本机自签的固定证书「PostPane Local Signing」（和磁盘瘦身、驿窗同一张），系统按「编号 + 证书」认应用，重新编译后身份不变，辅助功能的授权重装后还在（2026-12-25 实测），屏幕录制按同一办法认，没有单独测；没有证书 `build.sh` 就停下，不退回临时签名。试装版是临时签名，每编一次系统就当成新应用，要用辅助功能得重新勾。

## 超级剪贴板（#195）

- 移植自 Maccy（MIT，来源提交和原文见 `THIRD_PARTY_NOTICES.md`）：过滤标记、类型取舍、去重、搜索、浮窗行为。它的存储用 SwiftData，本机 Command Line Tools 编不了，改用系统 SQLite；不带它的任何第三方依赖。
- 监听（`ClipboardHistoryController.swift`）：每半秒查一次剪贴板变化计数，变了先只看类型和来源应用，带密码类、临时、自动生成标记的，暂停时，或来源应用被排除的，都不读内容。来源应用按当时前台的应用算。
- 跳过划词的借用：`ClipboardBorrow.claim(on:)` 报出哪些变化是数码世界自己造成的（临时译文、拷贝取字、还原），历史不记；借用前先查一次剪贴板，免得漏记用户刚复制的内容。
- 存储（`ClipStore`）：`~/Library/Application Support/digiworld/clipboard/history.sqlite`，目录 0700、文件 0600，不进完整备份；保留 30 天、最多 500 条，固定的不清，单项超过 5MB 不存；删除即抹掉。
- 小窗（`ClipboardPanel.swift`）：菜单栏剪贴板图标左键开合、右键出菜单，不设快捷键；加载本站 `#/clipboard`，能接键盘但不激活数码世界。选一条：放进剪贴板（只在本机）、收起小窗、核对原应用仍在前台后发 ⌘V；没有辅助功能权限就只复制。
- 图片（`ClipImage.swift`）：记录时把长边压到 240 存成小图，列表和轮盘格子用它；轮盘的详情卡要看清时，网页发 `image`，带上要显示的长边像素（`most`），外壳从存着的原图一次缩到位（#247），不另存，以前记下的图片也能看清；网页按屏幕像素一格对一格摆，再缩一道字会发毛。外壳在状态里用 `previews: true` 告诉网页它给得了，旧外壳没有这句，网页照旧摆小图。
- 网页经 `dwClipboard` 消息读写，外壳只认本站主页面。转存在网页侧（`src/clipboard-transfer.js`），走现有接口。
- macOS 15.4 起后台读剪贴板受系统「从其他 App 粘贴」授权管；不是「允许」时不自动读，页面和小窗写明并给入口。
- 核对：`open -n -g work/app-shell/test/数码世界试装.app --args --clipboard-board 测试名 --clipboard-store /绝对路径/history.sqlite`，用单独的剪贴板和历史库，不碰正式的；加 `--try-clipboard` 启动后直接弹小窗。

## 万物悬浮窗（#199）

- 三种来源（`OverlayController.swift`）：窗口用系统的窗口选择器（`SCContentSharingPicker`），选哪个才能看哪个；框选屏幕区域和核对参数要「屏幕录制」权限；图片直接读选中的文件。最多同时 6 个。
- 显示（`OverlayItem.swift`）：不抢焦点的置顶窗，`SCStream` 实时画面只在内存里，不存盘、不联网、不采声音；关掉就停止采集。拖动挪位置，拖边缘按比例缩放，点一下回原应用，移上去出透明度和关闭。悬浮窗里不能直接操作原窗口。
- 尺寸、比例、点击与拖动的区分等判定在 `Sources/DigitalWorldCore/OverlayRules.swift`，有单测。只参考了同类项目的做法，没有搬代码。
- 菜单栏图标里有「万物悬浮窗」子菜单；网页经 `dwOverlay` 消息读写，外壳只认本站主页面。
- 核对：`数码世界 --try-overlay-image 路径`、`--try-overlay-region x,y,w,h`、`--try-overlay-window 应用名`、`--try-overlay-pick`（弹系统选择器）。
- 「屏幕录制」和辅助功能一样跟着签名走，重装后要不要重新授权见上面「签名」一条。

## 工具轮盘（#232）

- 呼出（`WheelPanel.swift`）：在任何应用里按鼠标滚轮键或 ⌥Tab，鼠标旁出现一圈工具，指到哪个就在外面展开它的下一步；再按一次、Esc、点圆盘外面或中间空着的地方都会收起。菜单栏图标里有「工具轮盘」（放在屏幕中间）和「按鼠标滚轮键呼出轮盘」「用 ⌥Tab 呼出轮盘」两个开关；主菜单的「工具轮盘」里是同样三项，自带屏菜单栏放不下图标时用它。
- 滚轮键用一个只盯左右键以外的鼠标键的 `CGEvent` 监听接住，原应用收不到这一下（否则网页会同时打开链接、关掉标签）；画布软件里按住滚轮键拖动也因此不起作用。按住 ⌘、⌥、⌃ 或 ⇧ 再按，会连同修饰键一起交给原应用；侧键不管。接住要辅助功能权限，没给时不接，菜单里写明，点一下去授权。
- 快捷键用系统的 `RegisterEventHotKey` 独占登记，不需要权限，也不监听别的应用的键盘。别的应用已经占着 ⌥Tab 时系统回 -9878，菜单里会写明，每次打开菜单再试一次。
- 窗口铺满鼠标所在的屏幕、透明、不激活数码世界，层级和弹出菜单一样（盖得过常驻在屏幕边上的小组件），加载本站 `#/wheel`，启动时就加载好。样子和每一步做什么都在网页里（`src/ToolWheel.jsx`、`src/tool-wheel.js`、`src/wheel-actions.js`），改这些只发网页，不用重装外壳：页面每次打开时比对首页引用的脚本，换了就在收起后重新加载。文件整理整套在盘上走（#256，`src/wheel-organizer.js`、`src/WheelOrganizer.jsx`），收起后网页还要接着等 AI 的结果，所以这个网页控件设了 `inactiveSchedulingPolicy = .none`；不设的话实测收起约 3 秒后就被系统冻住，下次呼出才醒。
- 玻璃（`WheelGlass.swift`，#236）：网页的 `backdrop-filter` 糊不到别的应用的窗口，所以外壳在网页下面垫系统玻璃。形状由网页算好发来（`src/wheel-glass.js`：每块的位置、圆角、外形的点、出场动作），外壳只照着铺，圆心挖空；改样子只发网页。macOS 26 起用 `NSGlassEffectView`，更早用 `NSVisualEffectView`。打开时外壳告诉网页会垫玻璃（`glass: true`），网页才把底色画成半透明；没有这句（旧外壳、浏览器）就画近实色。出场的缩放和淡入由外壳连玻璃带网页一起做，两层才对得齐；旧系统的模糊层跟不上转动和缩放，外壳用 `still: true` 告诉网页，两边都只淡入。形状没通过核对时，网页撤掉玻璃、改画近实色。
- 网页经 `dwWheel` 消息请求：`ready`、`shown`、`glass`、`close`、`reload`、`open`（打开主窗口的某一页，可带要接着办的事，页面用 `src/handoff.js` 取）、`paste`、`pasteClip`、`clipboard`、`link`、`diskslim`（带 `clean` 是直接清），以及下面「对眼前那个应用做的事」几条；剪贴板、悬浮窗、划词的开关复用 `dwClipboard`、`dwOverlay`、`dwNative`。外壳只认本站主页面。
- 对眼前那个应用做的事（#240）：第二圈只放点一下就办完的动作，外壳打开轮盘时用 `acts: true` 告诉网页它认得这些，旧外壳没有这句，网页只显示「要更新桌面应用」。
  - `page`、`press`、`finder` 在 `FrontApp.swift`，都走系统辅助功能、放后台队列：认前台窗口的网址；替用户按收藏插件的按钮；认访达当前文件夹（要开着「显示路径栏」）。鼠标指到「采集当前网页」和两种收藏时读一次网址，用来显示是哪一页，不存盘；另两样点了才做。
  - 按收藏按钮前临时打开浏览器的 `AXEnhancedUserInterface`，等按钮的动作清单里出现 `AXPress` 才按（早按了系统回成功，网页却收不到），用完还原。网页收到的是真实点击，插件「只认真人点击」没有改；按钮编号和进度文案跟 `browser-extension/collection/content.js` 走，有测试核对。
  - `text`、`translate` 先收起轮盘，等键盘回到原应用再取选中的字（`Selection.swift` 的 `take`），读不到再借剪贴板拷贝一次并还原。「翻译并替换」译完走和点「替换」同一条路、同样核对，认不准原输入框就只给译文；不会替用户按发送。
  - `pin` 直接钉住原应用最前面的窗口；没给屏幕录制权限或认不出时退回系统的窗口选择器。
  - `say` 在鼠标旁出一行结果；轮盘又打开了就不出，由网页写在详情卡上。带上 `open: { page, detail }` 的那行能点，点了打开主窗口那一页；带上 `stay: true` 的只数人在用电脑的秒数，走开了一直留着；放在鼠标上方，放不下就放到下面，不压着指针（#258）。外壳打开轮盘时用 `tips: true` 告诉网页它认得。
- 便签条（`SlipPanel.swift`，`slip`）：单独一张便签的透明浮窗，内容是本站 `/?noteId=new#/float`，和便签栏里是同一个卡片组件。同时只有一张；按住日期那一行拖动，高度跟着内容走；⌘ 回车或点到别处收成卡片，Esc、⌘W 收起。没存成的草稿留在本机，下次打开接着写。
- 主窗口里的网页不能发「直接清」：`diskslim://clean…` 一律不转交给系统，只有轮盘能发；`diskslim://panel/…` 照常。
- 第一圈的「Lark」（#265，原来「设置」的位置）：点一下收下呼出轮盘时指着的飞书消息或文档。前台不是飞书、从菜单栏打开轮盘、一键收录没在运行时，点了只说明原因。应用认它登记的 `materialsnap` 链接类型；发 `materialsnap://capture?x=&y=&row=`，位置是呼出轮盘时的鼠标（主屏左上为原点），`row` 是那一刻指着的消息编号（没指着消息是 `none`），列表滚动后对不上就不收；不把它带到前台。主窗口里的网页不能发，一键收录那边也只认数码世界正式版的签名，试装版发了不生效。
- 贴回和剪贴板小窗同一套：放进剪贴板（只在本机）、收起、核对原应用仍在前台后发 ⌘V；没有辅助功能权限就只复制。
- 读「刚复制的文字」：密码类标记、来自不记录的应用的，点了也不读；暂停记录或系统授权不是「允许」时，鼠标指到不读，点了才读。应用启动之前就在剪贴板里的内容认不出来源，只认密码类标记。
- 铺满屏幕，所以有几条不靠网页的退路：失焦就收；呼出后 2 秒没画好，或者点击、按键后 1 秒页面没应答、轮盘已经不在页面上，就收起并重新加载；页面没就绪时只在鼠标旁出一行提示。
- 坐标换算、快捷键登记结果、滚轮键归谁、剪贴板给不给看、玻璃形状的核对、便签条放哪在 `Sources/DigitalWorldCore/WheelRules.swift`，网页标题、收藏按钮的结果、当前文件夹和哪些链接不转交在 `FrontRules.swift`，都有单测。形制参考 [LumaRing](https://github.com/potatoQi/LumaRing)（MIT）的双圈轮盘，只参考做法，没有搬代码。
- 核对：加 `--try-wheel` 启动后直接弹轮盘，`--try-wheel-at x,y` 指定位置（鼠标所在屏幕，左下为原点）。正式版在跑时试装副本的 ⌥Tab 会显示被占用。

## 构建

```bash
bash desktop/app-shell/build.sh                  # 试装到 work/app-shell/
bash desktop/app-shell/build.sh ~/Applications   # 装成正式应用
```

- 编到「应用程序」或「个人应用程序」的是正式版，编号 `cn.personal-ai-workbench.app`；编到别处的都是试装版，编号后面多 `.trial`，应用包叫「数码世界试装.app」，偏好设置、授权和剪贴板历史库都和正式版分开（规则在 `identity.sh`、`AppCopy.swift`）。同号会让系统设置的「退出并重新打开」拉错应用（#238），所以正式版要直接编到 `~/Applications`，不要从试装目录拷过去。
- 试装版不带参数启动时，读的仍是系统剪贴板，记进 `~/Library/Application Support/digiworld/clipboard-trial/`，不沿用正式版的「暂停记录」和「排除应用」；核对时照旧加 `--clipboard-board`、`--clipboard-store`。
- 旧脚本编的试装版叫「数码世界.app」，编号和正式版相同，不要再打开。
- `WORKBENCH_URL` 改加载地址，默认 http://127.0.0.1:5178/。
- 图标由 `desktop/app-icon/source-1024.png` 生成；满版方图交给系统切圆角，macOS 27 实测不会套灰底。
- 目标位置已有别的「数码世界.app」（比如旧网页应用）时脚本不覆盖，要先备份移走。

## 外壳做了什么

- 本站链接留在窗口内；外链、`target=_blank`、`window.open` 交给默认浏览器。
- alert / confirm / prompt、选文件、下载（存到「下载」，重名加序号，完成后在访达里显示）。
- 离开确认：WKWebView 退出、关窗时不触发 `beforeunload`，重新载入也不替页面弹确认。⌘Q、⌘W、⌘R、回到首页（⇧⌘H）之前，外壳先在页面里派发一次 `beforeunload`，页面拦下来就弹「离开这一页？」。
- 「重新载入」「回到首页」菜单项要指定 `target`：WKWebView 自己也响应 `reload:`，不指定会被它先接走，绕过离开确认。

## 核对

`check-page.html` 是外壳核对页（复制、选文件、下载、离开确认、外链、对话框、手写字体）。用法：

```bash
python3 -m http.server 5199 --bind 127.0.0.1 --directory desktop/app-shell
WORKBENCH_URL=http://127.0.0.1:5199/check-page.html bash desktop/app-shell/build.sh work/app-shell/test
open work/app-shell/test/数码世界试装.app
```

已知差异：从别的应用复制的内容，页面读剪贴板时系统会弹「粘贴」小菜单，要点一下才放行。Safari 也是这样，不是外壳的问题。

## 存储

原生外壳有自己的网页存储，和 Safari 网页应用不通。旧网页应用里的 localStorage / sessionStorage 不会带过来，包括首页、随手记页、Agent 目标页的网页草稿，收藏分组草稿，以及待查询的操作标记。换应用前先在旧应用里确认没有未保存的草稿。
