// 结果小窗：不抢焦点的浮窗，里面加载数码世界自己的网页（#/translate），翻译在原生这边做完再交给网页显示。
// 每次翻译一个请求编号，贯穿翻译、页面消息、复制和替换；关小窗或开始下一次就作废。
// 替换：先核对原进程、原输入框、原选区（位置和文字）都没变，再优先用辅助功能直接写回并在原位置核对；
// 只有明确没写进去、且原选区再核对一遍仍一致，才借剪贴板（只在本机、核对所有权）粘贴，⌘V 只发给原进程，
// 等到输入框有反应才还原剪贴板；结果说不清时不补写。
// 页面加载失败、页面进程被杀、迟迟不就绪都会重载（开机自启时服务可能比外壳晚起来）；每次加载有导航编号，旧的失败和重试不算。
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
    private var watchdog: Timer?
    private var navigation: WKNavigation?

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
        retry?.invalidate(); retry = nil // 主动加载就撤销旧的重试
        let n = loader.startLoad(now: ProcessInfo.processInfo.systemUptime)
        updateNotice()
        var url = URLComponents(url: home, resolvingAgainstBaseURL: false)!
        url.fragment = "/translate"
        navigation = web.load(URLRequest(url: url.url!))
        // 这次加载自己的超时：到点还没就绪就当失败处理
        watchdog?.invalidate()
        watchdog = Timer.scheduledTimer(withTimeInterval: loader.timeout + 0.1, repeats: false) { [weak self] _ in
            guard let self, self.loader.timedOut(navigation: n, now: ProcessInfo.processInfo.systemUptime) else { return }
            self.loadFailed(navigation: n)
        }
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
            retry?.invalidate(); retry = nil
            watchdog?.invalidate(); watchdog = nil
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
            // 只认当前请求的关闭（旧页面的消息不关新窗）
            if book.current == nil || book.isCurrent(id) { hide() }
        default: break
        }
    }

    private func replace(_ target: Snapshot, with result: String, source: String) {
        if let reason = recheck(target) { return fail(source, reason) }
        panel.orderOut(nil)
        guard result != source else { return } // 译文和原文一样：不用写
        switch AXText.writeSelected(target, source: source, result: result) {
        case .written, .changedUnconfirmed:
            return
        case .noVisibleChange:
            // 写入调用报成功但看不到变化：稍等再核对一次，仍看不到就提示，不补写（免得写两遍）
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
                guard AXText.check(target, source: source, result: result, setSucceeded: true) == .noVisibleChange else { return }
                self?.fail(source, "没确认替换结果，没有再补写，请看一下输入框。")
            }
        case .notWritten:
            pasteFallback(target, result: result, source: source)
        }
    }

    /// 替换前核对：前台仍是原应用、焦点仍是原输入框、选区位置和文字都没变、还能写。
    private func recheck(_ target: Snapshot) -> String? {
        let verdict = ReplaceCheck.verify(saved: target, frontmostPid: NSWorkspace.shared.frontmostApplication?.processIdentifier,
                                          now: AXText.snapshot(pid: target.pid), same: AXToken.same)
        if case let .refused(reason) = verdict { return reason }
        return AXText.editable(target.element.element) ? nil : "这个输入框现在不能写，没替换。"
    }

    /// 直接写回明确没写进去：原选区再核对一遍，借剪贴板粘贴，等输入框有反应才还原。
    private func pasteFallback(_ target: Snapshot, result: String, source: String) {
        if let reason = recheck(target) { return fail(source, reason) }
        let ticket: ClipboardBorrow.Ticket
        switch borrow.begin(result) {
        case let .success(t): ticket = t
        case .failure(.busy): return fail(source, "上一次替换还没完成，稍后再试。")
        case .failure(.unreadable): return fail(source, "剪贴板里的内容读不全，为免弄丢它，没替换。")
        case .failure(.writeFailed): return fail(source, "没能把译文放进剪贴板，没替换。")
        }
        KeyPost.paste(to: target.pid)
        watchPaste(target, ticket: ticket, source: source, result: result, started: ProcessInfo.processInfo.systemUptime, warned: false)
    }

    /// 等输入框处理粘贴：选区或文字变了才算处理了，这时才还原剪贴板。5 秒没反应先提示；60 秒仍没反应就不还原（免得它晚些把旧内容粘进去）。
    private func watchPaste(_ target: Snapshot, ticket: ClipboardBorrow.Ticket, source: String, result: String, started: Double, warned: Bool) {
        let outcome = AXText.check(target, source: source, result: result, setSucceeded: true)
        let waited = ProcessInfo.processInfo.systemUptime - started
        if outcome != .noVisibleChange {
            if borrow.end(ticket) == .restoreFailed { fail(source, "已替换，但原来的剪贴板内容没能还原。") }
            return
        }
        if waited >= 60 {
            borrow.abandon(ticket)
            return fail(source, "输入框一直没接收译文，没替换；剪贴板里留着译文，原来的内容没还原。")
        }
        var warnedNow = warned
        if waited >= 5, !warned {
            warnedNow = true
            fail(source, "输入框还没接收译文，正在等它；接收后再还原剪贴板。")
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + (waited < 5 ? 0.1 : 0.5)) { [weak self] in
            self?.watchPaste(target, ticket: ticket, source: source, result: result, started: started, warned: warnedNow)
        }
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

    // 页面加载失败：显示原生提示，5 秒后重试（服务起来前会一直重试，间隔不超过 1 分钟）；只认当前这次导航
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if navigation === self.navigation { loadFailed(navigation: loader.navigation) }
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if navigation === self.navigation { loadFailed(navigation: loader.navigation) }
    }
    // 页面进程被杀：立即重载，当前请求的内容就绪后补发
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        loader.terminated()
        load()
    }

    private var backoff: TimeInterval = 5
    private func loadFailed(navigation n: Int) {
        guard loader.failed(navigation: n) else { return }
        watchdog?.invalidate(); watchdog = nil
        updateNotice()
        retry?.invalidate()
        let wait = backoff
        backoff = min(backoff * 2, 60)
        retry = Timer.scheduledTimer(withTimeInterval: wait, repeats: false) { [weak self] _ in
            guard let self, self.loader.shouldRetry(navigation: n) else { return }
            self.load()
        }
    }
}
