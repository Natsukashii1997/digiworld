// 结果小窗：不抢焦点的浮窗，里面加载数码世界自己的网页（#/translate），翻译在原生这边做完再交给网页显示。
// 点「替换」时原应用仍在前台、选区还在，用 SelectedTextKit 粘贴并还原剪贴板。
import AppKit
import SelectedTextKit
import WebKit

final class ResultPanel: NSObject, WKScriptMessageHandler {
    private let panel: NSPanel
    private let web: WKWebView
    private var current: (source: String, result: String?) = ("", nil)
    private var ready = false
    private var queued: String?

    init(home: URL) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        let controller = WKUserContentController()
        config.userContentController = controller
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: 380, height: 200), configuration: config)
        panel = NSPanel(contentRect: web.frame, styleMask: [.titled, .closable, .fullSizeContentView, .nonactivatingPanel, .utilityWindow],
                        backing: .buffered, defer: true)
        super.init()
        controller.add(self, name: "dwTranslate")
        panel.titleVisibility = .hidden
        panel.titlebarAppearsTransparent = true
        panel.isFloatingPanel = true
        panel.level = .floating
        panel.hidesOnDeactivate = false
        panel.isReleasedWhenClosed = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.contentView = web
        var url = URLComponents(url: home, resolvingAgainstBaseURL: false)!
        url.fragment = "/translate"
        web.load(URLRequest(url: url.url!))
    }

    var isVisible: Bool { panel.isVisible }
    var frame: NSRect { panel.frame }
    func hide() { panel.orderOut(nil) }

    func show(text: String, canReplace: Bool, near point: NSPoint) {
        current = (text, nil)
        send(["state": "loading", "source": text, "canReplace": canReplace])
        let screen = NSScreen.screens.first { $0.frame.contains(point) }?.visibleFrame ?? NSScreen.main!.visibleFrame
        var origin = NSPoint(x: point.x, y: point.y - panel.frame.height + 30)
        origin.x = min(max(origin.x, screen.minX + 8), screen.maxX - panel.frame.width - 8)
        origin.y = min(max(origin.y, screen.minY + 8), screen.maxY - panel.frame.height - 8)
        panel.setFrameOrigin(origin)
        panel.orderFrontRegardless()
        Task { @MainActor in
            let outcome = await Translator.translate(text)
            guard self.current.source == text else { return }
            switch outcome {
            case let .done(result, from, to):
                self.current.result = result
                self.send(["state": "done", "source": text, "result": result, "from": from, "to": to, "canReplace": canReplace])
            case let .failed(message):
                self.send(["state": "error", "source": text, "message": message, "canReplace": false])
            }
        }
    }

    private func send(_ payload: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: payload), let json = String(data: data, encoding: .utf8) else { return }
        let script = "window.dispatchEvent(new CustomEvent('dw-translate',{detail:\(json)}))"
        if ready { web.evaluateJavaScript(script) } else { queued = script }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let action = body["action"] as? String else { return }
        switch action {
        case "ready":
            ready = true
            if let queued { web.evaluateJavaScript(queued); self.queued = nil }
        case "height":
            if let h = body["value"] as? Double { resize(to: CGFloat(h)) }
        case "copy":
            if let result = current.result {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(result, forType: .string)
            }
        case "replace":
            guard let result = current.result else { return }
            hide()
            Task { @MainActor in await PasteboardManager.shared.pasteText(result) }
        case "close":
            hide()
        default: break
        }
    }

    private func resize(to height: CGFloat) {
        let h = min(max(height, 96), 520)
        var frame = panel.frame
        frame.origin.y += frame.height - h
        frame.size.height = h
        panel.setFrame(frame, display: true)
    }
}
