// 划词：在别的应用里拖选或双击选中文字后，鼠标旁浮出数码世界小图标；点了才翻译（鼠标划过不查）。
// 取字先用辅助功能读选中文字（不碰剪贴板）；先核对按下处和焦点元素的关系、选区确实变了，再读文字。
// 辅助功能只当加分项，不当门槛（#193）：辅助功能说不清（微信、飞书等）或说没选中时，按下那一刻是文字光标（I 形）才浮出图标，
// 点按钮、连点、拖滑块或文件不浮出（#211）；点了图标才对原应用发一次 ⌘C 取字，取完按所有权还原剪贴板。原应用按鼠标所在的窗口认，点在后台窗口上直接拖选也算。
// 每次取字有批次号，按下鼠标、关掉划词、切换应用、按键滚动都作废旧批次。PRD v2 第 1、2 节。
import AppKit
import ApplicationServices
import DigitalWorldCore

final class SelectionController {
    static let enabledKey = "selectionEnabled"
    let result: ResultPanel
    private var monitors: [Any] = []
    private var activation: NSObjectProtocol?
    private var termination: NSObjectProtocol?
    private var downClicks = 1
    private let generation = Generation()
    private var downPoint: NSPoint = .zero
    private var downPid: Int32?
    private var downChain: [(token: AXToken, role: String?)] = []
    private var downSelection: (element: AXToken, range: NSRange)?
    private enum Pending { case read(Snapshot, editable: Bool), copy(pid: Int32) }
    private var pending: Pending?
    private var downWindow: CGRect?
    private var downTextCursor = false
    private var downMarker: (element: AXToken, marker: CFTypeRef)?
    private var downFront: Int32?
    private var downTime = 0.0
    private var activated: (pid: Int32, time: Double)?
    private var hideTimer: Timer?
    private lazy var eggView: FloatingEggButton = {
        let view = FloatingEggButton(frame: NSRect(x: 0, y: 0, width: 38, height: 38))
        view.onClick = { [weak self] in self?.iconClicked() }
        return view
    }()
    private lazy var icon: NSPanel = makeIcon()
    private let selfPid = ProcessInfo.processInfo.processIdentifier

    init(result: ResultPanel) { self.result = result }

    var enabled: Bool {
        get { UserDefaults.standard.object(forKey: Self.enabledKey) as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: Self.enabledKey); newValue ? start() : stop() }
    }

    func start() {
        guard monitors.isEmpty, enabled else { return }
        if let m = NSEvent.addGlobalMonitorForEvents(matching: .leftMouseDown, handler: { [weak self] e in self?.mouseDown(e) }) { monitors.append(m) }
        if let m = NSEvent.addGlobalMonitorForEvents(matching: .leftMouseUp, handler: { [weak self] e in self?.mouseUp(e) }) { monitors.append(m) }
        if let m = NSEvent.addGlobalMonitorForEvents(matching: [.keyDown, .scrollWheel], handler: { [weak self] _ in self?.cancel() }) { monitors.append(m) }
        activation = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { [weak self] note in
            let pid = (note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication)?.processIdentifier
            if let pid { self?.activated = (pid, ProcessInfo.processInfo.systemUptime) }
            // 点在后台窗口上直接拖选会激活那个应用：正在跟踪的就是它，不作废
            if pid != self?.selfPid, pid != self?.downPid { self?.cancel() }
        }
        termination = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didTerminateApplicationNotification, object: nil, queue: .main) { note in
            if let pid = (note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication)?.processIdentifier { AXText.forget(pid: pid) }
        }
    }

    func stop() {
        monitors.forEach(NSEvent.removeMonitor)
        monitors.removeAll()
        for observer in [activation, termination].compactMap({ $0 }) { NSWorkspace.shared.notificationCenter.removeObserver(observer) }
        activation = nil
        termination = nil
        AXText.manual.reset() // 关着时收不到进程退出通知，进程号可能被复用
        cancel()
    }

    /// 作废正在进行的取字并收起图标。
    private func cancel() {
        generation.invalidate()
        pending = nil
        hideIcon()
    }

    private func mouseDown(_ event: NSEvent) {
        downPoint = NSEvent.mouseLocation
        guard !icon.frame.contains(downPoint) else { return }
        cancel()
        if result.isVisible, !result.frame.contains(downPoint) { result.hide() }
        downTextCursor = AXText.textCursorShown()
        downFront = NSWorkspace.shared.frontmostApplication?.processIdentifier
        downTime = event.timestamp
        downPid = AXText.pidUnderPointer(downPoint, excluding: selfPid) ?? NSWorkspace.shared.frontmostApplication?.processIdentifier
        downChain = downPid.map { AXText.chain(at: downPoint, pid: $0) } ?? []
        downWindow = downPid.flatMap { AXText.windowFrame(pid: $0) }
        // 按下那一刻焦点元素的选区位置或标记（不读文字），抬起后没变就是拖了别的东西
        let focused = downPid.flatMap { AXText.focused(pid: $0) }
        downSelection = focused.flatMap { el in AXText.range(el).map { (AXToken(element: el), $0) } }
        downMarker = downSelection == nil ? focused.flatMap { el in AXText.selectionMarker(el).map { (AXToken(element: el), $0) } } : nil
    }

    private func mouseUp(_ event: NSEvent) {
        let up = NSEvent.mouseLocation
        // 抬起时前台就是按下处的应用，或者抬起处还在它的窗口上（刚点激活、前台还没切过来）
        let front = NSWorkspace.shared.frontmostApplication?.processIdentifier
        let upPid = front == downPid ? front : AXText.pidUnderPointer(up, excluding: selfPid)
        guard Gesture.qualifies(distance: hypot(up.x - downPoint.x, up.y - downPoint.y), clickCount: event.clickCount,
                                downPid: downPid, upPid: upPid, selfPid: selfPid, enabled: enabled, trusted: AXIsProcessTrusted(),
                                extend: event.modifierFlags.contains(.shift)),
              let pid = upPid else { return }
        downClicks = event.clickCount
        let ticket = generation.next()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { [weak self] in self?.capture(ticket: ticket, pid: pid, at: up, retry: true) }
    }

    private func capture(ticket: Int, pid: Int32, at point: NSPoint, retry: Bool, waits: Int = 4, recheck: Bool = true) {
        guard generation.isCurrent(ticket), enabled else { return }
        guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else {
            // 刚点激活的应用可能还没切到前台：最多再等 0.4 秒
            guard waits > 0 else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in self?.capture(ticket: ticket, pid: pid, at: point, retry: retry, waits: waits - 1, recheck: recheck) }
            return
        }
        let canEnable = retry && AXText.manual.shouldTry(pid: pid, chromiumLike: AXText.chromiumLike(pid: pid))
        let background = Gesture.wasInBackground(pid: pid, frontAtDown: downFront, downTime: downTime, activated: activated)
        let textCursor = Gesture.onText(atDown: downTextCursor, wasInBackground: background, now: AXText.textCursorShown)
        // Chromium 系应用的命中测试先给上一次的旧结果，按下那一刻问到的可能是别处：抬起后按原坐标再问一次（#214）
        if AXText.chromiumLike(pid: pid) { downChain = AXText.chain(at: downPoint, pid: pid) }
        let target = AXText.target(pid: pid, chain: downChain)
        let outcome = Capture.decide(pid: pid, focused: target, chain: downChain,
                                     down: downSelection, doubleClick: downClicks >= 2, textCursor: textCursor, canEnable: canEnable,
                                     isField: { AXText.isField($0.element) }, near: { [downPoint] in AXText.near(downPoint, $0.element) },
                                     markerChanged: { [downMarker] in Self.markerChanged(from: downMarker, now: $0) },
                                     readRange: { AXText.range($0.element) }, readText: { AXText.selectedText($0.element) },
                                     same: AXToken.same)
        // 光标在输入框里却说不清：Chromium 系应用忙时命中和选区都报得慢，隔 0.2 秒再看一次，还说不清才走拷贝（#214）
        if recheck, case .unknown = outcome, AXText.chromiumLike(pid: pid), target.map({ AXText.isField($0.element) }) == true {
            return lookAgain(ticket: ticket, pid: pid, at: point, retry: retry)
        }
        let touchedControl = Gesture.touchesControl(chain: downChain, focused: nil, same: AXToken.same)
        if Gesture.offersCopy(outcome, textCursor: textCursor, touchedControl: touchedControl) { return offerCopy(pid: pid, at: point) }
        switch outcome {
        case .nothing, .unknown: return
        case .emptyField:
            // 有的应用选区报得慢，隔 0.2 秒再看一次；还是空的就是没划到词
            if recheck { lookAgain(ticket: ticket, pid: pid, at: point, retry: retry) }
        case .enableAndRetry:
            // Chromium / Electron 系应用第一次读不到：打开辅助功能树，按原按下坐标重新命中后再读一次；打不开（飞书报不支持）就走拷贝兜底
            guard AXText.enableManualAccessibility(pid: pid) else {
                if Gesture.offersCopy(Capture.Outcome<AXToken>.unknown, textCursor: textCursor, touchedControl: touchedControl) { offerCopy(pid: pid, at: point) }
                return
            }
            let down = downPoint
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in
                guard let self, self.generation.isCurrent(ticket) else { return }
                self.downChain = AXText.chain(at: down, pid: pid)
                self.downSelection = nil // 打开前读到的位置不可靠
                self.downMarker = nil
                self.capture(ticket: ticket, pid: pid, at: point, retry: false)
            }
        case let .found(snapshot):
            // 读不到选区位置的只给看译文，不给替换（同一输入框里两处相同文字分不出来）
            let editable = snapshot.range != nil && AXText.editable(snapshot.element.element)
            pending = .read(snapshot, editable: editable)
            showIcon(at: point, editable: editable)
        }
    }

    // MARK: 工具轮盘来取字（#240）：不靠划词手势，直接问原应用现在选中了什么

    enum Grabbed { case read(Snapshot, editable: Bool), copied(String, notice: String?), failed(String) }

    /// 存选中的文字：给文字，或者没取到的原因。
    func grab(pid: Int32, done: @escaping (_ text: String?, _ reason: String?) -> Void) {
        take(pid: pid) { got in
            switch got {
            case let .read(snapshot, _): done(snapshot.text, nil)
            case let .copied(text, _): done(text, nil)
            case let .failed(reason): done(nil, reason)
            }
        }
    }
    /// 翻译选中的字；replace 为真时译完直接换上去，认不准原输入框的只给译文并说明。
    func translate(pid: Int32, near point: NSPoint, replace: Bool) {
        cancel()
        take(pid: pid) { [result] got in
            let cannot = "没直接换上去：认不准选中的字在哪个输入框，点「复制」后自己粘贴。"
            switch got {
            case let .read(snapshot, editable):
                guard snapshot.text.count <= 5000 else { return result.showMessage("选中的文字太长（超过 5000 字），没翻译。", near: point) }
                result.show(text: snapshot.text, replaceTarget: editable ? snapshot : nil, near: point, notice: replace && !editable ? cannot : nil, replaceWhenDone: replace && editable)
            case let .copied(text, notice):
                guard text.count <= 5000 else { return result.showMessage("选中的文字太长（超过 5000 字），没翻译。", near: point) }
                result.show(text: text, replaceTarget: nil, near: point, notice: notice ?? (replace ? cannot : nil))
            case let .failed(reason): result.showMessage(reason, near: point)
            }
        }
    }

    /// 轮盘刚收起，键盘回到原应用要一小会儿：每 0.1 秒看一次，最多 8 次。然后先用辅助功能读，读不到再请原应用拷贝一次（会还原剪贴板）。
    private func take(pid: Int32, tries: Int = 8, enable: Bool = true, done: @escaping (Grabbed) -> Void) {
        let later = { (wait: Double, tries: Int, enable: Bool) in
            DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in self?.take(pid: pid, tries: tries, enable: enable, done: done) }
        }
        guard AXIsProcessTrusted() else { return done(.failed("要先授权辅助功能，才读得到选中的文字。")) }
        guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid, !AXText.keyboardElsewhere(pid: pid) else {
            return tries > 0 ? later(0.1, tries - 1, enable) : done(.failed("键盘焦点没回到原来的应用，没取到字，请再试一次。"))
        }
        if let focused = AXText.focused(pid: pid), let text = AXText.selectedText(focused), !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            let snapshot = Snapshot(pid: pid, element: AXToken(element: focused), range: AXText.range(focused), text: text)
            return done(.read(snapshot, editable: snapshot.range != nil && AXText.editable(focused)))
        }
        // Chromium / Electron 系应用第一次读不到：打开辅助功能树再读一次（同划词）
        if enable, AXText.manual.shouldTry(pid: pid, chromiumLike: AXText.chromiumLike(pid: pid)), AXText.enableManualAccessibility(pid: pid) { return later(0.25, tries, false) }
        result.copySelection(pid: pid) { text, notice in done(text.map { .copied($0, notice: notice) } ?? .failed(notice ?? "没取到选中的文字。")) }
    }

    private func lookAgain(ticket: Int, pid: Int32, at point: NSPoint, retry: Bool) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self] in self?.capture(ticket: ticket, pid: pid, at: point, retry: retry, recheck: false) }
    }

    private static func markerChanged(from down: (element: AXToken, marker: CFTypeRef)?, now element: AXToken) -> Bool? {
        guard let down, AXToken.same(down.element, element), let marker = AXText.selectionMarker(element.element) else { return nil }
        return !CFEqual(down.marker, marker)
    }

    /// 辅助功能没读到、但按在文字上：拖的不是窗口就浮出图标，先不读任何东西，点了才拷贝。
    private func offerCopy(pid: Int32, at point: NSPoint) {
        guard !Gesture.windowMoved(down: downWindow, up: AXText.windowFrame(pid: pid)) else { return }
        pending = .copy(pid: pid)
        showIcon(at: point, editable: false)
    }

    private func makeIcon() -> NSPanel {
        let panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 38, height: 38),
                            styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
        panel.level = .popUpMenu
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.contentView = eggView
        return panel
    }

    private func showIcon(at point: NSPoint, editable: Bool) {
        let screen = NSScreen.screens.first { $0.frame.contains(point) }?.visibleFrame ?? NSScreen.main?.visibleFrame ?? .zero
        let x = min(max(point.x + 6, screen.minX + 4), screen.maxX - 42)
        let y = min(max(point.y - 42, screen.minY + 4), screen.maxY - 42)
        eggView.editable = editable
        eggView.resetInteraction()
        icon.setFrameOrigin(NSPoint(x: x, y: y))
        icon.orderFrontRegardless()
        hideTimer?.invalidate()
        hideTimer = Timer.scheduledTimer(withTimeInterval: 6, repeats: false) { [weak self] _ in self?.hideIcon() }
    }

    func hideIcon() {
        hideTimer?.invalidate()
        if icon.isVisible { icon.orderOut(nil) }
    }

    @objc private func iconClicked() {
        guard let pending else { return }
        let origin = icon.frame.origin
        self.pending = nil
        hideIcon()
        switch pending {
        case let .read(snapshot, editable):
            result.show(text: snapshot.text, replaceTarget: editable ? snapshot : nil, near: origin)
        case let .copy(pid):
            // 原应用仍在前台、选区还在（图标是不抢焦点的面板），这时才拷贝
            guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else { return }
            result.translateByCopy(pid: pid, near: origin)
        }
    }
}

/// 划词浮出小图标（2026-12-22 定稿方案 B · v2 精修）：30×30 奶油白圆角像素数码蛋微章；
/// 悬停亮起 1.5px 橙紫青渐变流光细边（只给视觉反馈，不触发翻译）；可替换场景右上角亮青色微标。
private final class FloatingEggButton: NSView {
    var onClick: (() -> Void)?
    var editable = false { didSet { needsDisplay = true } }
    private var hovered = false { didSet { if oldValue != hovered { needsDisplay = true } } }
    private var pressed = false { didSet { if oldValue != pressed { needsDisplay = true } } }
    private var tracker: NSTrackingArea?

    override var isFlipped: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        toolTip = "数码世界 · 翻译"
        setAccessibilityElement(true)
        setAccessibilityRole(.button)
        setAccessibilityLabel("数码世界 · 翻译")
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    func resetInteraction() {
        hovered = false
        pressed = false
        needsDisplay = true
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let tracker { removeTrackingArea(tracker) }
        let area = NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self, userInfo: nil)
        addTrackingArea(area)
        tracker = area
    }

    override func mouseEntered(with event: NSEvent) { hovered = true }
    override func mouseExited(with event: NSEvent) { hovered = false; pressed = false }
    override func mouseDown(with event: NSEvent) { pressed = true }
    override func mouseUp(with event: NSEvent) {
        let inside = bounds.contains(convert(event.locationInWindow, from: nil))
        pressed = false
        if inside { onClick?() }
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }
        ctx.clear(bounds)
        let yOffset: CGFloat = pressed ? 5.0 : (hovered ? 2.5 : 4.0)
        let card = CGRect(x: 4.0, y: yOffset, width: 30.0, height: 30.0)
        let outerPath = CGPath(roundedRect: card, cornerWidth: 9, cornerHeight: 9, transform: nil)
        let innerCard = card.insetBy(dx: 1.5, dy: 1.5)
        let innerPath = CGPath(roundedRect: innerCard, cornerWidth: 7.5, cornerHeight: 7.5, transform: nil)
        let cs = CGColorSpaceCreateDeviceRGB()

        // 柔和浮层投影（悬停泛微紫橙光晕）
        ctx.saveGState()
        let shadowColor = hovered
            ? CGColor(colorSpace: cs, components: [0.58, 0.49, 1.0, 0.34])!
            : CGColor(colorSpace: cs, components: [0.08, 0.11, 0.18, 0.20])!
        ctx.setShadow(offset: CGSize(width: 0, height: hovered ? -3.5 : -2.5), blur: hovered ? 8 : 6, color: shadowColor)
        ctx.addPath(outerPath)
        ctx.setFillColor(CGColor(colorSpace: cs, components: [1, 1, 1, 1])!)
        ctx.fillPath()
        ctx.restoreGState()

        // 1.5px 边框：常态冷银蓝，悬停橙→紫→青流光渐变
        ctx.saveGState()
        ctx.addPath(outerPath)
        ctx.clip()
        if hovered {
            let rimColors = [
                CGColor(colorSpace: cs, components: [1.0, 0.604, 0.235, 1])!,
                CGColor(colorSpace: cs, components: [0.608, 0.510, 1.0, 1])!,
                CGColor(colorSpace: cs, components: [0.173, 0.776, 0.925, 1])!,
            ] as CFArray
            if let grad = CGGradient(colorsSpace: cs, colors: rimColors, locations: [0, 0.5, 1]) {
                ctx.drawLinearGradient(grad, start: CGPoint(x: card.minX, y: card.minY), end: CGPoint(x: card.maxX, y: card.maxY), options: [])
            }
        } else {
            ctx.setFillColor(CGColor(colorSpace: cs, components: [0.827, 0.863, 0.922, 1])!)
            ctx.fill(card)
        }
        ctx.restoreGState()

        // 奶油白内底（#FFFFFF → #FFFBF4）
        ctx.saveGState()
        ctx.addPath(innerPath)
        ctx.clip()
        let fillColors = [
            CGColor(colorSpace: cs, components: [1.0, 1.0, 1.0, 1])!,
            CGColor(colorSpace: cs, components: [1.0, 0.984, 0.957, 1])!,
        ] as CFArray
        if let grad = CGGradient(colorsSpace: cs, colors: fillColors, locations: [0, 1]) {
            ctx.drawLinearGradient(grad, start: CGPoint(x: innerCard.midX, y: innerCard.minY), end: CGPoint(x: innerCard.midX, y: innerCard.maxY), options: [])
        }
        ctx.restoreGState()

        // 原生像素数码蛋（12×14，居中绘制）
        drawPixelEgg(in: ctx, center: CGPoint(x: card.midX, y: card.midY), colorSpace: cs)

        // 可替换场景：右上角 8×8 数码青微标 + 白色细描边
        if editable {
            let dot = CGRect(x: card.maxX - 5.5, y: card.minY - 2.5, width: 8, height: 8)
            let dotPath = CGPath(roundedRect: dot, cornerWidth: 2.5, cornerHeight: 2.5, transform: nil)
            ctx.saveGState()
            ctx.addPath(dotPath)
            ctx.setFillColor(CGColor(colorSpace: cs, components: [0.071, 0.639, 0.769, 1])!)
            ctx.fillPath()
            ctx.addPath(dotPath)
            ctx.setStrokeColor(CGColor(colorSpace: cs, components: [1, 1, 1, 1])!)
            ctx.setLineWidth(1.5)
            ctx.strokePath()
            ctx.restoreGState()
        }
    }

    private func drawPixelEgg(in ctx: CGContext, center: CGPoint, colorSpace cs: CGColorSpace) {
        let rows = [
            "....XXXX....",
            "..XXOOOOXX..",
            ".XOHOOOOOOX.",
            ".XHOOSSOOOX.",
            "XOOOSSSSOOOX",
            "XOOOOSSOOOOX",
            "XOSOOOOOOSOX",
            "XOSSOOOOSSOX",
            "XOOOOOOOOOOX",
            "XOOOSSSOOOOX",
            ".XOOSSSSOOX.",
            ".XOOOOOOOOX.",
            "..XXOOOOXX..",
            "....XXXX....",
        ]
        let unit: CGFloat = 1.15
        let ox = floor((center.x - CGFloat(12) * unit / 2) * 2) / 2
        let oy = floor((center.y - CGFloat(14) * unit / 2) * 2) / 2
        let palette: [Character: CGColor] = [
            "X": CGColor(colorSpace: cs, components: [0.078, 0.110, 0.180, 1])!,
            "O": CGColor(colorSpace: cs, components: [1.0, 0.984, 0.941, 1])!,
            "H": CGColor(colorSpace: cs, components: [1.0, 1.0, 1.0, 1])!,
            "S": CGColor(colorSpace: cs, components: [1.0, 0.541, 0.141, 1])!,
        ]
        ctx.saveGState()
        ctx.setShouldAntialias(false)
        for (r, line) in rows.enumerated() {
            for (c, ch) in line.enumerated() {
                guard let color = palette[ch] else { continue }
                ctx.setFillColor(color)
                ctx.fill(CGRect(x: ox + CGFloat(c) * unit, y: oy + CGFloat(r) * unit, width: unit, height: unit))
            }
        }
        ctx.restoreGState()
    }
}
