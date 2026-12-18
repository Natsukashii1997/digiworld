# 数码世界桌面应用（原生外壳）

`数码世界.app` 是一个 Swift + WKWebView 窗口壳（SwiftPM 构建），只加载常驻服务 `cn.personal-ai-workbench.server` 提供的 http://127.0.0.1:5178/，不自己拉起服务。写法照牛马之家（work-desk `desktop/macos/NiumaHome.swift`）。bundle id `cn.personal-ai-workbench.app`。

替代原来的 Safari「添加到程序坞」网页应用：网页应用打开会用磁盘里的旧首页，发布后黑屏（全局 G-16）；包内文件不能改（G-15）；Safari 不给网页用按需下载的系统字体。

## 划词翻译（#190）

- 常驻：关掉窗口不退出，菜单栏留图标（打开数码世界、划词翻译开关、授权辅助功能、开机自动打开、退出）。装在「应用程序」或「个人应用程序」里的正式版第一次启动登记开机自启、弹辅助功能授权；`work/app-shell` 里的试装副本不碰这两项。
- 划词：别的应用里拖选或双击选中后，鼠标旁浮出小图标，点了才翻译（`Selection.swift`）。取字先用辅助功能读选中文字，不经剪贴板（`AXText.swift`）；Chrome 这类 Chromium 应用第一次读不到时先打开它的辅助功能树再读一次。辅助功能说不清的应用（微信、飞书，#193）：拖的不是窗口、不是滚动条之类的控件就照样浮出图标，点了图标才给原应用发一次 ⌘C，最多等 0.8 秒认领这次拷贝、读出文字，再按所有权还原剪贴板（`ClipboardBorrow.beginCopy` / `claimCopy`）；这类应用只给复制、不给替换。辅助功能只当加分项、不当门槛：它说没选中但按下时鼠标是文字光标（I 形），也照样浮出图标走拷贝；原应用按鼠标所在的窗口认（`AXText.pidUnderPointer`，跳过程序坞铺满全屏的透明窗口），点在后台窗口上直接拖选也算；按住 Shift 点击扩展选区也算。拷贝的 ⌘C 在核对原应用仍在前台后走系统键盘通道（`.cghidEventTap`）。
- 替换（`ResultPanel.swift`）：先核对原进程、原输入框、原选区（位置和文字，位置读不到就不给替换）都没变；优先经辅助功能直接写回，并只读原位置那一小段核对结果；只有明确没写进去、原选区再核对一遍仍一致，才借剪贴板（只在本机），⌘V 只发给原进程，等输入框有反应、剪贴板没被别人改过才还原，原本为空就清空；结果说不清时不补写。
- 判定逻辑（翻译方向、取字顺序与批次、辅助功能树、请求编号、替换核对、写回结果、粘贴确认、替换提示、剪贴板借用、小窗重载）在 `Sources/DigitalWorldCore`，`xcrun swift test --package-path desktop/app-shell --scratch-path work/app-shell/spm-test`（手动构建、测试都带 `--scratch-path work/app-shell/…`，和 `npm test`、`build.sh` 共用 `work/`，不在包目录里生成 `.build`） 跑单测（本机 Command Line Tools 只带 swift-testing）；`tests/app-shell-core.test.mjs` 在 macOS 上顺带跑它。
- 翻译：只用 Apple 翻译（`Translator.swift`，macOS 26+，本机完成，要先在系统设置下载中文、英文语言包）。中文译成英文，其他语言译成中文。
- 结果小窗：不抢焦点的浮窗加载本站 `#/translate`（`src/TranslatePopup.jsx`），按钮经 `dwTranslate` 消息交回外壳；只在选中时光标在输入框里才给「替换」。
- `#selection` 页经 `dwNative` 消息读状态（权限、语言包、开机自启）。
- 核对：`open work/app-shell/test/数码世界.app --args --try-translate "文字"` 不经划词直接弹结果小窗。
- 外壳是临时签名：重新打包外壳后，系统会把它当新应用，辅助功能要重新勾一次。

## 构建

```bash
bash desktop/app-shell/build.sh                  # 试装到 work/app-shell/
bash desktop/app-shell/build.sh ~/Applications   # 装成正式应用
```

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
open work/app-shell/test/数码世界.app
```

已知差异：从别的应用复制的内容，页面读剪贴板时系统会弹「粘贴」小菜单，要点一下才放行。Safari 也是这样，不是外壳的问题。

## 存储

原生外壳有自己的网页存储，和 Safari 网页应用不通。旧网页应用里的 localStorage / sessionStorage 不会带过来，包括首页、随手记页、Agent 目标页的网页草稿，收藏分组草稿，以及待查询的操作标记。换应用前先在旧应用里确认没有未保存的草稿。
