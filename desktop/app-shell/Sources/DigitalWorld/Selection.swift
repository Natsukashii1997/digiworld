// 划词：在别的应用里拖选或双击选中文字后，鼠标旁浮出数码世界小图标；点了才翻译（鼠标划过不查）。
// 取字只用辅助功能读选中文字，不碰剪贴板；每次取字有批次号，按下鼠标、关掉划词、切换应用、按键滚动都作废旧批次。PRD v2 第 1、2 节。
import AppKit
import ApplicationServices
import DigitalWorldCore

final class SelectionController {
    static let enabledKey = "selectionEnabled"
    let result: ResultPanel
    private var monitors: [Any] = []
    private var activation: NSObjectProtocol?
    private let generation = Generation()
    private var downPoint: NSPoint = .zero
    private var downPid: Int32?
    private var downChain: [AXToken] = []
    private var pending: (snapshot: Snapshot, editable: Bool)?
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
            if pid != self?.selfPid { self?.cancel() }
        }
    }

    func stop() {
        monitors.forEach(NSEvent.removeMonitor)
        monitors.removeAll()
        if let activation { NSWorkspace.shared.notificationCenter.removeObserver(activation) }
        activation = nil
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
        downPid = NSWorkspace.shared.frontmostApplication?.processIdentifier
        downChain = downPid.map { AXText.chain(at: downPoint, pid: $0) } ?? []
    }

    private func mouseUp(_ event: NSEvent) {
        let up = NSEvent.mouseLocation
        let upPid = NSWorkspace.shared.frontmostApplication?.processIdentifier
        guard Gesture.qualifies(distance: hypot(up.x - downPoint.x, up.y - downPoint.y), clickCount: event.clickCount,
                                downPid: downPid, upPid: upPid, selfPid: selfPid, enabled: enabled, trusted: AXIsProcessTrusted()),
              let pid = upPid else { return }
        let ticket = generation.next()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { [weak self] in self?.capture(ticket: ticket, pid: pid, at: up, retry: true) }
    }

    private func capture(ticket: Int, pid: Int32, at point: NSPoint, retry: Bool) {
        guard generation.isCurrent(ticket), enabled, NSWorkspace.shared.frontmostApplication?.processIdentifier == pid else { return }
        guard let snapshot = AXText.snapshot(pid: pid) else {
            // Chromium / Electron 系应用第一次读不到：打开辅助功能树后再读一次
            if retry, AXText.enableManualAccessibility(pid: pid) {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in self?.capture(ticket: ticket, pid: pid, at: point, retry: false) }
            }
            return
        }
        // 鼠标按下处得在焦点元素里，否则是拖窗口、拖滚动条时残留的旧选区
        guard Gesture.pointerInside(chain: downChain, focused: snapshot.element, same: AXToken.same) else { return }
        let trimmed = snapshot.text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, snapshot.text.count <= 5000 else { return }
        pending = (snapshot, AXText.editable(snapshot.element.element))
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
        result.show(text: pending.snapshot.text, replaceTarget: pending.editable ? pending.snapshot : nil, near: origin)
    }
}
