// 划词：在别的应用里拖选或双击选中文字后，鼠标旁浮出数码世界小图标；点了才翻译（鼠标划过不查）。
// 取字用 SelectedTextKit（先辅助功能，读不到再走菜单「拷贝」，剪贴板会还原）。PRD v2 第 1、2 节。
import AppKit
import ApplicationServices
import SelectedTextKit

final class SelectionController {
    static let enabledKey = "selectionEnabled"
    let result: ResultPanel
    private var monitors: [Any] = []
    private var downPoint: NSPoint = .zero
    private var pending: (text: String, editable: Bool)?
    private var hideTimer: Timer?
    private lazy var icon: NSPanel = makeIcon()

    init(result: ResultPanel) { self.result = result }

    var enabled: Bool {
        get { UserDefaults.standard.object(forKey: Self.enabledKey) as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: Self.enabledKey); newValue ? start() : stop() }
    }

    func start() {
        guard monitors.isEmpty, enabled else { return }
        if let m = NSEvent.addGlobalMonitorForEvents(matching: .leftMouseDown, handler: { [weak self] e in self?.mouseDown(e) }) { monitors.append(m) }
        if let m = NSEvent.addGlobalMonitorForEvents(matching: .leftMouseUp, handler: { [weak self] e in self?.mouseUp(e) }) { monitors.append(m) }
        if let m = NSEvent.addGlobalMonitorForEvents(matching: [.keyDown, .scrollWheel], handler: { [weak self] _ in self?.hideIcon() }) { monitors.append(m) }
    }

    func stop() {
        monitors.forEach(NSEvent.removeMonitor)
        monitors.removeAll()
        hideIcon()
    }

    private func mouseDown(_ event: NSEvent) {
        downPoint = NSEvent.mouseLocation
        if !icon.frame.contains(downPoint) { hideIcon() }
        if result.isVisible, !result.frame.contains(downPoint) { result.hide() }
    }

    private func mouseUp(_ event: NSEvent) {
        let up = NSEvent.mouseLocation
        let dragged = hypot(up.x - downPoint.x, up.y - downPoint.y) > 6
        guard dragged || event.clickCount >= 2, AXIsProcessTrusted() else { return }
        guard NSWorkspace.shared.frontmostApplication?.processIdentifier != ProcessInfo.processInfo.processIdentifier else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in self?.capture(at: up) }
    }

    private func capture(at point: NSPoint) {
        Task { @MainActor in
            let text = (try? await SelectedTextManager.shared.getSelectedText(strategies: [.accessibility, .menuAction]))?
                .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            guard !text.isEmpty, text.count <= 5000 else { return }
            self.pending = (text, Self.focusedIsEditable())
            self.showIcon(at: point)
        }
    }

    /// 当前焦点是不是能写的输入框：看辅助功能角色，或值能不能改。只有这时结果小窗才给「替换」。
    static func focusedIsEditable() -> Bool {
        let system = AXUIElementCreateSystemWide()
        var focused: CFTypeRef?
        guard AXUIElementCopyAttributeValue(system, kAXFocusedUIElementAttribute as CFString, &focused) == .success,
              let value = focused, CFGetTypeID(value) == AXUIElementGetTypeID() else { return false }
        let element = value as! AXUIElement
        var role: CFTypeRef?
        AXUIElementCopyAttributeValue(element, kAXRoleAttribute as CFString, &role)
        if let role = role as? String, ["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField"].contains(role) { return true }
        var settable: DarwinBoolean = false
        return AXUIElementIsAttributeSettable(element, kAXValueAttribute as CFString, &settable) == .success && settable.boolValue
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
        icon.setFrameOrigin(NSPoint(x: point.x + 8, y: point.y - 38))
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
        hideIcon()
        result.show(text: pending.text, canReplace: pending.editable, near: origin)
    }
}
