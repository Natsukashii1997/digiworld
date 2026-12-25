// 结果小窗：不抢焦点的浮窗，里面加载数码世界自己的网页（#/translate），翻译在原生这边做完再交给网页显示。
// 每次翻译一个请求编号，贯穿翻译、页面消息、复制和替换；关小窗或开始下一次就作废。
// 替换：先核对原进程、原输入框、原选区（位置和文字）都没变，再优先用辅助功能直接写回并在原位置核对；
// 只有明确没写进去、输入框能读回原位置、原选区再核对一遍仍一致，才借剪贴板（只在本机、核对所有权）粘贴；
// 借好后、发 ⌘V 前再核对一次，⌘V 只发给原进程；输入框确认收下后才还原剪贴板，没确认就一直留着备份，
// 用户自己复制了新内容就放手；原输入框不在了就交给用户选（菜单栏「还原替换前的剪贴板 / 保留译文」，退出前也会问）。
// 结果说不清时不补写。替换的提示保留译文和「复制」；异步提示只在小窗没换内容、没被关掉时才出现。
// 页面加载失败、页面进程被杀、迟迟不就绪都会重载（开机自启时服务可能比外壳晚起来）；
// 每次加载有导航编号（地址里的 ?nav=，页面就绪时带回），旧的失败、重试、超时和就绪都不算。
import AppKit
import DigitalWorldCore
import WebKit

/// 无边框窗口默认收不到键盘：点过小窗后 Esc 要能关。只在被点时才拿键盘，弹出时不抢原应用的焦点。
private final class ResultWindow: NSPanel {
    override var canBecomeKey: Bool { true }
}
/// 小窗不抢前台应用的焦点，所以点它时窗口还不是键盘窗口：第一下点击就要按到按钮，不能只用来激活窗口（#214）。
private final class ResultWebView: WKWebView {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

final class ResultPanel: NSObject, WKScriptMessageHandler, WKNavigationDelegate, NSWindowDelegate {
    private let panel: NSPanel
    private let web: WKWebView
    private let notice = NSTextField(labelWithString: "数码世界服务还没就绪，正在重连…")
    private let home: URL
    private let book = RequestBook<Snapshot>()
    private let loader: PanelLoader
    let borrow = ClipboardBorrow(board: SystemClipboard())
    /// 借剪贴板之前先让剪贴板历史记下用户刚复制的内容（#195）：借用一开始计数就变了，晚了会漏记。
    var beforeBorrow: () -> Void = {}
    private lazy var held = PendingClipboard(borrow: borrow)
    private var retry: Timer?
    private var watchdog: Timer?
    private var navigation: WKNavigation?
    /// 借出去还没了结的剪贴板（等输入框确认，或等用户选）。
    var hasPendingClipboard: Bool { held.isPending }
    var pendingRestoreFailed: Bool { held.restoreFailed }

    init(home: URL) {
        self.home = home
        loader = PanelLoader(now: ProcessInfo.processInfo.systemUptime)
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        let controller = WKUserContentController()
        config.userContentController = controller
        web = ResultWebView(frame: NSRect(x: 0, y: 0, width: 356, height: 132), configuration: config)
        web.setValue(false, forKey: "drawsBackground")
        panel = ResultWindow(contentRect: web.frame, styleMask: [.borderless, .nonactivatingPanel],
                        backing: .buffered, defer: true)
        super.init()
        controller.add(self, name: "dwTranslate")
        web.navigationDelegate = self
        panel.delegate = self
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.isFloatingPanel = true
        panel.level = .floating
        panel.hidesOnDeactivate = false
        panel.isReleasedWhenClosed = false
        panel.isMovableByWindowBackground = true
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        let container = NSView(frame: web.frame)
        container.wantsLayer = true
        container.layer?.cornerRadius = 14
        container.layer?.masksToBounds = true
        container.layer?.backgroundColor = NSColor.clear.cgColor
        web.autoresizingMask = [.width, .height]
        container.addSubview(web)
        notice.frame = NSRect(x: 0, y: 0, width: 356, height: 132)
        notice.autoresizingMask = [.width, .height]
        notice.alignment = .center
        notice.drawsBackground = true
        notice.backgroundColor = .white
        notice.textColor = NSColor(srgbRed: 0.263, green: 0.314, blue: 0.420, alpha: 1)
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
        url.queryItems = [URLQueryItem(name: "nav", value: String(n))]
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
    /// replaceWhenDone：译完直接换上去，和用户点「替换」走同一条路、同样核对。
    func show(text: String, replaceTarget: Snapshot?, near point: NSPoint, notice: String? = nil, replaceWhenDone: Bool = false) {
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
                var payload: [String: Any] = ["state": "done", "source": source, "result": result, "from": from, "to": to, "canReplace": done.canReplace]
                if let notice { payload["notice"] = notice }
                self.send(id, payload)
                if replaceWhenDone { self.replaceNow(id) }
            case let .failed(message):
                guard self.book.isCurrent(id) else { return }
                self.send(id, ["state": "error", "source": source, "message": message, "canReplace": false])
            }
        }
    }

    private func replaceNow(_ id: Int) {
        guard let request = book.takeReplaceable(id: id), let target = request.context, let result = request.result else { return }
        replace(target, with: result)
    }

    /// 正在等原应用拷贝的那一次：这时退出也要把剪贴板放回去。
    private var copying: ClipboardBorrow.Ticket?

    /// 拷贝取字再翻译（#193）。这类应用不给「替换」（没法核对原输入框）。
    func translateByCopy(pid: Int32, near point: NSPoint) {
        copySelection(pid: pid) { [weak self] text, notice in
            guard let self else { return }
            guard let text else { return self.showMessage(notice ?? "没取到选中的文字。", near: point) }
            guard text.count <= 5000 else { return self.showMessage("选中的文字太长（超过 5000 字），没翻译。", near: point) }
            self.show(text: text, replaceTarget: nil, near: point, notice: notice)
        }
    }

    /// 拷贝取字：备份剪贴板 → 给原应用发 ⌘C → 等剪贴板变了认领这次拷贝、读出文字 → 按所有权还原。
    /// 最多等 0.8 秒；没等到就说明没取到，剪贴板一点没动。没取到时 text 为空，notice 是原因；取到了 notice 是要一起说的提醒。
    func copySelection(pid: Int32, done: @escaping (_ text: String?, _ notice: String?) -> Void) {
        guard !held.isPending else { return done(nil, "上一次替换还在等输入框接收，稍后再试。") }
        beforeBorrow()
        let ticket: ClipboardBorrow.Ticket
        switch borrow.beginCopy() {
        case let .success(t): ticket = t
        case .failure(.busy): return done(nil, "上一次替换还在等输入框接收，稍后再试。")
        case .failure(.unreadable): return done(nil, "剪贴板里的内容读不全，为免弄丢它，没取字。")
        case .failure(.changedDuringBackup): return done(nil, "剪贴板刚好有新内容，请再点一次。")
        case .failure: return done(nil, "没取到选中的文字。")
        }
        // 发 ⌘C 前最后核对一次原应用还在前台：这一路送到前台应用
        guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else { borrow.cancelCopy(ticket); return done(nil, "原来的应用不在前面了，没取到字，请再试一次。") }
        KeyPost.copyToFrontmost()
        copying = ticket
        waitCopy(ticket, done: done, deadline: ProcessInfo.processInfo.systemUptime + 0.8)
    }

    private func waitCopy(_ ticket: ClipboardBorrow.Ticket, done: @escaping (_ text: String?, _ notice: String?) -> Void, deadline: Double) {
        let expired = ProcessInfo.processInfo.systemUptime >= deadline
        let types = expired ? (NSPasteboard.general.types ?? []).map(\.rawValue) : []
        switch borrow.claimCopy(ticket, giveUp: expired) {
        case .notActive: return
        case .waiting:
            guard !expired else {
                borrow.cancelCopy(ticket)
                copying = nil
                return done(nil, "没取到选中的文字：这个应用没响应「拷贝」，或者其实没选中文字。")
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.04) { [weak self] in self?.waitCopy(ticket, done: done, deadline: deadline) }
        case .userCopied:
            copying = nil
            borrow.end(ticket)
            done(nil, "没取到选中的文字：等待时剪贴板有了新内容。请再选一次。")
        case let .copied(text):
            var notice: String?
            copying = nil
            if borrow.end(ticket) == .restoreFailed {
                held.hold(ticket, restoreFailed: true)
                notice = "取字时借用的剪贴板没能还原；原内容还暂存在数码世界里，可以在菜单栏数码世界图标里重试还原。"
            }
            guard let text, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                NSLog("数码世界划词：拷贝后没有文字，剪贴板类型 %@", types.joined(separator: " ")) // 只记类型，不记内容
                return done(nil, notice ?? "拷贝到的不是文字。")
            }
            done(text, notice)
        }
    }

    /// 只显示一句说明（没取到字等），没有译文。
    func showMessage(_ message: String, near point: NSPoint) {
        let request = book.begin(source: "", canReplace: false, context: nil)
        if loader.needsReload(now: ProcessInfo.processInfo.systemUptime) { load() }
        send(request.id, ["state": "error", "source": "", "message": message, "canReplace": false])
        place(near: point)
        panel.orderFrontRegardless()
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
            // 只认当前这次加载的就绪：旧页面晚到的就绪不撤销新加载的超时
            guard let nav = body["nav"] as? Int else { return }
            let ready = loader.ready(navigation: nav, currentId: book.current?.id)
            guard ready.accepted else { return }
            backoff = 5
            retry?.invalidate(); retry = nil
            watchdog?.invalidate(); watchdog = nil
            if let script = ready.replay { web.evaluateJavaScript(script) }
            updateNotice()
        case "height":
            if let h = body["value"] as? Double { resize(to: CGFloat(h)) }
        case "copy":
            if let result = book.copyable(id: id) {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(result, forType: .string)
            }
        case "replace":
            replaceNow(id)
        case "close":
            // 只认当前请求的关闭（旧页面的消息不关新窗）
            if book.current == nil || book.isCurrent(id) { hide() }
        default: break
        }
    }

    private func replace(_ target: Snapshot, with translated: String) {
        let result = ReplaceText.keepingEdges(of: target.text, translated) // 原选区首尾的空白照留
        // 先收小窗再核对：点按钮时小窗拿着键盘，Claude 这类应用这时报不出焦点，会被当成找不到原来的输入框（#214 实测）
        panel.orderOut(nil)
        let tx = ReplaceTransaction(epoch: book.epoch)
        guard result != target.text else { return } // 译文和原文一样：不用写
        writeWhenBack(target, result: result, tx: tx, tries: 10)
    }

    /// 小窗收起后每 0.1 秒核对一次，键盘回到原输入框、选中的文字也没变才写；最多 10 次，还不行就说明原因。
    private func writeWhenBack(_ target: Snapshot, result: String, tx: ReplaceTransaction, tries: Int) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
            guard let self else { return }
            guard let reason = self.recheck(target) ?? self.keyboardReason(target.pid) else { return self.write(target, result: result, tx: tx) }
            if tries > 1 { return self.writeWhenBack(target, result: result, tx: tx, tries: tries - 1) }
            var tx = tx
            self.notify(&tx, target, reason, translation: result)
        }
    }

    private func write(_ target: Snapshot, result: String, tx: ReplaceTransaction) {
        var tx = tx
        switch AXText.writeSelected(target, result: result) {
        case .written, .changedUnconfirmed:
            return
        case .uncertain:
            notify(&tx, target, "没确认写进去没有（辅助功能没有回应），没有再补写，请看一下输入框。", translation: result)
        case .noVisibleChange:
            // 写入调用报成功但看不到变化：稍等再核对一次，仍看不到就提示，不补写（免得写两遍）
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
                guard AXText.check(target, result: result, attempt: .succeeded) == .noVisibleChange else { return }
                self?.notify(&tx, target, "没确认替换结果，没有再补写，请看一下输入框。", translation: result)
            }
        case .notWritten:
            pasteFallback(target, result: result, tx: tx)
        }
    }

    /// 替换前核对：前台仍是原应用、焦点仍是原输入框、选区位置和文字都没变、还能写。
    private func recheck(_ target: Snapshot) -> String? {
        if case let .refused(reason) = AXText.verify(target) { return reason }
        return AXText.editable(target.element.element) ? nil : "这个输入框现在不能写，没替换。"
    }

    /// ⌘V 会送到收键盘的那个窗口：别的浮窗或数码世界自己的小窗还占着键盘就不发。
    private func keyboardReason(_ pid: Int32) -> String? {
        let own = NSApp.windows.contains { $0.isVisible && $0.isKeyWindow && $0.styleMask.contains(.nonactivatingPanel) }
        return own || AXText.keyboardElsewhere(pid: pid) ? "键盘焦点不在原来的输入框，没替换；可以点「复制」后自己粘贴。" : nil
    }

    /// 直接写回明确没写进去：只对能读回原位置的输入框借剪贴板；借好后、发 ⌘V 前再核对一遍目标和所有权。
    private func pasteFallback(_ target: Snapshot, result: String, tx: ReplaceTransaction) {
        var tx = tx
        guard AXText.confirmable(target, result: result) else {
            return notify(&tx, target, "这个输入框没法确认粘贴结果，没有自动替换；可以点「复制」后自己粘贴。", translation: result)
        }
        if let reason = recheck(target) { return notify(&tx, target, reason, translation: result) }
        beforeBorrow()
        let ticket: ClipboardBorrow.Ticket
        switch borrow.begin(result) {
        case let .success(t): ticket = t
        case .failure(.busy): return notify(&tx, target, "上一次替换还在等输入框接收，稍后再试。", translation: result)
        case .failure(.unreadable): return notify(&tx, target, "剪贴板里的内容读不全，为免弄丢它，没替换。", translation: result)
        case .failure(.changedDuringBackup): return notify(&tx, target, "剪贴板刚好有新内容，没替换，请再点一次。", translation: result)
        case .failure(.writeFailed): return notify(&tx, target, "没能把译文放进剪贴板，没替换。", translation: result)
        case let .failure(.writeFailedNotRestored(t)):
            held.hold(t, restoreFailed: true)
            return notify(&tx, target, "没能把译文放进剪贴板，原来的剪贴板内容也没能放回；原内容还暂存在数码世界里，可以在菜单栏数码世界图标里重试还原。", translation: result)
        }
        held.hold(ticket) // 等焦点回到原应用的这一会儿退出，也能把剪贴板放回去
        pasteSoon(target, ticket: ticket, result: result, tx: tx, tries: 10)
    }

    /// 小窗刚收起，等 0.1 秒让键盘焦点回到原应用的窗口再粘贴；机器忙时回得慢，最多等 10 次。
    private func pasteSoon(_ target: Snapshot, ticket: ClipboardBorrow.Ticket, result: String, tx: ReplaceTransaction, tries: Int) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
            guard let self else { return }
            if tries > 1, self.held.ticket == ticket, self.keyboardReason(target.pid) != nil {
                return self.pasteSoon(target, ticket: ticket, result: result, tx: tx, tries: tries - 1)
            }
            self.pasteNow(target, ticket: ticket, result: result, tx: tx)
        }
    }

    /// 剪贴板已借好：最后核对一遍，对得上才发 ⌘V。
    private func pasteNow(_ target: Snapshot, ticket: ClipboardBorrow.Ticket, result: String, tx: ReplaceTransaction) {
        var tx = tx
        guard held.ticket == ticket else { // 这一会儿里用户在菜单栏选了还原或保留
            return notify(&tx, target, "剪贴板刚处理过，没替换；可以点「复制」后自己粘贴。", translation: result)
        }
        // 备份可能要等别的应用交出数据：借好后再核一遍目标、写前写后分不分得清、所有权，任一不成立就中止，按所有权放回原内容
        if let reason = PasteGate.abortReason(target: { recheck(target) },
                                              distinguishable: { AXText.confirmable(target, result: result) },
                                              owned: { borrow.stillOwned(ticket) }) ?? keyboardReason(target.pid) {
            if held.restore() == .restoreFailed {
                return notify(&tx, target, "\(reason)原来的剪贴板内容没能放回，还暂存在数码世界里，可以在菜单栏数码世界图标里重试还原。", translation: result)
            }
            return notify(&tx, target, reason, translation: result)
        }
        KeyPost.pasteToFrontmost() // 上面刚核对过原应用在前台、焦点和选区都没变
        watchPaste(target, ticket: ticket, result: result, tx: tx, started: ProcessInfo.processInfo.systemUptime, warned: false)
    }

    /// 等输入框确认收下粘贴才还原剪贴板（不按时间自动还原：晚到的粘贴会把旧内容粘进去）。
    private func watchPaste(_ target: Snapshot, ticket: ClipboardBorrow.Ticket, result: String, tx: ReplaceTransaction, started: Double, warned: Bool) {
        held.hold(ticket)
        var tx = tx
        var warnedNow = warned
        let alive = NSRunningApplication(processIdentifier: target.pid).map { !$0.isTerminated } ?? false
        switch PasteWait.step(owned: borrow.stillOwned(ticket), appAlive: alive, elementAlive: AXText.alive(target),
                              confirmed: { AXText.pasteConfirmed(target, result: result) }) {
        case .restore, .letGo:
            if held.restore() == .restoreFailed { // 还原失败：原内容留着，交给用户重试或放弃，不再轮询
                notify(&tx, target, "已替换，但原来的剪贴板内容没能还原；原内容还暂存在数码世界里，可以在菜单栏数码世界图标里重试还原。", translation: result)
            }
            return
        case .askUser:
            if !warned {
                warnedNow = true
                notify(&tx, target, "原来的输入框已经不在了，确认不了有没有粘进去。剪贴板里现在是译文；原来的内容还在，可以在菜单栏数码世界图标里选「还原替换前的剪贴板」或「保留译文」。", translation: result)
            }
        case .keepWaiting:
            let waited = ProcessInfo.processInfo.systemUptime - started
            if waited >= 5, !warned {
                warnedNow = true
                notify(&tx, target, "还没确认输入框收下译文；确认后会自动还原剪贴板。也可以在菜单栏数码世界图标里选「还原替换前的剪贴板」或「保留译文」，或者直接复制新内容。", translation: result)
            }
        }
        let waited = ProcessInfo.processInfo.systemUptime - started
        DispatchQueue.main.asyncAfter(deadline: .now() + (waited < 5 ? 0.1 : waited < 60 ? 0.5 : 2)) { [weak self] in
            guard let self, self.held.ticket == ticket, !self.held.restoreFailed else { return } // 用户已经选了还原或保留
            self.watchPaste(target, ticket: ticket, result: result, tx: tx, started: started, warned: warnedNow)
        }
    }

    /// 菜单栏：用户选还原原来的剪贴板。还原失败时原内容照旧留着，可以再试。
    @discardableResult func restorePendingClipboard() -> ClipboardBorrow.Outcome? { held.restore() }

    /// 菜单栏：用户选保留译文（还原失败后则是明确放弃原内容）。
    func keepPendingTranslation() { held.keep() }

    /// 退出前了结未完成的借用：还原失败就再问（重试 / 放弃 / 取消退出），不让原内容随退出悄悄丢掉。返回 false 表示取消退出。
    func settleBeforeQuit() -> Bool {
        if let ticket = copying {
            copying = nil
            _ = borrow.claimCopy(ticket)
            if borrow.end(ticket) == .restoreFailed { held.hold(ticket, restoreFailed: true) }
        }
        return held.settleBeforeQuit { failed in
            let alert = NSAlert()
            alert.messageText = failed ? "原来的剪贴板内容没能还原" : "替换还没确认完成"
            alert.informativeText = failed
                ? "原来的内容还暂存在数码世界里，退出后就没了。可以再试一次还原，或者放弃它。"
                : "剪贴板里现在是译文，原来的内容暂存在数码世界里，退出后就没了。输入框还没确认收下译文：现在还原的话，如果它之后才处理粘贴，粘进去的会是原来的内容。"
            alert.addButton(withTitle: failed ? "重试还原" : "还原原来的剪贴板")
            alert.addButton(withTitle: failed ? "放弃原来的内容" : "保留译文")
            alert.addButton(withTitle: "取消退出")
            switch alert.runModal() {
            case .alertFirstButtonReturn: return .restore
            case .alertSecondButtonReturn: return .keep
            default: return .cancel
            }
        }
    }

    /// 替换的异步提示：小窗从替换开始到现在没换内容、没被关掉才显示，不覆盖新的翻译。
    private func notify(_ tx: inout ReplaceTransaction, _ target: Snapshot, _ message: String, translation: String) {
        guard tx.mayNotify(currentEpoch: book.epoch) else { return NSLog("数码世界划词：替换提示未显示（小窗已换内容或已关闭）：\(message)") }
        fail(target, message, translation: translation)
        tx.noted(currentEpoch: book.epoch)
    }

    /// 替换没成：小窗照旧显示译文、能复制，只是不再给「替换」，并写明原因。
    private func fail(_ target: Snapshot, _ message: String, translation: String) {
        let source = target.text.trimmingCharacters(in: .whitespacesAndNewlines)
        let result = translation.trimmingCharacters(in: .whitespacesAndNewlines)
        let request = book.begin(source: source, canReplace: false, context: nil)
        _ = book.finish(id: request.id, result: result)
        send(request.id, ["state": "done", "source": source, "result": result, "notice": message, "canReplace": false])
        panel.orderFrontRegardless()
    }

    private func resize(to height: CGFloat) {
        let h = min(max(height, 84), 520)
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
