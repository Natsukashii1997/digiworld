// 工具轮盘要看眼前那个应用时用（#240）：认当前网页、替用户按收藏插件的按钮、认访达当前文件夹。
// 都经系统辅助功能，放在后台队列里做：对方应用忙的时候要等，不能卡住轮盘。只在用户指到、点了对应那一格时才读。
import AppKit
import ApplicationServices
import DigitalWorldCore

enum FrontApp {
    private struct Refusal: LocalizedError { let text: String; var errorDescription: String? { text } }
    private static let queue = DispatchQueue(label: "cn.personal-ai-workbench.front-app", qos: .userInitiated)

    private static func ask(_ work: @escaping () throws -> [String: Any], _ done: @escaping ([String: Any]?, String?) -> Void) {
        queue.async {
            let result = Result(catching: work)
            DispatchQueue.main.async {
                switch result {
                case let .success(value): done(value, nil)
                case let .failure(error): done(nil, error.localizedDescription)
                }
            }
        }
    }
    private static func app(_ pid: Int32) -> AXUIElement {
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 1)
        return app
    }
    private static func element(_ from: AXUIElement, _ name: String) -> AXUIElement? {
        guard let ref = AXText.value(from, name), CFGetTypeID(ref) == AXUIElementGetTypeID() else { return nil }
        return (ref as! AXUIElement)
    }
    private static func children(_ of: AXUIElement) -> [AXUIElement] { AXText.value(of, kAXChildrenAttribute) as? [AXUIElement] ?? [] }
    /// 最前面的那个窗口：轮盘开着时键盘在它手里，有的应用这时报不出焦点窗口，再看主窗口和窗口列表。
    private static func window(_ app: AXUIElement) -> AXUIElement? {
        element(app, kAXFocusedWindowAttribute) ?? element(app, kAXMainWindowAttribute) ?? (AXText.value(app, kAXWindowsAttribute) as? [AXUIElement])?.first
    }
    /// 一层层往下找第一个合适的；从后往前看（插件的按钮加在网页最后），最多看 limit 个。
    private static func find(in root: AXUIElement, depth: Int, limit: Int, _ fits: (AXUIElement) -> Bool) -> AXUIElement? {
        var line = [(root, 0)], next = 0
        while next < line.count, next < limit {
            let (one, level) = line[next]
            next += 1
            if fits(one) { return one }
            if level < depth { line += children(one).reversed().map { ($0, level + 1) } }
        }
        return nil
    }
    private static func webArea(_ window: AXUIElement) -> AXUIElement? {
        find(in: window, depth: 16, limit: 600) { AXText.value($0, kAXRoleAttribute) as? String == "AXWebArea" }
    }

    // MARK: 当前网页

    /// 前台窗口正开着的网页：地址先问窗口（Chrome 34 毫秒就有），没有再找网页区。
    static func page(pid: Int32?, done: @escaping ([String: Any]?, String?) -> Void) {
        ask({
            guard let pid, pid != ProcessInfo.processInfo.processIdentifier else { throw Refusal(text: "先切到要用的网页，再呼出轮盘。") }
            guard let window = window(app(pid)) else { throw Refusal(text: "没认出眼前的窗口，点一下网页再试。") }
            var area: AXUIElement?
            var url = (AXText.value(window, kAXDocumentAttribute) as? String).flatMap(ClipRules.link)
            if url == nil {
                area = webArea(window)
                url = area.flatMap { AXText.value($0, kAXURLAttribute) as? URL }.flatMap { ClipRules.link($0.absoluteString) }
            }
            guard let url else { throw Refusal(text: "前面这个窗口不是网页，或者它没告诉系统网址。") }
            let own = area.flatMap { AXText.value($0, kAXTitleAttribute) as? String } ?? ""
            let name = NSRunningApplication(processIdentifier: pid)?.localizedName ?? ""
            let title = own.isEmpty ? FrontRules.pageTitle(window: AXText.value(window, kAXTitleAttribute) as? String ?? "", app: name) : own
            return ["url": url, "title": title]
        }, done)
    }

    // MARK: 收藏插件的按钮

    /// 替用户按小红书、抖音页面上收藏插件的按钮。走系统辅助功能，网页收到的是真实点击；插件「只认真人点击」的规矩没变，网页脚本自己还是按不了。
    static func press(pid: Int32?, mode: String, done: @escaping ([String: Any]?, String?) -> Void) {
        let id = mode == "get" ? "kankan-note-import-button-get" : "kankan-note-import-button" // browser-extension/collection/content.js
        ask({
            guard let pid else { throw Refusal(text: "没认出眼前的网页，再试一次。") }
            let app = app(pid), enhanced = "AXEnhancedUserInterface"
            // 浏览器平时不给网页里的按钮接上动作，开着这一项才接；用完还原
            let was = AXText.value(app, enhanced) as? Bool ?? false
            if !was { _ = AXUIElementSetAttributeValue(app, enhanced as CFString, kCFBooleanTrue) }
            defer { if !was { _ = AXUIElementSetAttributeValue(app, enhanced as CFString, kCFBooleanFalse) } }
            let started = ProcessInfo.processInfo.systemUptime
            func waited(since: Double) -> Double { ProcessInfo.processInfo.systemUptime - since }
            var button: AXUIElement?
            while true {
                if button == nil, let area = window(app).flatMap(webArea) { button = find(in: area, depth: 4, limit: 400) { AXText.value($0, "AXDOMIdentifier") as? String == id } }
                // 按钮先出现，动作稍后才接上：早按了系统说成功，网页却什么都没收到（实测）
                if let button, actions(button).contains(kAXPressAction) { break }
                if button == nil, waited(since: started) > 5 { throw Refusal(text: "这一页没有收藏按钮。先点开一条小红书笔记或抖音作品，确认浏览器装着收藏插件。") }
                if waited(since: started) > 8 { throw Refusal(text: "收藏按钮没有反应，请直接点网页右下角的按钮。") }
                usleep(100_000)
            }
            guard let button else { throw Refusal(text: "没找到收藏按钮，再试一次。") }
            func progress() -> String { FrontRules.progress(AXText.value(button, kAXDescriptionAttribute) as? String) }
            let before = progress()
            guard AXUIElementPerformAction(button, kAXPressAction as CFString) == .success else { throw Refusal(text: "收藏按钮没按下去，请直接点网页右下角的按钮。") }
            let pressed = ProcessInfo.processInfo.systemUptime
            var moved = false
            while true {
                usleep(150_000)
                let now = progress()
                switch FrontRules.press(before: before, now: now, moved: moved, elapsed: waited(since: pressed)) {
                case .wait: moved = moved || now != before
                case let .done(text): return ["text": text]
                case .ignored: throw Refusal(text: "按了没有反应，请直接点网页右下角的按钮。")
                }
            }
        }, done)
    }
    private static func actions(_ of: AXUIElement) -> [String] {
        var names: CFArray?
        return AXUIElementCopyActionNames(of, &names) == .success ? names as? [String] ?? [] : []
    }

    // MARK: 一键收录（#265）

    /// 正在运行的一键收录。没开着就没有这一格：同一个应用可能留着几份旧包，交给系统去找会开错。
    static func collector() -> URL? {
        NSWorkspace.shared.runningApplications.lazy
            .filter { $0.activationPolicy != .prohibited && $0.bundleIdentifier?.hasPrefix("com.apple.") != true }
            .compactMap(\.bundleURL).first { FrontRules.takes(FrontRules.collectScheme, info: Bundle(url: $0)?.infoDictionary) }
    }

    /// 呼出轮盘那一刻鼠标指着哪条飞书消息，见 FrontRules.message。point 以主屏左上为原点。问的是飞书自己，轮盘盖在上面也不影响。
    static func message(pid: Int32, at point: CGPoint, done: @escaping (String?) -> Void) {
        queue.async {
            var hit: AXUIElement?
            guard AXUIElementCopyElementAtPosition(app(pid), Float(point.x), Float(point.y), &hit) == .success, var one = hit else { return DispatchQueue.main.async { done(nil) } }
            var chain: [(classes: [String], id: String?)] = [], whole = false
            for _ in 0..<65 { // 和一键收录认文档时的层数一致
                chain.append((AXText.value(one, "AXDOMClassList") as? [String] ?? [], AXText.value(one, "AXDOMIdentifier") as? String))
                if AXText.value(one, kAXRoleAttribute) as? String == kAXWindowRole { whole = true; break }
                guard let up = element(one, kAXParentAttribute) else { break }
                one = up
            }
            let row = FrontRules.message(chain)
            DispatchQueue.main.async { done(whole || row != "none" ? row : nil) } // 没走到窗口就断了的，不敢说没指着消息
        }
    }

    // MARK: 访达

    /// 访达最前面那个窗口开着的文件夹：窗口自己不报位置，路径栏的每一段都带着地址。
    static func folder(done: @escaping ([String: Any]?, String?) -> Void) {
        // 不用 runningApplications(withBundleIdentifier:)：应用里第一次调它偶尔返回空（真机实测），会误报「没开访达」
        let pid = NSWorkspace.shared.runningApplications.first { $0.bundleIdentifier == "com.apple.finder" }?.processIdentifier
        ask({
            guard let pid, let window = window(app(pid)), let title = AXText.value(window, kAXTitleAttribute) as? String, !title.isEmpty else { throw Refusal(text: "先在访达里打开要整理的文件夹。") }
            let bar = find(in: window, depth: 6, limit: 300) { AXText.value($0, kAXRoleAttribute) as? String == kAXListRole && children($0).contains { AXText.value($0, kAXURLAttribute) != nil } }
            guard let bar else { throw Refusal(text: "看不到访达的路径。在访达菜单「显示」里打开「显示路径栏」，再试一次。") }
            let path = children(bar).compactMap { (AXText.value($0, kAXURLAttribute) as? NSURL)?.filePathURL }
            guard let folder = FrontRules.folder(title: title, path: path, name: { FileManager.default.displayName(atPath: $0.path) }) else { throw Refusal(text: "认不出访达现在是哪个文件夹，换个普通文件夹再试。") }
            return ["folder": folder.path]
        }, done)
    }
}
