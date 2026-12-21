// 剪贴板小窗（#195）：菜单栏单独一个剪贴板图标，左键点一下直接出小窗，右键出菜单。不设快捷键（常浩 12-21）。
// 浮窗能接键盘但不激活数码世界（写法移植自 Maccy FloatingPanel，MIT，见 THIRD_PARTY_NOTICES.md），原应用一直在前台，所以能贴回去。
// 里面是本站网页 #/clipboard，启动时就加载好，点开不用等。
import AppKit
import ApplicationServices
import DigitalWorldCore
import WebKit

private final class KeyPanel: NSPanel {
    override var canBecomeKey: Bool { true }
}

final class ClipboardPanel: NSObject, WKNavigationDelegate, NSWindowDelegate, NSMenuDelegate {
    private unowned let history: ClipboardHistoryController
    private let home: URL
    private let openPage: () -> Void
    private let window: NSPanel
    private let web: WKWebView
    private let notice = NSTextField(labelWithString: "正在打开…")
    private let loader = PanelLoader(now: ProcessInfo.processInfo.systemUptime)
    private var status: NSStatusItem?
    private var timer: Timer?
    private var target: Int32?
    private var closedAt = 0.0
    private var backoff = 5.0

    init(home: URL, history: ClipboardHistoryController, openPage: @escaping () -> Void) {
        self.home = home
        self.history = history
        self.openPage = openPage
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.userContentController.addScriptMessageHandler(history, contentWorld: .page, name: "dwClipboard")
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: 420, height: 520), configuration: config)
        window = KeyPanel(contentRect: web.frame, styleMask: [.nonactivatingPanel, .titled, .fullSizeContentView], backing: .buffered, defer: true)
        super.init()
        web.navigationDelegate = self
        window.delegate = self
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        for button in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] { window.standardWindowButton(button)?.isHidden = true }
        window.isFloatingPanel = true
        window.level = .statusBar
        window.hidesOnDeactivate = false
        window.isReleasedWhenClosed = false
        window.animationBehavior = .none
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        let container = NSView(frame: web.frame)
        web.autoresizingMask = [.width, .height]
        container.addSubview(web)
        notice.frame = NSRect(x: 16, y: 240, width: 388, height: 40)
        notice.alignment = .center
        container.addSubview(notice)
        window.contentView = container
    }

    func install() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.autosaveName = "DigitalWorldClipboard"
        item.button?.target = self
        item.button?.action = #selector(clicked)
        item.button?.sendAction(on: [.leftMouseUp, .rightMouseUp])
        status = item
        updateIcon()
        load()
    }

    func updateIcon() {
        let paused = history.paused
        status?.button?.image = NSImage(systemSymbolName: "doc.on.clipboard", accessibilityDescription: "剪贴板历史")
        status?.button?.appearsDisabled = paused
        status?.button?.toolTip = paused ? "剪贴板历史（已暂停记录）" : "剪贴板历史"
    }

    // MARK: 打开和收起

    @objc private func clicked() {
        if NSApp.currentEvent?.type == .rightMouseUp { return showMenu() }
        if window.isVisible { return close() }
        // 点图标时小窗先因失焦收起，紧接着这次点击才到：别又打开
        guard ProcessInfo.processInfo.systemUptime - closedAt > 0.3 else { return }
        open()
    }

    func open() {
        target = NSWorkspace.shared.frontmostApplication?.processIdentifier
        if loader.needsReload(now: ProcessInfo.processInfo.systemUptime) { load() }
        place()
        window.orderFrontRegardless()
        window.makeKey()
        window.makeFirstResponder(web)
        status?.button?.highlight(true)
        tell("open")
    }

    func close() {
        guard window.isVisible else { return }
        closedAt = ProcessInfo.processInfo.systemUptime
        window.orderOut(nil)
        status?.button?.highlight(false)
    }
    func windowDidResignKey(_ notification: Notification) { close() }

    private func place() {
        let anchor = status?.button?.window?.frame
        let screen = anchor.flatMap { a in NSScreen.screens.first { $0.frame.intersects(a) } } ?? NSScreen.main ?? NSScreen.screens[0]
        let area = screen.visibleFrame, size = window.frame.size
        let x = (anchor?.midX ?? area.maxX) - size.width / 2
        window.setFrameOrigin(NSPoint(x: min(max(x, area.minX + 8), area.maxX - size.width - 8), y: area.maxY - size.height - 4))
    }

    /// 贴回原应用：放进剪贴板 → 收起小窗 → 核对原应用仍在前台 → 发 ⌘V。没有辅助功能权限就只复制，小窗留着给提示。
    func paste(id: Int64) -> Bool {
        guard history.putBack(id: id) else { return false }
        guard AXIsProcessTrusted() else { return true }
        let pid = target
        close()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) {
            guard let pid, NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else { return }
            KeyPost.pasteToFrontmost()
        }
        return true
    }

    /// 历史变了：小窗开着就让页面重读。
    func changed() { if window.isVisible { tell("changed") } }
    private func tell(_ what: String) {
        guard loader.state == .ready else { return }
        web.evaluateJavaScript("window.dispatchEvent(new CustomEvent('dw-clipboard',{detail:'\(what)'}))")
    }

    // MARK: 右键菜单

    private func showMenu() {
        let menu = NSMenu()
        func add(_ title: String, _ action: Selector) {
            let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
            item.target = self
            menu.addItem(item)
        }
        add("打开超级剪贴板页", #selector(page))
        add(history.paused ? "继续记录" : "暂停记录", #selector(togglePause))
        menu.delegate = self
        status?.menu = menu
        status?.button?.performClick(nil)
    }
    // 菜单收起后摘掉，左键才照旧直接出小窗
    func menuDidClose(_ menu: NSMenu) { DispatchQueue.main.async { self.status?.menu = nil } }
    @objc private func page() { openPage() }
    @objc private func togglePause() { history.paused.toggle() }

    // MARK: 页面加载（服务可能比外壳晚起来：失败、超时、页面进程被杀都重载；只认当前这次加载）

    private func load() {
        timer?.invalidate()
        let n = loader.startLoad(now: ProcessInfo.processInfo.systemUptime)
        notice.stringValue = "正在打开…"
        notice.isHidden = false
        var url = URLComponents(url: home, resolvingAgainstBaseURL: false)!
        url.queryItems = [URLQueryItem(name: "nav", value: String(n))]
        url.fragment = "/clipboard"
        web.load(URLRequest(url: url.url!))
        timer = Timer.scheduledTimer(withTimeInterval: loader.timeout + 0.1, repeats: false) { [weak self] _ in
            guard let self, self.loader.timedOut(navigation: n, now: ProcessInfo.processInfo.systemUptime) else { return }
            self.failed()
        }
    }
    func pageReady(navigation n: Int?) {
        guard let n, loader.ready(navigation: n, currentId: nil).accepted else { return }
        timer?.invalidate()
        backoff = 5
        notice.isHidden = true
        if window.isVisible { tell("open") }
    }
    private func failed() {
        let n = loader.navigation
        guard loader.failed(navigation: n) else { return }
        notice.stringValue = "数码世界服务还没就绪，正在重连…"
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: backoff, repeats: false) { [weak self] _ in
            guard let self, self.loader.shouldRetry(navigation: n) else { return }
            self.load()
        }
        backoff = min(backoff * 2, 60)
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { failed() } // 被新的加载顶掉的不算失败
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { loader.terminated(); load() }

    // 小窗只留本站：点到外部链接交给默认浏览器
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, url.scheme != "about" else { return decisionHandler(.allow) }
        guard url.host == home.host, url.port == home.port else {
            if ["http", "https"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }
}
