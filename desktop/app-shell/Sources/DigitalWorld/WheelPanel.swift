// 工具轮盘（#232）：按鼠标滚轮键或 ⌥Tab，在鼠标旁边呼出一圈工具，指到哪个就在外面展开它的下一步。
// 一块铺满当前屏幕的透明浮窗，里面是本站网页 #/wheel，启动时就加载好；样子和每一步做什么都在网页里，以后改只发网页。
// 网页下面垫一层系统玻璃（WheelGlass.swift，#236）：形状由网页给，这里只照着铺。
// 浮窗能接键盘但不激活数码世界（同剪贴板小窗），原应用一直在前台，所以能贴回去。
// 铺满屏幕，页面万一卡住就会挡住别的操作，所以有几条不靠网页的退路：再按一次滚轮键或 ⌥Tab、点到别处失焦、
// 呼出后 2 秒还没画好、点击或按键后 1 秒页面还没应答，都会收起；页面没就绪时只出一行小提示，不铺满。
import AppKit
import ApplicationServices
import Carbon.HIToolbox
import DigitalWorldCore
import WebKit

private final class WheelWindow: NSPanel {
    override var canBecomeKey: Bool { true }
    // 轮盘开着时键盘在它手里：⌘Q、⌘W、⌘R 多半是按给原应用的，别拿去退出或刷新数码世界。写便签要的编辑键和 ⌘回车照常
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        let editing = ["a", "c", "v", "x", "z", "\r"].contains(event.charactersIgnoringModifiers?.lowercased() ?? "")
        return event.modifierFlags.contains(.command) && !editing ? true : super.performKeyEquivalent(with: event)
    }
}
/// 浮窗不激活数码世界，第一下点击就要算数（同划词结果小窗，#214）。
private final class WheelWebView: WKWebView {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

/// 鼠标旁的一行提示。带着去处的能点（#258）：浮窗不激活数码世界，第一下点击就要算数，字上点也算点在条上。
private final class TipView: NSView {
    var onClick: (() -> Void)?
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func hitTest(_ point: NSPoint) -> NSView? { onClick != nil && !isHidden && frame.contains(point) ? self : super.hitTest(point) }
    override func mouseDown(with event: NSEvent) { onClick?() }
    override func resetCursorRects() { if onClick != nil { addCursorRect(bounds, cursor: .pointingHand) } }
}

/// 系统级快捷键 ⌥Tab，不需要任何权限。用独占登记：别的应用已经占着时系统会明说，不会两边一起响。
private final class HotKey {
    private var ref: EventHotKeyRef?
    private var handler: EventHandlerRef?
    private let pressed: () -> Void
    private(set) var state = WheelRules.HotKey.off

    init(pressed: @escaping () -> Void) {
        self.pressed = pressed
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetEventDispatcherTarget(), { _, _, context in
            if let context { Unmanaged<HotKey>.fromOpaque(context).takeUnretainedValue().pressed() }
            return noErr
        }, 1, &spec, Unmanaged.passUnretained(self).toOpaque(), &handler)
    }
    func set(_ on: Bool) {
        if let ref { UnregisterEventHotKey(ref) }
        ref = nil
        guard on else { state = .off; return }
        let id = EventHotKeyID(signature: 0x4457_4845, id: 1) // DWHE
        state = WheelRules.hotKey(status: RegisterEventHotKey(UInt32(kVK_Tab), UInt32(optionKey), id, GetEventDispatcherTarget(), OptionBits(kEventHotKeyExclusive), &ref))
    }
}

/// 鼠标滚轮键。只盯左右键以外的鼠标键，不看键盘和左右键；这一下要接住，不然下面的网页会同时打开链接、关掉标签。
/// 接住要辅助功能权限（贴回也要），没给就不接，⌥Tab 照用。
private final class WheelButton {
    private var tap: CFMachPort?
    private var source: CFRunLoopSource?
    private var held = false
    private let pressed: () -> Void
    private(set) var state = WheelRules.Button.off

    /// 真的还在接着：系统可能已经把监听停了。
    var live: Bool { state == .ready && tap.map { CGEvent.tapIsEnabled(tap: $0) } == true }

    init(pressed: @escaping () -> Void) { self.pressed = pressed }

    func set(_ on: Bool) {
        if let tap { CGEvent.tapEnable(tap: tap, enable: false); CFMachPortInvalidate(tap) }
        if let source { CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes) }
        tap = nil
        source = nil
        held = false
        guard on else { state = .off; return }
        guard AXIsProcessTrusted() else { state = .untrusted; return }
        let types: [CGEventType] = [.otherMouseDown, .otherMouseDragged, .otherMouseUp]
        let made = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .defaultTap,
                                     eventsOfInterest: types.reduce(0) { $0 | CGEventMask(1) << $1.rawValue }, callback: { _, type, event, context in
            guard let context else { return Unmanaged.passUnretained(event) }
            return Unmanaged<WheelButton>.fromOpaque(context).takeUnretainedValue().handle(type, event)
        }, userInfo: Unmanaged.passUnretained(self).toOpaque())
        guard let made, let loop = CFMachPortCreateRunLoopSource(nil, made, 0) else { state = .failed; return }
        CFRunLoopAddSource(CFRunLoopGetMain(), loop, .commonModes)
        tap = made
        source = loop
        state = .ready
    }

    private func handle(_ type: CGEventType, _ event: CGEvent) -> Unmanaged<CGEvent>? {
        let press: WheelRules.Press
        switch type {
        case .otherMouseDown: press = .down
        case .otherMouseDragged: press = .drag
        case .otherMouseUp: press = .up
        default: // 系统停掉了监听（主线程忙过头之类）：接着开，手上这一下作废
            held = false
            if let tap, AXIsProcessTrusted() { CGEvent.tapEnable(tap: tap, enable: true) }
            return Unmanaged.passUnretained(event)
        }
        let modified = !event.flags.isDisjoint(with: [.maskCommand, .maskAlternate, .maskControl, .maskShift])
        let result = WheelRules.take(press, button: event.getIntegerValueField(.mouseEventButtonNumber), modified: modified, held: held)
        held = result.held
        switch result.take {
        case .pass: break
        case .swallow: return nil
        case .open:
            DispatchQueue.main.async(execute: pressed) // 先把这一下还给系统，再开轮盘
            return nil
        case .move:
            event.type = .mouseMoved
            event.setIntegerValueField(.mouseEventButtonNumber, value: 0)
        }
        return Unmanaged.passUnretained(event)
    }
}

final class WheelController: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate, NSWindowDelegate, NSMenuDelegate {
    private let home: URL
    private let clipboard: ClipboardHistoryController
    private let openPage: (String, [String: Any]?) -> Void
    private let window: NSPanel
    private let web: WKWebView
    private let container = NSView()
    private let glass = WheelGlass()
    /// 没法开轮盘时的一行提示：白底圆角条，里面一行字。
    private let pill = TipView()
    private let notice = NSTextField(labelWithString: "")
    private let loader = PanelLoader(now: ProcessInfo.processInfo.systemUptime)
    private lazy var hotKey = HotKey { [weak self] in self?.toggle() }
    private lazy var button = WheelButton { [weak self] in self?.toggle() }
    private var timer: Timer?, alive: Timer?, quiet: Timer?
    private var monitor: Any?
    private var backoff = 5.0
    /// 每次打开、收起都加一：没画好的那次、还在淡出的那次据此作废。
    private var seq = 0
    private var opened = false
    /// 这一次打开，页面回过「画好了」没有。
    private var drawn = false
    /// 这一次打开，露出来过没有。
    private var shown = false
    /// 按下时页面还没就绪：几秒内就绪了就接着打开。
    private var asked = 0.0
    private var target: Int32?
    private var mouse = NSPoint.zero
    private var feishu = false // 这次呼出时指着飞书，而且一键收录开着（#265）
    private var pointed: String? // 呼出那一刻指着的消息编号，没指着消息是 none，还没认出来是空的

    private static let offKey = "wheelHotKeyOff", buttonOffKey = "wheelButtonOff"
    private var wanted: Bool { !UserDefaults.standard.bool(forKey: Self.offKey) }
    private var wantsButton: Bool { !UserDefaults.standard.bool(forKey: Self.buttonOffKey) }
    /// 正在淡出，还没真的收掉。
    private var fading = false
    /// 弹系统的辅助功能授权，由 Resident 接上。
    var askAccess: () -> Void = {}
    /// 对眼前那个应用做的事（#240），也由 Resident 接上：读选中的字、翻译它、钉住它的窗口、在旁边开一张便签条。
    var grab: (Int32, @escaping (String?, String?) -> Void) -> Void = { _, done in done(nil, nil) }
    var translate: (Int32, NSPoint, Bool) -> Void = { _, _, _ in }
    var pin: (Int32?) -> Void = { _ in }
    var slip: (NSPoint) -> Void = { _ in }

    init(home: URL, clipboard: ClipboardHistoryController, openPage: @escaping (String, [String: Any]?) -> Void) {
        self.home = home
        self.clipboard = clipboard
        self.openPage = openPage
        let config = WKWebViewConfiguration()
        config.preferences.inactiveSchedulingPolicy = .none // 收起后接着办的事要等结果（采集、文件整理）：不设的话几秒后系统就把网页冻住，办完了也叫不出来（#256）
        config.websiteDataStore = .default()
        web = WheelWebView(frame: NSRect(x: 0, y: 0, width: 800, height: 800), configuration: config)
        web.setValue(false, forKey: "drawsBackground")
        window = WheelWindow(contentRect: web.frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
        super.init()
        answer("dwWheel", with: self)
        answer("dwClipboard", with: clipboard)
        web.navigationDelegate = self
        window.delegate = self
        window.isOpaque = false
        window.backgroundColor = .clear
        window.hasShadow = false
        window.isFloatingPanel = true
        window.level = .popUpMenu // 和弹出菜单一层：常驻在屏幕边上的小组件（实测有 26 层的）盖不住第二圈；输入法候选窗更高，照常在上面
        window.hidesOnDeactivate = false
        window.isReleasedWhenClosed = false
        window.animationBehavior = .none
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        container.frame = web.frame
        container.wantsLayer = true
        for view in [glass, web] { // 玻璃在下，网页在上
            view.frame = container.bounds
            view.autoresizingMask = [.width, .height]
            container.addSubview(view)
        }
        pill.isHidden = true
        pill.wantsLayer = true
        pill.layer?.cornerRadius = 10
        pill.layer?.backgroundColor = .white
        notice.alignment = .center
        notice.lineBreakMode = .byTruncatingTail
        notice.font = .systemFont(ofSize: 13)
        notice.textColor = .black
        pill.addSubview(notice)
        container.addSubview(pill)
        window.contentView = container
    }

    /// 网页里要用的别的消息（悬浮窗、划词状态）由各自的控制器来答。
    func answer(_ name: String, with handler: WKScriptMessageHandlerWithReply) {
        web.configuration.userContentController.addScriptMessageHandler(handler, contentWorld: .page, name: name)
    }

    func start() {
        load()
        hotKey.set(wanted)
        if hotKey.state != .ready, wanted { NSLog("数码世界：⌥Tab 没登记上 %@", String(describing: hotKey.state)) }
        button.set(wantsButton)
        if wantsButton, button.state != .ready { NSLog("数码世界：滚轮键没接上 %@", String(describing: button.state)) }
        // 核对用：open 数码世界试装.app --args --try-wheel ｜ --try-wheel-at x,y（鼠标所在屏幕，左下为原点）
        let args = CommandLine.arguments
        let at = args.firstIndex(of: "--try-wheel-at").flatMap { $0 + 1 < args.count ? args[$0 + 1] : nil }?.split(separator: ",").compactMap { Double($0) }
        if args.contains("--try-wheel") || at?.count == 2 {
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.open(at: at.map { NSPoint(x: $0[0], y: $0[1]) }) }
        }
    }

    // MARK: 菜单栏

    func menuItems() -> [NSMenuItem] {
        // 占着的应用可能已经退了：每次打开菜单再登记一次
        if wanted, hotKey.state != .ready { hotKey.set(true) }
        let show = NSMenuItem(title: "工具轮盘", action: #selector(openCentered), keyEquivalent: hotKey.state == .ready ? "\t" : "")
        show.keyEquivalentModifierMask = .option
        trustChanged()
        let middle = NSMenuItem(title: "按鼠标滚轮键呼出轮盘", action: #selector(toggleButton), keyEquivalent: "")
        middle.toolTip = "打开后，网页里按滚轮键开链接、画布里按住滚轮键拖动都不再起作用。按住 ⌘、⌥、⌃ 或 ⇧ 再按，会连同修饰键一起交给原来的应用。"
        middle.state = button.state == .ready ? .on : .off
        if button.state == .untrusted {
            middle.title = "鼠标滚轮键呼出要先授权辅助功能…"
            middle.action = #selector(askForAccess)
        } else if button.state == .failed {
            middle.title = "鼠标滚轮键没接上，先用 ⌥Tab"
            middle.state = .mixed
        }
        let title: String
        switch hotKey.state {
        case .off, .ready: title = "用 ⌥Tab 呼出轮盘"
        case .taken: title = "⌥Tab 被别的应用占着，轮盘先从上面这项打开"
        case .failed(let code): title = "⌥Tab 登记不上（\(code)），轮盘先从上面这项打开"
        }
        let key = NSMenuItem(title: title, action: #selector(toggleHotKey), keyEquivalent: "")
        key.state = !wanted ? .off : hotKey.state == .ready ? .on : .mixed // 开着但没登记上：半勾，点一下可以关掉不用
        [show, middle, key].forEach { $0.target = self }
        return [show, middle, key]
    }
    /// 授权变了、打开菜单时重看一次：撤掉授权后不留着失效的监听，给了就接上。
    func trustChanged() {
        if wantsButton, !button.live || !AXIsProcessTrusted() { button.set(true) }
    }
    // 主菜单里的「工具轮盘」：每次点开重新列
    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        menuItems().forEach(menu.addItem)
    }
    /// ⌥Tab 由系统级登记来接，按别的快捷键时不用翻这里。
    func menuHasKeyEquivalent(_ menu: NSMenu, for event: NSEvent, target: AutoreleasingUnsafeMutablePointer<AnyObject?>, action: UnsafeMutablePointer<Selector?>) -> Bool { false }
    @objc private func toggleButton() {
        UserDefaults.standard.set(wantsButton, forKey: Self.buttonOffKey)
        button.set(wantsButton)
    }
    @objc private func askForAccess() { askAccess() }
    @objc private func toggleHotKey() {
        UserDefaults.standard.set(wanted, forKey: Self.offKey)
        hotKey.set(wanted)
    }
    /// 从菜单栏点开时鼠标在屏幕最上面，圆盘放到这块屏幕中间。
    @objc private func openCentered() {
        let area = Self.screen(at: NSEvent.mouseLocation).visibleFrame
        open(at: NSPoint(x: area.midX, y: area.midY))
    }

    // MARK: 打开和收起

    private func toggle() { opened ? close() : open() }

    private static var mainTop: CGFloat { NSScreen.screens.first?.frame.maxY ?? 0 }
    private static func screen(at point: NSPoint) -> NSScreen {
        NSScreen.screens.first { NSMouseInRect(point, $0.frame, false) } ?? NSScreen.main ?? NSScreen.screens[0]
    }

    func open(at point: NSPoint? = nil) {
        mouse = point ?? NSEvent.mouseLocation
        let now = ProcessInfo.processInfo.systemUptime
        guard loader.state == .ready else {
            let down = loader.state == .failed
            asked = now
            if loader.needsReload(now: now) { load() }
            return say(down ? "没连上数码世界，正在重试…" : "数码世界还在准备，马上就好…")
        }
        asked = 0
        quiet?.invalidate()
        let front = NSWorkspace.shared.frontmostApplication, screen = Self.screen(at: mouse)
        target = front?.processIdentifier
        // 从菜单栏点开时位置是屏幕正中，不是用户指着的那条，不算指着飞书，免得收错
        feishu = point == nil && front?.bundleIdentifier == FrontRules.feishu && FrontApp.collector() != nil
        pointed = nil
        seq += 1
        if feishu, let target {
            let mine = seq
            FrontApp.message(pid: target, at: CGPoint(x: mouse.x, y: Self.mainTop - mouse.y)) { [weak self] row in if self?.seq == mine { self?.pointed = row } }
        }
        opened = true
        fading = false
        drawn = false
        shown = false
        pill.isHidden = true
        web.isHidden = false
        glass.clear()
        window.ignoresMouseEvents = false // 透明的地方也要接得到点击：点圆盘外面收起，不点穿到下面
        fadeTo(0, over: 0)
        window.setFrame(screen.frame, display: false)
        window.orderFrontRegardless()
        window.makeKey()
        window.makeFirstResponder(web)
        if monitor == nil {
            monitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .keyDown]) { [weak self] event in self?.probe(); return event }
        }
        let place = WheelRules.place(mouse: mouse, screen: screen.frame, visible: screen.visibleFrame), mine = seq
        tell(["type": "open", "seq": mine, "x": place.at.x, "y": place.at.y, "app": front?.localizedName ?? "", "accessibility": AXIsProcessTrusted(), "acts": true, "feishu": feishu, "glass": true, "tips": true, "still": !WheelGlass.slides,
              "area": ["left": place.area.left, "top": place.area.top, "right": place.area.right, "bottom": place.area.bottom]])
        // 等页面画好这一次再露出来，免得闪一下上次的样子；页面没回话也不能一直不出来
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self] in self?.reveal(mine) }
        // 过了 2 秒还没画好，铺满屏幕的就是一层看不见的挡板：收掉重来
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
            guard let self, self.opened, self.seq == mine, !self.drawn else { return }
            self.recover("没画出来")
        }
    }
    private func reveal(_ which: Int?) {
        guard opened, which == seq, !shown else { return }
        shown = true
        fadeTo(1, over: glass.isEmpty ? 0 : 0.16)
        // 出场：连玻璃带网页一起从 0.95 倍张开。网页自己缩放的话，和下面的玻璃对不齐
        guard WheelGlass.slides, !glass.isEmpty, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion, let layer = container.layer else { return }
        let from = WheelRules.zoom(0.95, about: glass.center, anchor: CGPoint(x: layer.bounds.width * layer.anchorPoint.x, y: layer.bounds.height * layer.anchorPoint.y))
        layer.add(WheelGlass.motion("transform", from: CATransform3DMakeAffineTransform(from), over: 0.24), forKey: "open")
    }
    /// 都走动画接口：直接改透明度压不住还没走完的那次淡出。
    private func fadeTo(_ alpha: CGFloat, over seconds: Double, then done: (() -> Void)? = nil) {
        NSAnimationContext.runAnimationGroup({ $0.duration = seconds; window.animator().alphaValue = alpha }, completionHandler: done)
    }

    /// fade：平常淡出；要马上把键盘还给原应用时（贴回、打开别的）直接收。
    func close(fade: Bool = true) {
        guard opened else { return }
        opened = false
        seq += 1
        alive?.invalidate(); alive = nil
        if let monitor { NSEvent.removeMonitor(monitor) }
        monitor = nil
        window.ignoresMouseEvents = true // 淡出的这一瞬间点下去的归下面的窗口
        fading = true
        let mine = seq
        if fade { fadeTo(0, over: 0.12) { [weak self] in if self?.seq == mine { self?.settle() } } } else { settle() }
    }
    /// 真的收掉。淡出还没走完就要出提示时先走这一步，不然淡出的收尾会把提示一起收走。
    private func settle() {
        guard fading else { return } // 淡出时又打开了
        fading = false
        window.orderOut(nil)
        glass.clear()
        tell(["type": "close"])
    }
    func windowDidResignKey(_ notification: Notification) { close() }

    /// 在鼠标旁边出一行小提示，过一会儿自己收，不挡别的操作：页面没就绪、收起以后办成没办成都用它说。
    /// 给了 go 的能点，点了去看；stay 的只数人在用电脑的时间，走开了就一直留着，回来还看得到（#258）。
    private func say(_ text: String, for seconds: Double = 2.5, stay: Bool = false, go: (() -> Void)? = nil) {
        settle()
        notice.stringValue = text
        pill.onClick = go.map { go in { [weak self] in
            self?.quiet?.invalidate()
            self?.window.orderOut(nil)
            go()
        } }
        pill.isHidden = false
        web.isHidden = true
        glass.clear()
        let area = Self.screen(at: mouse).visibleFrame, size = NSSize(width: min(max(240, notice.intrinsicContentSize.width + 28), area.width - 24).rounded(.up), height: 24)
        window.ignoresMouseEvents = go == nil
        window.setFrame(NSRect(origin: WheelRules.tip(mouse: mouse, size: size, visible: area), size: size), display: true)
        pill.frame = NSRect(origin: .zero, size: size)
        let line = notice.intrinsicContentSize.height // 文本框把字画在最上面，按一行的高度居中放
        notice.frame = NSRect(x: 0, y: ((size.height - line) / 2).rounded(), width: size.width, height: line)
        fadeTo(1, over: 0)
        window.orderFrontRegardless()
        window.invalidateCursorRects(for: pill)
        quiet?.invalidate()
        guard stay else {
            quiet = Timer.scheduledTimer(withTimeInterval: seconds, repeats: false) { [weak self] _ in self?.hush() }
            return
        }
        var seen = 0
        quiet = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            seen = WheelRules.seen(seen, idle: CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: CGEventType(rawValue: ~0)!))
            if seen >= WheelRules.tipStays { self?.hush() }
        }
    }
    private func hush() {
        quiet?.invalidate()
        guard !opened else { return }
        window.orderOut(nil)
    }

    /// 每次点击、按键都看一眼页面还应不应答；1 秒没回就收起并重载，不让整块屏幕跟着卡住。
    /// 不能再短：闲置久了页面进程会被系统挂起，叫醒要一点时间。
    private func probe() {
        guard opened, alive == nil else { return }
        let timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: false) { [weak self] _ in
            self?.alive = nil
            self?.recover("没有应答")
        }
        alive = timer
        // 页面活着但轮盘没了（网页出错会整块清空），一样是挡板
        web.evaluateJavaScript("!!document.querySelector('.tw')") { [weak self] there, _ in
            timer.invalidate()
            guard let self, self.alive === timer else { return }
            self.alive = nil
            if there as? Bool == false { self.recover("网页出错，轮盘没了") }
        }
    }
    /// 轮盘用不了了：收起、重新加载，并在鼠标旁说一声。
    private func recover(_ why: String) {
        NSLog("数码世界：轮盘页面%@，已收起并重新加载", why)
        close(fade: false)
        load()
        say("轮盘出了点问题，正在重新加载…")
    }

    private func tell(_ detail: [String: Any]) {
        guard loader.state == .ready else { return }
        web.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('dw-wheel',{detail}))", arguments: ["detail": detail], in: nil, in: .page) { _ in }
    }

    // MARK: 网页消息

    /// 贴回原应用，和剪贴板小窗同一套：放进剪贴板 → 收起 → 核对原应用仍在前台 → 发 ⌘V。没有辅助功能权限就只复制，轮盘留着给提示。
    private func pasteBack(_ put: Bool) -> [String: Any] {
        guard put else { return ["ok": false] }
        guard AXIsProcessTrusted(), let pid = target else { return ["ok": true, "pasted": false] }
        close(fade: false)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) {
            guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else { return }
            KeyPost.pasteToFrontmost()
        }
        return ["ok": true, "pasted": true]
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard clipboard.trusted(message), let body = message.body as? [String: Any], let action = body["action"] as? String else { return replyHandler(nil, "不认识的请求") }
        switch action {
        case "ready": pageReady(navigation: body["nav"] as? Int)
        case "shown":
            if body["seq"] as? Int == seq { drawn = true }
            reveal(body["seq"] as? Int)
        case "glass":
            guard opened, body["seq"] as? Int == seq else { break } // 上一次的形状不要
            guard let parts = WheelRules.glass(body["parts"]) else { return replyHandler(nil, "玻璃的形状不对") }
            glass.lay(parts)
        case "close": close()
        case "reload": if !opened { load() } // 网页发布了新版，趁收着的时候换上
        case "open":
            guard let page = body["page"] as? String, !page.isEmpty else { return replyHandler(nil, "没说打开哪一页") }
            close(fade: false)
            openPage(page, body["detail"] as? [String: Any])
        case "paste":
            guard opened, let text = body["text"] as? String, !text.isEmpty else { return replyHandler(["ok": false], nil) } // 已经收起：刚取消的不再贴
            return replyHandler(pasteBack(clipboard.putText(text)), nil)
        case "pasteClip":
            guard opened else { return replyHandler(["ok": false], nil) }
            return replyHandler(pasteBack(clipboard.putBack(id: (body["id"] as? NSNumber)?.int64Value ?? -1)), nil)
        case "clipboard":
            let got = clipboard.currentText(clicked: body["peek"] as? Bool != true)
            return replyHandler(["text": got.text ?? "", "reason": got.reason ?? ""], nil)
        case "link":
            guard let url = (body["url"] as? String).flatMap(ClipRules.link).flatMap({ URL(string: $0) }) else { return replyHandler(nil, "这个链接打不开") }
            close(fade: false)
            NSWorkspace.shared.open(url)
        case "diskslim":
            close(fade: false)
            NSWorkspace.shared.open(WheelRules.diskSlim(at: mouse, mainTop: NSScreen.screens.first?.frame.maxY ?? 0, clean: body["clean"] as? Bool == true))
        case "feishu": // 结果由一键收录自己在右上角说。不把它带到前台，飞书还得在最前面
            guard let app = FrontApp.collector() else { return replyHandler(nil, "一键收录没在运行，先打开它。") }
            guard opened, feishu else { return replyHandler(nil, "先指着飞书里要收的内容，再按滚轮键呼出轮盘。") }
            guard let pointed else { return replyHandler(nil, "没认出指着的是哪条，请重新呼出轮盘。") }
            let url = WheelRules.capture(at: mouse, mainTop: Self.mainTop, row: pointed), quiet = NSWorkspace.OpenConfiguration()
            quiet.activates = false
            quiet.addsToRecentItems = false
            close(fade: false)
            NSWorkspace.shared.open([url], withApplicationAt: app, configuration: quiet) { [weak self] _, error in
                if error != nil { DispatchQueue.main.async { if let self, !self.opened { self.say("没交给一键收录，请重试。") } } } // 又打开了就不盖掉轮盘
            }
        // 对眼前那个应用做的事（#240）。没办成的原因经 replyHandler 的第二个参数回去，网页照原话说
        case "say":
            if body["leave"] as? Bool == true { close(fade: false) }
            guard !opened else { return replyHandler(["shown": false], nil) } // 又打开了：写在轮盘的详情卡上
            guard let text = body["text"] as? String, !text.isEmpty else { break }
            mouse = NSEvent.mouseLocation
            let open = body["open"] as? [String: Any], page = open?["page"] as? String
            say(text, for: body["bad"] as? Bool == true ? 5 : 2.5, stay: body["stay"] as? Bool == true, go: page.map { page in { [weak self] in self?.openPage(page, open?["detail"] as? [String: Any]) } })
        case "page": return FrontApp.page(pid: target, done: replyHandler)
        case "press": return FrontApp.press(pid: target, mode: body["mode"] as? String ?? "", done: replyHandler)
        case "finder": return FrontApp.folder(done: replyHandler)
        case "text":
            guard let target else { return replyHandler(nil, "没认出原来的应用，请再试一次。") }
            return grab(target) { text, reason in text.map { replyHandler(["text": $0], nil) } ?? replyHandler(nil, reason ?? "没取到选中的文字。") }
        case "translate":
            close(fade: false)
            guard let target else { return replyHandler(nil, "没认出原来的应用，请再试一次。") }
            translate(target, mouse, body["replace"] as? Bool == true)
        case "pin":
            close(fade: false)
            pin(target)
        case "slip":
            close(fade: false)
            slip(mouse)
        default: return replyHandler(nil, "不认识的请求")
        }
        replyHandler(["ok": true], nil)
    }

    // MARK: 页面加载（写法同剪贴板小窗：服务可能比外壳晚起来，失败、超时、页面进程被杀都重载；只认当前这次加载）

    private func load() {
        timer?.invalidate()
        let n = loader.startLoad(now: ProcessInfo.processInfo.systemUptime)
        var url = URLComponents(url: home, resolvingAgainstBaseURL: false)!
        url.queryItems = [URLQueryItem(name: "nav", value: String(n))]
        url.fragment = "/wheel"
        web.load(URLRequest(url: url.url!))
        timer = Timer.scheduledTimer(withTimeInterval: loader.timeout + 0.1, repeats: false) { [weak self] _ in
            guard let self, self.loader.timedOut(navigation: n, now: ProcessInfo.processInfo.systemUptime) else { return }
            self.failed()
        }
    }
    private func pageReady(navigation n: Int?) {
        guard let n, loader.ready(navigation: n, currentId: nil).accepted else { return }
        timer?.invalidate()
        backoff = 5
        if ProcessInfo.processInfo.systemUptime - asked < 3 { open(at: mouse) }
    }
    private func failed() {
        let n = loader.navigation
        guard loader.failed(navigation: n) else { return }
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
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        close(fade: false)
        loader.terminated()
        load()
    }
    // 轮盘里只留本站
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, url.scheme != "about" else { return decisionHandler(.allow) }
        decisionHandler(url.host == home.host && url.port == home.port ? .allow : .cancel)
    }
}
