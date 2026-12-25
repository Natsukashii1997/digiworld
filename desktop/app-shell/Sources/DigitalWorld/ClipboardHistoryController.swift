// 剪贴板历史（#195）：每半秒查一次剪贴板变化计数，变了才判断要不要记；历史存本机 SQLite，不进 5178 服务、不联网。
// 监听、来源应用、写回的做法移植自 Maccy（MIT，见 THIRD_PARTY_NOTICES.md）；该不该记、怎么去重在 DigitalWorldCore。
// 网页（菜单栏小窗 #/clipboard、#clipboard 页）经 dwClipboard 消息读写；只认本站主页面，历史里可能有隐私内容。
import AppKit
import ApplicationServices
import DigitalWorldCore
import WebKit

final class ClipboardHistoryController: NSObject, WKScriptMessageHandlerWithReply {
    /// 核对用的试装副本可以用 --clipboard-board、--clipboard-store 换成单独的剪贴板和历史库，不碰正式的
    private static func argument(_ name: String) -> String? {
        let args = CommandLine.arguments
        return args.firstIndex(of: name).flatMap { $0 + 1 < args.count ? args[$0 + 1] : nil }
    }
    private let board = argument("--clipboard-board").map { NSPasteboard(name: NSPasteboard.Name($0)) } ?? NSPasteboard.general
    private let borrow: ClipboardBorrow
    private let watch: ClipWatch
    private let home: URL
    private let openPage: () -> Void
    private var vault: ClipVault?
    private var timer: Timer?
    private var lastPrune = 0.0
    /// 密码类、来自不记的应用的那次复制（记变化计数）：轮盘读「刚复制的文字」时避开（#232）
    private var secret = -1
    private lazy var panel = ClipboardPanel(home: home, history: self, openPage: openPage)

    private static let pausedKey = "clipboardPaused", excludedKey = "clipboardExcluded"
    private let defaults = UserDefaults.standard
    var paused: Bool {
        get { defaults.bool(forKey: Self.pausedKey) }
        set {
            poll() // 切换前先把已经复制的结掉：暂停前复制的照记，暂停期间复制的不补记
            defaults.set(newValue, forKey: Self.pausedKey)
            panel.updateIcon()
        }
    }
    private var excluded: [String] {
        get { defaults.stringArray(forKey: Self.excludedKey) ?? ClipRules.defaultExcluded }
        set { defaults.set(newValue, forKey: Self.excludedKey) }
    }

    init(home: URL, borrow: ClipboardBorrow, openPage: @escaping () -> Void) {
        self.home = home
        self.borrow = borrow
        self.openPage = openPage
        watch = ClipWatch(seen: board.changeCount)
        super.init()
    }

    func start() {
        let path = Self.argument("--clipboard-store")
            ?? URL.applicationSupportDirectory.appending(path: AppCopy.clipboardStore(Bundle.main.bundleIdentifier)).path
        vault = ClipVault(path: path)
        logError()
        NSLog("数码世界：读剪贴板的系统授权 %@", access.rawValue)
        panel.install()
        let timer = Timer(timeInterval: 0.5, repeats: true) { [weak self] _ in self?.poll() }
        timer.tolerance = 0.1
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
        if CommandLine.arguments.contains("--try-clipboard") { DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.openPanel() } }
    }

    func openPanel() { panel.open() }

    private var access: ClipAccess {
        guard #available(macOS 15.4, *) else { return .allowed }
        switch board.accessBehavior {
        case .alwaysAllow: return .allowed
        case .default: return .untested
        case .ask: return .ask
        case .alwaysDeny: return .denied
        @unknown default: return .ask
        }
    }

    // MARK: 监听

    func poll() {
        let now = Date.now.timeIntervalSince1970
        if now - lastPrune > 3600 { lastPrune = now; write { try $0.prune(now: now) } }
        let count = board.changeCount
        guard watch.step(count: count, claim: borrow.claim(on: count)) == .capture else { return }
        let app = NSWorkspace.shared.frontmostApplication
        // 系统还没允许读时也先记住来源：之后在轮盘上点「存剪贴板」，不记录的应用照样不读
        if ClipRules.skip(types: [], app: app?.bundleIdentifier, paused: false, excluded: Set(excluded)) == .excludedApp { secret = count }
        guard access.records else { return }
        // 先只看类型：带密码类标记、被排除的应用、暂停时都不去读内容
        let boardItems = board.pasteboardItems ?? []
        let types = Set(((board.types ?? []) + boardItems.flatMap(\.types)).map(\.rawValue)) // 任何一项带标记都算
        let skip = { ClipRules.skip(types: types, app: app?.bundleIdentifier, paused: $0, excluded: Set(self.excluded)) }
        if [.marked, .excludedApp].contains(skip(false)) { secret = count } // 暂停时也要认出来
        guard skip(paused) == nil else { return }
        let items = boardItems.map { item in
            // 有的应用复制图片只给不压缩的 TIFF，一张全屏图就几十 MB：转成 PNG 再按 5MB 判
            let onlyTIFF = item.types.contains(.tiff) && !item.types.contains(.png)
            return (types: item.types.map { onlyTIFF && $0 == .tiff ? ClipType.png : $0.rawValue }, data: { (type: String) -> Data? in
                if onlyTIFF, type == ClipType.png { return item.data(forType: .tiff).flatMap(NSBitmapImageRep.init(data:))?.representation(using: .png, properties: [:]) }
                return item.data(forType: NSPasteboard.PasteboardType(type))
            })
        }
        guard let capture = ClipRules.capture(items: items), board.changeCount == count else { return } // 读到一半又变了：下一轮记新的
        let thumb = capture.kind == .image ? ClipRules.image(capture.contents).flatMap { ClipImage.shrink($0, most: ClipImage.thumb) } : nil
        write { try $0.add(capture, app: app?.bundleIdentifier, appName: app?.localizedName, thumb: thumb, at: now) }
        panel.changed()
    }

    // 存储出错由 ClipVault 记着给页面看，不闷声丢
    private func read<T>(_ body: (ClipStore) throws -> T) -> T? {
        let value = vault?.read(body)
        if value == nil { logError() }
        return value
    }
    @discardableResult private func write(_ body: (ClipStore) throws -> Void) -> Bool {
        let ok = vault?.write(body) ?? false
        if !ok { logError() }
        return ok
    }
    private func logError() { if let error = vault?.error { NSLog("数码世界：%@", error) } }

    // MARK: 写回

    /// 把一条历史放回剪贴板（只在本机，不经通用剪贴板同步到别的设备）。自己写的不再记，但移到最前。
    func putBack(id: Int64) -> Bool {
        guard let contents = read({ try $0.contents(id: id) }), !contents.isEmpty else { return false }
        poll() // 写之前先把用户刚复制的记下
        let files = contents.filter { $0.type == ClipType.fileURL }, others = contents.filter { $0.type != ClipType.fileURL }
        var items: [NSPasteboardItem] = files.map { file in // 几个文件要分成几项，贴的时候才是几个（同 Maccy）
            let item = NSPasteboardItem()
            item.setData(file.value, forType: .fileURL)
            return item
        }
        if !others.isEmpty {
            let item = items.first ?? NSPasteboardItem()
            for c in others { item.setData(c.value, forType: NSPasteboard.PasteboardType(c.type)) }
            if items.isEmpty { items = [item] }
        }
        let count = board.prepareForNewContents(with: .currentHostOnly)
        let ok = board.writeObjects(items)
        watch.markOwn(count)
        if ok { write { try $0.touch(id: id, at: Date.now.timeIntervalSince1970) } }
        return ok
    }

    /// 把一段文字放进剪贴板（只在本机），给轮盘贴回用（#232）；自己写的不进历史。
    func putText(_ text: String) -> Bool {
        poll()
        let count = board.prepareForNewContents(with: .currentHostOnly)
        let ok = board.setString(text, forType: .string)
        watch.markOwn(count)
        return ok
    }

    /// 轮盘要的「刚复制的文字」（#232）。clicked 为 false 是鼠标指到时的预览。读不了的带着原因。
    func currentText(clicked: Bool) -> (text: String?, reason: String?) {
        poll() // 先让历史认一遍来源，才知道是不是不记的应用
        let types = Set((board.types ?? []).map(\.rawValue))
        let marked = ClipRules.skip(types: types, app: nil, paused: false, excluded: []) == .marked
        if let reason = WheelRules.withheld(secret: marked || secret == board.changeCount, quiet: paused || !access.records, clicked: clicked) { return (nil, reason) }
        let text = board.string(forType: .string) ?? ""
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return (nil, access == .denied ? "系统设置里关掉了数码世界读取剪贴板的权限。" : "剪贴板里没有文字，先复制点内容。") }
        return (text, nil)
    }

    // MARK: 网页消息

    private func status() -> [String: Any] {
        let counts: (total: Int, pinned: Int) = read { try $0.counts() } ?? (0, 0)
        var out: [String: Any] = ["shell": true, "paused": paused, "access": access.rawValue, "accessibility": AXIsProcessTrusted(),
                                  "previews": true, "total": counts.total, "pinned": counts.pinned, "maxItems": ClipRules.maxItems, "maxDays": Int(ClipRules.maxAge / 86400),
                                  "excluded": excluded.map { ["id": $0, "name": Self.appName($0)] }]
        if let error = vault?.error { out["error"] = error }
        return out
    }
    private static func appName(_ id: String) -> String {
        // 外壳没有中文本地化，系统会给英文名：默认排除的两个直接写中文
        if let name = ["com.apple.Passwords": "密码", "com.apple.keychainaccess": "钥匙串访问"][id] { return name }
        guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: id) else { return id }
        return FileManager.default.displayName(atPath: url.path).replacingOccurrences(of: ".app", with: "")
    }
    private static func row(_ item: ClipItem) -> [String: Any] {
        var out: [String: Any] = ["id": Int(item.id), "kind": item.kind.rawValue, "title": item.title, "at": item.lastAt * 1000, "copies": item.copies, "pinned": item.pinned]
        if let app = item.app { out["app"] = app }
        if let name = item.appName { out["appName"] = name }
        if let thumb = item.thumb { out["thumb"] = url(thumb) }
        return out
    }
    nonisolated private static func url(_ png: Data) -> String { "data:image/png;base64,\(png.base64EncodedString())" }

    /// 只认本站主页面：内嵌框架、别的来源发来的一律不答。
    func trusted(_ message: WKScriptMessage) -> Bool {
        let origin = message.frameInfo.securityOrigin
        return message.frameInfo.isMainFrame && origin.protocol == home.scheme && origin.host == home.host && origin.port == (home.port ?? 0)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard trusted(message), let body = message.body as? [String: Any], let action = body["action"] as? String else { return replyHandler(nil, "不认识的请求") }
        let id = (body["id"] as? NSNumber)?.int64Value ?? -1
        var reply: [String: Any] = [:]
        switch action {
        case "status": break
        case "list":
            poll()
            let limit = min(max(body["limit"] as? Int ?? 50, 1), ClipRules.maxItems * 2)
            if let page = read({ try $0.list(query: body["query"] as? String ?? "", limit: limit) }) {
                reply["items"] = page.items.map(Self.row)
                reply["found"] = page.total
            }
        case "text": // 转存用：给完整文字
            if let contents = read({ try $0.contents(id: id) }) { reply["text"] = ClipRules.string(contents) }
        case "image": // 轮盘详情卡要看清的那张：从存着的原图现缩（#247）。放后台做，大图不卡界面
            guard let data = read({ try $0.contents(id: id) }).flatMap(ClipRules.image) else { return replyHandler(nil, "没有这张图") }
            let most = ClipImage.wanted(body["most"])
            DispatchQueue.global(qos: .userInitiated).async {
                let image = ClipImage.shrink(data, most: most).map(Self.url)
                DispatchQueue.main.async { replyHandler(image.map { ["image": $0] }, image == nil ? "这张图读不出来" : nil) }
            }
            return
        case "copy": reply["ok"] = putBack(id: id)
        case "paste": reply["ok"] = panel.paste(id: id)
        case "pin", "unpin": reply["ok"] = write { try $0.pin(id: id, action == "pin") }
        case "delete": reply["ok"] = write { try $0.delete(id: id) }
        case "clear": reply["ok"] = write { try $0.clear() }
        case "pause": paused = true
        case "resume": paused = false
        case "exclude":
            if let app = body["app"] as? String, !app.isEmpty, !excluded.contains(app) { excluded.append(app) }
        case "include":
            if let app = body["app"] as? String { excluded.removeAll { $0 == app } }
        case "allowAccess": // 读一次让系统弹授权，再打开设置里的开关
            _ = board.string(forType: .string)
            NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Pasteboard")!)
        case "openPage": panel.close(); openPage()
        case "ready": panel.pageReady(navigation: body["nav"] as? Int)
        case "close": panel.close()
        default: return replyHandler(nil, "不认识的请求")
        }
        reply["status"] = status()
        replyHandler(reply, nil)
    }
}
