// 结果小窗：不抢焦点的浮窗，里面加载数码世界自己的网页（#/translate），翻译在原生这边做完再交给网页显示。
// 每次翻译一个请求编号，贯穿翻译、页面消息、复制和替换；关小窗或开始下一次就作废。
// 替换：先核对原进程、原输入框、原选区都没变，再优先用辅助功能直接写回；写不了才借剪贴板（只在本机、核对所有权后还原），⌘V 只发给原进程。
// 页面加载失败、页面进程被杀、迟迟不就绪都会重载（开机自启时服务可能比外壳晚起来）。
import AppKit
import DigitalWorldCore
import WebKit

final class ResultPanel: NSObject, WKScriptMessageHandler, WKNavigationDelegate, NSWindowDelegate {
    private let panel: NSPanel
    private let web: WKWebView
    private let notice = NSTextField(labelWithString: "数码世界服务还没就绪，正在重连…")
    private let home: URL
    private let book = RequestBook<Snapshot>()
    private let loader: PanelLoader
    private let borrow = ClipboardBorrow(board: SystemClipboard())
    private var retry: Timer?

    init(home: URL) {
        self.home = home
        loader = PanelLoader(now: ProcessInfo.processInfo.systemUptime)
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        let controller = WKUserContentController()
        config.userContentController = controller
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: 380, height: 200), configuration: config)
        panel = NSPanel(contentRect: web.frame, styleMask: [.titled, .closable, .fullSizeContentView, .nonactivatingPanel, .utilityWindow],
                        backing: .buffered, defer: true)
        super.init()
        controller.add(self, name: "dwTranslate")
        web.navigationDelegate = self
        panel.delegate = self
        panel.titleVisibility = .hidden
        panel.titlebarAppearsTransparent = true
        panel.isFloatingPanel = true
        panel.level = .floating
        panel.hidesOnDeactivate = false
        panel.isReleasedWhenClosed = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        let container = NSView(frame: web.frame)
        web.autoresizingMask = [.width, .height]
        container.addSubview(web)
        notice.frame = NSRect(x: 16, y: 80, width: 348, height: 40)
        notice.autoresizingMask = [.width, .minYMargin]
        notice.alignment = .center
        container.addSubview(notice)
        panel.contentView = container
        load()
    }

    var isVisible: Bool { panel.isVisible }
    var frame: NSRect { panel.frame }

    func hide() {
        panel.orderOut(nil)
        book.close()
        loader.forget()
    }

    /// 页面没就绪时盖一行原生提示，免得小窗一片空白。
    private func updateNotice() {
        switch loader.state {
        case .ready: notice.isHidden = true
        case .failed: notice.stringValue = "数码世界服务还没就绪，正在重连…"; notice.isHidden = false
        case .loading: notice.stringValue = "正在打开…"; notice.isHidden = false
        }
    }

    // 标题栏关闭按钮：同样作废当前请求
    func windowWillClose(_ notification: Notification) {
        book.close()
        loader.forget()
    }

    private func load() {
        loader.startLoad(now: ProcessInfo.processInfo.systemUptime)
        updateNotice()
        var url = URLComponents(url: home, resolvingAgainstBaseURL: false)!
        url.fragment = "/translate"
        web.load(URLRequest(url: url.url!))
    }

    /// replaceTarget 为 nil（网页正文、只读框、核对用的 --try-translate）就不给「替换」。
    func show(text: String, replaceTarget: Snapshot?, near point: NSPoint) {
        let source = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let request = book.begin(source: source, canReplace: replaceTarget != nil, context: replaceTarget)
        if loader.needsReload(now: ProcessInfo.processInfo.systemUptime) { load() }
        updateNotice()
        send(request.id, ["state": "loading", "source": source, "canReplace": request.canReplace])
        place(near: point)
        panel.orderFrontRegardless()
        let id = request.id
        Task { @MainActor in
            let outcome = await Translator.translate(source)
            switch outcome {
            case let .done(result, from, to):
                guard let done = self.book.finish(id: id, result: result) else { return }
                self.send(id, ["state": "done", "source": source, "result": result, "from": from, "to": to, "canReplace": done.canReplace])
            case let .failed(message):
                guard self.book.isCurrent(id) else { return }
                self.send(id, ["state": "error", "source": source, "message": message, "canReplace": false])
            }
        }
    }

    private func place(near point: NSPoint) {
        let screen = NSScreen.screens.first { $0.frame.contains(point) }?.visibleFrame ?? NSScreen.main!.visibleFrame
        var origin = NSPoint(x: point.x, y: point.y - panel.frame.height + 30)
        origin.x = min(max(origin.x, screen.minX + 8), screen.maxX - panel.frame.width - 8)
        origin.y = min(max(origin.y, screen.minY + 8), screen.maxY - panel.frame.height - 8)
        panel.setFrameOrigin(origin)
    }

    private func send(_ id: Int, _ payload: [String: Any]) {
        var body = payload
        body["id"] = id
        guard let data = try? JSONSerialization.data(withJSONObject: body), let json = String(data: data, encoding: .utf8) else { return }
        let script = "window.dispatchEvent(new CustomEvent('dw-translate',{detail:\(json)}))"
        if loader.deliver(id: id, payload: script) { web.evaluateJavaScript(script) }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
        let id = body["id"] as? Int ?? -1
        switch action {
        case "ready":
            backoff = 5
            if let script = loader.ready(currentId: book.current?.id) { web.evaluateJavaScript(script) }
            updateNotice()
        case "height":
            if let h = body["value"] as? Double { resize(to: CGFloat(h)) }
        case "copy":
            if let result = book.copyable(id: id) {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(result, forType: .string)
            }
        case "replace":
            guard let request = book.takeReplaceable(id: id), let target = request.context, let result = request.result else { return }
            replace(target, with: result, source: request.source)
        case "close":
            hide()
        default: break
        }
    }

    private func replace(_ target: Snapshot, with result: String, source: String) {
        let verdict = ReplaceCheck.verify(saved: target, frontmostPid: NSWorkspace.shared.frontmostApplication?.processIdentifier,
                                          now: AXText.snapshot(pid: target.pid), same: AXToken.same)
        if case let .refused(reason) = verdict { return fail(source, reason) }
        panel.orderOut(nil)
        if AXText.writeSelected(target.element.element, result) { return }
        guard let ticket = borrow.begin(result) else { return fail(source, "上一次替换还没完成，稍后再试。") }
        KeyPost.paste(to: target.pid)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in self?.borrow.end(ticket) }
    }

    private func fail(_ source: String, _ message: String) {
        let request = book.begin(source: source, canReplace: false, context: nil)
        send(request.id, ["state": "error", "source": source, "message": message, "canReplace": false])
        panel.orderFrontRegardless()
    }

    private func resize(to height: CGFloat) {
        let h = min(max(height, 96), 520)
        var frame = panel.frame
        frame.origin.y += frame.height - h
        frame.size.height = h
        if let screen = (panel.screen ?? NSScreen.main)?.visibleFrame {
            frame.origin.y = min(max(frame.origin.y, screen.minY + 8), screen.maxY - h - 8)
        }
        panel.setFrame(frame, display: true)
    }

    // 页面加载失败：显示原生提示，5 秒后重试（服务起来前会一直重试，间隔不超过 1 分钟）
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { loadFailed() }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { loadFailed() }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { loadFailed(after: 0) }

    private var backoff: TimeInterval = 5
    private func loadFailed(after delay: TimeInterval? = nil) {
        loader.failed()
        updateNotice()
        retry?.invalidate()
        let wait = delay ?? backoff
        backoff = min(backoff * 2, 60)
        retry = Timer.scheduledTimer(withTimeInterval: wait, repeats: false) { [weak self] _ in self?.load() }
    }
}
