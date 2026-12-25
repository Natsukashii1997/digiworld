// 万物悬浮窗（#199）：选窗口、框区域、选图片，各开一个置顶小窗；#overlay 页经 dwOverlay 消息管理，菜单栏里也能直接开。
// 选窗口用系统自带的共享选择器：选中的那一个窗口才看得到，不需要屏幕录制权限；框选区域要读整块屏幕，需要这项权限。
import AppKit
import DigitalWorldCore
import ScreenCaptureKit
import UniformTypeIdentifiers
import WebKit

final class OverlayController: NSObject, WKScriptMessageHandlerWithReply, SCContentSharingPickerObserver {
    private let home: URL
    private let changed: () -> Void
    private var items: [OverlayItem] = []
    private var nextID = 0
    private var note: String?
    private var chooser: RegionChooser?
    private var observing = false
    /// 每次「全部关掉」加一：在那之前开始、还没等到结果的选择和采集一律作废
    private var generation = 0
    private var picking: Int?

    init(home: URL, changed: @escaping () -> Void) {
        self.home = home
        self.changed = changed
    }

    private var full: Bool { items.count >= OverlayRules.maxItems }
    private func say(_ text: String?) { note = text; changed() }
    private func room() -> Bool {
        if full { say("最多同时开 \(OverlayRules.maxItems) 个悬浮窗，先关掉一个。") }
        return !full
    }

    private func add(kind: OverlayItem.Kind, title: String, appName: String?, size: CGSize, scale: CGFloat = 2, pid: Int32? = nil, windowID: CGWindowID? = nil, image: NSImage? = nil) -> OverlayItem {
        nextID += 1
        let item = OverlayItem(id: nextID, kind: kind, title: title, appName: appName, sourceSize: size, scale: scale, pid: pid, windowID: windowID, image: image)
        item.changed = { [weak self] in self?.changed() }
        item.closed = { [weak self] gone in
            self?.items.removeAll { $0 === gone }
            self?.releasePicker()
            self?.changed()
        }
        items.append(item)
        say(nil)
        return item
    }

    // MARK: 窗口

    @objc func pickWindow() {
        guard room() else { return }
        let picker = SCContentSharingPicker.shared
        var config = SCContentSharingPickerConfiguration()
        config.allowedPickerModes = [.singleWindow]
        config.allowsChangingSelectedContent = false
        if let own = Bundle.main.bundleIdentifier { config.excludedBundleIDs = [own] }
        picker.defaultConfiguration = config
        if !observing { picker.add(self); observing = true }
        picking = generation
        picker.isActive = true
        picker.present(using: .window)
    }
    /// 工具轮盘的「钉住当前窗口」（#240）：直接钉 pid 最前面那个窗口，不用再挑。没给屏幕录制权限、认不出是哪个时，退回系统选择器。
    func pin(pid: Int32?) {
        guard room() else { return }
        guard let pid, CGPreflightScreenCaptureAccess(), let id = OverlayRules.front(of: pid, in: Self.windows()) else { return pickWindow() }
        let asked = generation
        SCShareableContent.getExcludingDesktopWindows(true, onScreenWindowsOnly: true) { [weak self] content, _ in
            DispatchQueue.main.async {
                guard let self, asked == self.generation else { return } // 等结果期间点过「全部关掉」
                guard let window = content?.windows.first(where: { $0.windowID == id }) else { return self.pickWindow() }
                self.float(window: SCContentFilter(desktopIndependentWindow: window))
            }
        }
    }
    /// 没有悬浮着的窗口就把系统选择器收起来，控制中心里不留「共享中」。
    private func releasePicker() {
        guard observing, picking == nil, !items.contains(where: { $0.kind == .window }) else { return }
        SCContentSharingPicker.shared.isActive = false
    }
    func contentSharingPicker(_ picker: SCContentSharingPicker, didUpdateWith filter: SCContentFilter, for stream: SCStream?) {
        guard stream == nil else { return }
        DispatchQueue.main.async {
            // 选窗口期间点过「全部关掉」：这次选择不算
            guard let asked = self.picking, asked == self.generation else { self.picking = nil; return self.releasePicker() }
            self.picking = nil
            self.float(window: filter)
        }
    }
    func contentSharingPicker(_ picker: SCContentSharingPicker, didCancelFor stream: SCStream?) {
        DispatchQueue.main.async { self.picking = nil; self.releasePicker(); self.changed() }
    }
    func contentSharingPickerStartDidFailWithError(_ error: Error) {
        DispatchQueue.main.async { self.picking = nil; self.say("打不开系统的窗口选择器：\(overlayReason(error))") }
    }

    private func float(window filter: SCContentFilter) {
        guard room() else { return releasePicker() }
        var title: String?, name: String?, pid: Int32?, windowID: CGWindowID?
        if #available(macOS 15.2, *) {
            let source = filter.includedWindows.first, app = source?.owningApplication
            (title, name, pid, windowID) = (source?.title, app?.applicationName, app?.processID, source?.windowID)
        } else if let found = OverlayRules.window(matching: filter.contentRect, in: Self.windows(), excluding: ProcessInfo.processInfo.processIdentifier) {
            (name, pid, windowID) = (NSRunningApplication(processIdentifier: found.pid)?.localizedName, found.pid, found.id)
        }
        add(kind: .window, title: title.flatMap { $0.isEmpty ? nil : $0 } ?? name ?? "窗口", appName: name, size: filter.contentRect.size, scale: CGFloat(filter.pointPixelScale),
            pid: pid, windowID: windowID).start(filter: filter, sourceRect: nil)
    }

    // MARK: 区域

    @objc func pickRegion() {
        guard room(), chooser == nil else { return }
        guard CGPreflightScreenCaptureAccess() else {
            CGRequestScreenCaptureAccess() // 第一次由系统弹窗；拒绝过就只能去系统设置
            return say("框选区域要「屏幕录制」权限。在系统设置里打开后，退出数码世界再打开一次。")
        }
        say(nil)
        chooser = RegionChooser { [weak self] picked in
            self?.chooser = nil
            guard let picked else { return }
            self?.float(region: picked.rect, on: picked.screen)
        }
        chooser?.begin()
    }

    private func float(region: CGRect, on screen: NSScreen) {
        guard let number = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else { return say("认不出是哪块屏幕，请重新框选。") }
        let rect = OverlayRules.displayRect(region: region, screen: screen.frame)
        let owner = Self.owner(of: region), asked = generation
        SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: true) { [weak self] content, error in
            DispatchQueue.main.async {
                guard let self, asked == self.generation else { return } // 等结果期间点过「全部关掉」
                guard let content, let display = content.displays.first(where: { $0.displayID == number.uint32Value }) else {
                    return self.say("读不到屏幕画面：\(overlayReason(error))")
                }
                guard self.room() else { return }
                // 不采集数码世界自己的窗口：悬浮窗盖在区域上时不会自己照自己
                let own = content.applications.filter { $0.processID == ProcessInfo.processInfo.processIdentifier }
                let filter = SCContentFilter(display: display, excludingApplications: own, exceptingWindows: [])
                let app = owner.flatMap { NSRunningApplication(processIdentifier: $0) }
                self.add(kind: .region, title: "屏幕区域 \(Int(rect.width))×\(Int(rect.height))", appName: app?.localizedName, size: rect.size,
                         scale: CGFloat(filter.pointPixelScale), pid: owner).start(filter: filter, sourceRect: rect)
            }
        }
    }

    private static func owner(of region: CGRect) -> Int32? {
        guard let top = NSScreen.screens.first?.frame.maxY else { return nil }
        return OverlayRules.owner(at: CGPoint(x: region.midX, y: top - region.midY), windows: windows().map { ($0.pid, $0.layer, $0.bounds) }, excluding: ProcessInfo.processInfo.processIdentifier)
    }
    /// 屏幕上现有的窗口，从前到后。只取编号、进程、层级和位置，不需要屏幕录制权限。
    private static func windows() -> [(id: UInt32, pid: Int32, layer: Int, bounds: CGRect)] {
        let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
        return list.compactMap { info in
            guard let id = info[kCGWindowNumber as String] as? UInt32, let pid = info[kCGWindowOwnerPID as String] as? Int32, let layer = info[kCGWindowLayer as String] as? Int,
                  let dict = info[kCGWindowBounds as String] as? NSDictionary, let bounds = CGRect(dictionaryRepresentation: dict) else { return nil }
            return (id, pid, layer, bounds)
        }
    }

    // MARK: 图片

    @objc func pickImage() {
        guard room() else { return }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.image]
        panel.allowsMultipleSelection = false
        panel.message = "选一张要悬浮的图片"
        NSApp.activate(ignoringOtherApps: true)
        guard panel.runModal() == .OK, let url = panel.url else { return }
        float(image: url)
    }
    private func float(image url: URL) {
        guard room() else { return }
        guard let image = NSImage(contentsOf: url), image.size.width > 0, image.size.height > 0 else { return say("这张图片打不开：\(url.lastPathComponent)") }
        _ = add(kind: .image, title: url.lastPathComponent, appName: nil, size: image.size, image: image)
    }

    @objc func closeAll() {
        generation += 1
        picking = nil
        chooser?.cancel()
        items.forEach { $0.close() }
        releasePicker()
    }

    // MARK: 菜单栏

    func menuItem() -> NSMenuItem {
        let root = NSMenuItem(title: items.isEmpty ? "悬浮窗" : "悬浮窗（开着 \(items.count) 个）", action: nil, keyEquivalent: ""), menu = NSMenu()
        menu.autoenablesItems = false
        func add(_ title: String, _ action: Selector, enabled: Bool) {
            let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
            item.target = self
            item.isEnabled = enabled
            menu.addItem(item)
        }
        add("悬浮一个窗口…", #selector(pickWindow), enabled: !full)
        add("框选屏幕区域…", #selector(pickRegion), enabled: !full)
        add("悬浮一张图片…", #selector(pickImage), enabled: !full)
        menu.addItem(.separator())
        add("全部关掉", #selector(closeAll), enabled: !items.isEmpty)
        root.submenu = menu
        return root
    }

    // MARK: 网页消息

    /// 系统会不会直接告诉我们选中的是哪个窗口（macOS 15.2 起）；不会的话靠位置认，可能认不出，页面先说明。
    private static var exactReturn: Bool { if #available(macOS 15.2, *) { return true } else { return false } }

    private func payload() -> [String: Any] {
        var out: [String: Any] = ["shell": true, "screenRecording": CGPreflightScreenCaptureAccess(), "max": OverlayRules.maxItems, "exactReturn": Self.exactReturn, "items": items.map(\.payload)]
        if let note { out["note"] = note }
        return out
    }

    /// 只认本站主页面：内嵌框架、别的来源发来的一律不答。
    private func trusted(_ message: WKScriptMessage) -> Bool {
        let origin = message.frameInfo.securityOrigin
        return message.frameInfo.isMainFrame && origin.protocol == home.scheme && origin.host == home.host && origin.port == (home.port ?? 0)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard trusted(message), let body = message.body as? [String: Any], let action = body["action"] as? String else { return replyHandler(nil, "不认识的请求") }
        let target = (body["id"] as? NSNumber).flatMap { id in items.first { $0.id == id.intValue } }
        switch action {
        case "status": break
        // 先回话再开选择器：选文件是模态的，不让页面一直等着
        case "pickWindow": DispatchQueue.main.async { self.pickWindow() }
        case "pickRegion": DispatchQueue.main.async { self.pickRegion() }
        case "pickImage": DispatchQueue.main.async { self.pickImage() }
        case "close": target?.close()
        case "closeAll": closeAll()
        case "opacity": if let value = (body["value"] as? NSNumber)?.doubleValue { target?.setOpacity(value) }
        case "source": if target?.returnToSource() == false { note = "原应用已经退出，回不去了。" }
        case "openScreenRecordingSettings":
            NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")!)
        default: return replyHandler(nil, "不认识的请求")
        }
        replyHandler(payload(), nil)
    }

    // MARK: 核对用

    /// open 数码世界试装.app --args --try-overlay-image /绝对路径 ｜ --try-overlay-region x,y,宽,高（主屏，左下为原点）｜ --try-overlay-window 应用名 ｜ --try-overlay-pick（弹系统选择器）（区域、应用名两项要屏幕录制权限）
    func tryFromArguments() {
        func argument(_ name: String) -> String? {
            let args = CommandLine.arguments
            return args.firstIndex(of: name).flatMap { $0 + 1 < args.count ? args[$0 + 1] : nil }
        }
        if CommandLine.arguments.contains("--try-overlay-pick") { pickWindow() }
        if let path = argument("--try-overlay-image") { float(image: URL(fileURLWithPath: path)) }
        if let parts = argument("--try-overlay-region")?.split(separator: ",").compactMap({ Double($0) }), parts.count == 4, let screen = NSScreen.screens.first {
            float(region: CGRect(x: parts[0], y: parts[1], width: parts[2], height: parts[3]), on: screen)
        }
        if let name = argument("--try-overlay-window") {
            SCShareableContent.getExcludingDesktopWindows(true, onScreenWindowsOnly: true) { [weak self] content, error in
                DispatchQueue.main.async {
                    let found = content?.windows.filter { $0.owningApplication?.applicationName == name && $0.windowLayer == 0 && $0.frame.width > 100 }
                    guard let window = found?.first else { return NSLog("数码世界：没找到 %@ 的窗口 %@", name, error?.localizedDescription ?? "") }
                    self?.float(window: SCContentFilter(desktopIndependentWindow: window))
                }
            }
        }
    }
}

/// 框选区域：每块屏幕盖一层半透明，拖出一个框；Esc 或点一下取消。
private final class RegionChooser {
    private var panels: [NSPanel] = []
    private let done: ((rect: CGRect, screen: NSScreen)?) -> Void
    init(done: @escaping ((rect: CGRect, screen: NSScreen)?) -> Void) { self.done = done }

    func begin() {
        for screen in NSScreen.screens {
            let panel = ChooserPanel(contentRect: screen.frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
            panel.level = .screenSaver
            panel.isOpaque = false
            panel.backgroundColor = .clear
            panel.isReleasedWhenClosed = false
            panel.hidesOnDeactivate = false
            panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
            let view = ChooserView(frame: NSRect(origin: .zero, size: screen.frame.size))
            view.finish = { [weak self] local in
                self?.end(local.map { (rect: $0.offsetBy(dx: screen.frame.minX, dy: screen.frame.minY), screen: screen) })
            }
            panel.contentView = view
            panel.setFrame(screen.frame, display: true)
            panel.orderFrontRegardless()
            panels.append(panel)
        }
        let mouse = NSEvent.mouseLocation
        let front = panels.first { $0.frame.contains(mouse) } ?? panels.first
        front?.makeKey()
        front?.makeFirstResponder(front?.contentView)
    }
    func cancel() { end(nil) }
    private func end(_ result: (rect: CGRect, screen: NSScreen)?) {
        guard !panels.isEmpty else { return }
        panels.forEach { $0.orderOut(nil) }
        panels.removeAll()
        done(result)
    }
}
private final class ChooserPanel: NSPanel { override var canBecomeKey: Bool { true } }
private final class ChooserView: NSView {
    var finish: (CGRect?) -> Void = { _ in }
    private var from: NSPoint?, to: NSPoint?
    override var acceptsFirstResponder: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func resetCursorRects() { addCursorRect(bounds, cursor: .crosshair) }
    override func mouseDown(with event: NSEvent) { from = convert(event.locationInWindow, from: nil); to = from }
    override func mouseDragged(with event: NSEvent) { to = convert(event.locationInWindow, from: nil); needsDisplay = true }
    override func mouseUp(with event: NSEvent) {
        guard let from else { return }
        finish(OverlayRules.region(from: from, to: convert(event.locationInWindow, from: nil))?.intersection(bounds))
    }
    override func keyDown(with event: NSEvent) { if event.keyCode == 53 { finish(nil) } }
    override func draw(_ dirtyRect: NSRect) {
        NSColor.black.withAlphaComponent(0.3).setFill()
        bounds.fill()
        if let from, let to, let rect = OverlayRules.region(from: from, to: to) {
            NSColor.clear.setFill()
            rect.fill(using: .copy)
            NSColor.white.setStroke()
            NSBezierPath(rect: rect).stroke()
        } else {
            let text = "拖一个框，框住的画面会悬浮在最上层。按 Esc 取消。" as NSString
            let style: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 20, weight: .medium), .foregroundColor: NSColor.white]
            let size = text.size(withAttributes: style)
            text.draw(at: NSPoint(x: bounds.midX - size.width / 2, y: bounds.midY), withAttributes: style)
        }
    }
}
