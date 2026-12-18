// 划词：在别的应用里拖选或双击选中文字后，鼠标旁浮出数码世界小图标；点了才翻译（鼠标划过不查）。
// 取字先用辅助功能读选中文字（不碰剪贴板）；先核对按下处和焦点元素的关系、选区确实变了，再读文字。
// 辅助功能只当加分项，不当门槛（#193）：辅助功能说不清（微信、飞书等），或说没选中但按下时是文字光标，照样浮出图标，
// 点了图标才对原应用发一次 ⌘C 取字，取完按所有权还原剪贴板。原应用按鼠标所在的窗口认，点在后台窗口上直接拖选也算。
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
    private var hideTimer: Timer?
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
        downPid = AXText.pidUnderPointer(downPoint, excluding: selfPid) ?? NSWorkspace.shared.frontmostApplication?.processIdentifier
        downChain = downPid.map { AXText.chain(at: downPoint, pid: $0) } ?? []
        downWindow = downPid.flatMap { AXText.windowFrame(pid: $0) }
        // 按下那一刻焦点元素的选区位置（只读位置，不读文字），抬起后没变就是拖了别的东西
        downSelection = downPid.flatMap { pid in
            AXText.focused(pid: pid).flatMap { el in AXText.range(el).map { (AXToken(element: el), $0) } }
        }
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

    private func capture(ticket: Int, pid: Int32, at point: NSPoint, retry: Bool, waits: Int = 4) {
        guard generation.isCurrent(ticket), enabled else { return }
        guard NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else {
            // 刚点激活的应用可能还没切到前台：最多再等 0.4 秒
            guard waits > 0 else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in self?.capture(ticket: ticket, pid: pid, at: point, retry: retry, waits: waits - 1) }
            return
        }
        let canEnable = retry && AXText.manual.shouldTry(pid: pid, chromiumLike: AXText.chromiumLike(pid: pid))
        let outcome = Capture.decide(pid: pid, focused: AXText.focused(pid: pid).map(AXToken.init), chain: downChain,
                                     down: downSelection, doubleClick: downClicks >= 2, canEnable: canEnable,
                                     readRange: { AXText.range($0.element) }, readText: { AXText.selectedText($0.element) },
                                     same: AXToken.same)
        let touchedControl = Gesture.touchesControl(chain: downChain, focused: nil, same: AXToken.same)
        if Gesture.textCursorRescues(outcome, textCursor: downTextCursor, touchedControl: touchedControl) { return offerCopy(pid: pid, at: point) }
        switch outcome {
        case .nothing: return
        case .unknown:
            offerCopy(pid: pid, at: point)
        case .enableAndRetry:
            // Chromium / Electron 系应用第一次读不到：打开辅助功能树，按原按下坐标重新命中后再读一次；打不开（飞书报不支持）就走拷贝兜底
            guard AXText.enableManualAccessibility(pid: pid) else { return offerCopy(pid: pid, at: point) }
            let down = downPoint
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in
                guard let self, self.generation.isCurrent(ticket) else { return }
                self.downChain = AXText.chain(at: down, pid: pid)
                self.downSelection = nil // 打开前读到的位置不可靠
                self.capture(ticket: ticket, pid: pid, at: point, retry: false)
            }
        case let .found(snapshot):
            // 读不到选区位置的只给看译文，不给替换（同一输入框里两处相同文字分不出来）
            pending = .read(snapshot, editable: snapshot.range != nil && AXText.editable(snapshot.element.element))
            showIcon(at: point)
        }
    }

    /// 辅助功能说不清：拖的不是窗口就浮出图标，先不读任何东西，点了才拷贝。
    private func offerCopy(pid: Int32, at point: NSPoint) {
        guard !Gesture.windowMoved(down: downWindow, up: AXText.windowFrame(pid: pid)) else { return }
        pending = .copy(pid: pid)
        showIcon(at: point)
    }

    private func makeIcon() -> NSPanel {
        let panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 30, height: 30),
                            styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
        panel.level = .popUpMenu
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        let button = NSButton(frame: panel.contentRect(forFrameRect: panel.frame))
        button.image = NSImage(systemSymbolName: "character.bubble", accessibilityDescription: "翻译")
        button.bezelStyle = .circular
        button.toolTip = "数码世界 · 翻译"
        button.target = self
        button.action = #selector(iconClicked)
        panel.contentView = button
        return panel
    }

    private func showIcon(at point: NSPoint) {
        let screen = NSScreen.screens.first { $0.frame.contains(point) }?.visibleFrame ?? NSScreen.main?.visibleFrame ?? .zero
        let x = min(max(point.x + 8, screen.minX + 4), screen.maxX - 34)
        let y = min(max(point.y - 38, screen.minY + 4), screen.maxY - 34)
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
