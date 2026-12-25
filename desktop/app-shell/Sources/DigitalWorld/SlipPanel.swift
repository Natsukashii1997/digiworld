// 便签条（#240）：工具轮盘里点「便签条」弹出的单独一张。内容和样子都是本站便签页（/?noteId=new#/float）里的同一张卡片，这里只管一块透明的小浮窗。
// 浮窗能接键盘但不激活数码世界（同剪贴板小窗），写的时候原应用一直在前台。第一次用到才加载网页；收起后页面留着，下次马上出来。
// 没存上的草稿由网页留在本机，下次打开接着写；同时只有一张，再点一次由网页决定换新的还是接着写。
import AppKit
import DigitalWorldCore
import WebKit

private final class SlipWindow: NSPanel {
    var closing: () -> Void = {}
    override var canBecomeKey: Bool { true }
    // 键盘在便签条手里：⌘W 收起它；⌘Q、⌘R 这些多半是按给原应用的，别拿去退出或刷新数码世界。编辑用的照常
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        guard event.modifierFlags.contains(.command) else { return super.performKeyEquivalent(with: event) }
        switch event.charactersIgnoringModifiers?.lowercased() ?? "" {
        case "w": closing(); return true
        case "q", "r", "h", "m", ",": return true
        default: return super.performKeyEquivalent(with: event)
        }
    }
}
private final class SlipWebView: WKWebView {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}
/// 卡片顶上那一条（回形针到日期）：按住能拖动。右边的按钮不盖住。
private final class Grip: NSView {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) { window?.performDrag(with: event) }
    override func resetCursorRects() { addCursorRect(bounds, cursor: .openHand) }
}

final class SlipPanel: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    private static let width: CGFloat = 368, gripHeight: CGFloat = 84, buttons: CGFloat = 148
    private let home: URL
    private let trusted: (WKScriptMessage) -> Bool
    private let window: SlipWindow
    private let web: WKWebView
    private let grip = Grip()
    private let notice = NSTextField(labelWithString: "正在打开便签…")
    private let loader = PanelLoader(now: ProcessInfo.processInfo.systemUptime)
    private var timer: Timer?
    private var backoff = 5.0
    private var loaded = false

    init(home: URL, trusted: @escaping (WKScriptMessage) -> Bool) {
        self.home = home
        self.trusted = trusted
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        web = SlipWebView(frame: NSRect(x: 0, y: 0, width: Self.width, height: 240), configuration: config)
        web.setValue(false, forKey: "drawsBackground")
        window = SlipWindow(contentRect: web.frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
        super.init()
        config.userContentController.add(self, name: "dwSlip")
        web.navigationDelegate = self
        web.uiDelegate = self
        window.closing = { [weak self] in self?.askToClose() }
        window.isOpaque = false
        window.backgroundColor = .clear
        window.hasShadow = false // 投影由卡片自己画，系统的会照着透明边缘描
        window.isFloatingPanel = true
        window.level = .floating
        window.hidesOnDeactivate = false
        window.isReleasedWhenClosed = false
        window.animationBehavior = .none
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        let container = NSView(frame: web.frame)
        web.autoresizingMask = [.width, .height]
        container.addSubview(web)
        grip.frame = NSRect(x: 0, y: container.bounds.height - Self.gripHeight, width: Self.width - Self.buttons, height: Self.gripHeight)
        grip.autoresizingMask = [.minYMargin]
        container.addSubview(grip)
        notice.frame = NSRect(x: 24, y: container.bounds.height - 96, width: Self.width - 48, height: 32)
        notice.autoresizingMask = [.minYMargin]
        notice.alignment = .center
        notice.drawsBackground = true
        notice.backgroundColor = .windowBackgroundColor
        container.addSubview(notice)
        window.contentView = container
    }

    /// 没开着就开在鼠标旁边；开着就留在原处，只把键盘交过去。
    func open(near mouse: NSPoint) {
        if !loaded || loader.needsReload(now: ProcessInfo.processInfo.systemUptime) { load() }
        if !window.isVisible { place(near: mouse) }
        window.orderFrontRegardless()
        window.makeKey()
        window.makeFirstResponder(web)
        tell("open")
    }
    private func place(near mouse: NSPoint) {
        let screen = NSScreen.screens.first { NSMouseInRect(mouse, $0.frame, false) } ?? NSScreen.main ?? NSScreen.screens[0]
        let top = NSPoint(x: mouse.x + 12, y: mouse.y + 24)
        window.setFrame(WheelRules.slip(top: top, size: window.frame.size, area: screen.visibleFrame), display: false)
    }
    private func resize(to height: CGFloat) {
        guard height.isFinite, height > 0 else { return }
        let area = (window.screen ?? NSScreen.main ?? NSScreen.screens[0]).visibleFrame
        let size = NSSize(width: Self.width, height: min(max(height, 120), area.height * 0.7))
        window.setFrame(WheelRules.slip(top: NSPoint(x: window.frame.minX, y: window.frame.maxY), size: size, area: area), display: true)
    }
    /// 先让网页把没存的存好，它收好了会回 close；网页没就绪就直接收，草稿已经在本机。
    private func askToClose() {
        guard loader.state == .ready else { return window.orderOut(nil) }
        tell("close")
    }
    private func tell(_ what: String) {
        guard loader.state == .ready else { return }
        web.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('dw-slip',{detail}))", arguments: ["detail": what], in: nil, in: .page) { _ in }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard trusted(message), let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
        switch action {
        case "ready":
            guard let n = body["value"] as? Int, loader.ready(navigation: n, currentId: nil).accepted else { return }
            timer?.invalidate()
            backoff = 5
            notice.isHidden = true
            window.makeFirstResponder(web)
        case "size": if let height = body["value"] as? Double { resize(to: height) }
        case "close": window.orderOut(nil)
        default: break
        }
    }

    // MARK: 页面加载（写法同剪贴板小窗：失败、超时、页面进程被杀都重载；只认当前这次加载）

    private func load() {
        loaded = true
        timer?.invalidate()
        let n = loader.startLoad(now: ProcessInfo.processInfo.systemUptime)
        notice.stringValue = "正在打开便签…"
        notice.isHidden = false
        var url = URLComponents(url: home, resolvingAgainstBaseURL: false)!
        url.queryItems = [URLQueryItem(name: "noteId", value: "new"), URLQueryItem(name: "nav", value: String(n))]
        url.fragment = "/float"
        web.load(URLRequest(url: url.url!))
        timer = Timer.scheduledTimer(withTimeInterval: loader.timeout + 0.1, repeats: false) { [weak self] _ in
            guard let self, self.loader.timedOut(navigation: n, now: ProcessInfo.processInfo.systemUptime) else { return }
            self.failed()
        }
    }
    private func failed() {
        let n = loader.navigation
        guard loader.failed(navigation: n) else { return }
        notice.stringValue = "数码世界服务还没就绪，正在重连…"
        notice.isHidden = false
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: backoff, repeats: false) { [weak self] _ in
            guard let self, self.loader.shouldRetry(navigation: n) else { return }
            self.load()
        }
        backoff = min(backoff * 2, 60)
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { failed() }
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { loader.terminated(); load() }

    // 只留本站：便签里的链接交给默认浏览器
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, url.scheme != "about" else { return decisionHandler(.allow) }
        guard url.host == home.host, url.port == home.port else {
            if ["http", "https"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }
    func webView(_ webView: WKWebView, createWebViewWith config: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, ["http", "https"].contains(url.scheme ?? ""), url.host != home.host || url.port != home.port { NSWorkspace.shared.open(url) }
        return nil
    }
}
