// 用系统辅助功能（AX）读写别的应用里的选中文字：不经剪贴板取字，替换优先直接写回。
// Chromium / Electron 系应用（Chrome、飞书等）默认不建辅助功能树，读不到时打开它的 AXManualAccessibility 再读一次。
import AppKit
import ApplicationServices
import DigitalWorldCore

/// AXUIElement 本身不能比较，按 CFEqual 判是不是同一个元素。
struct AXToken {
    let element: AXUIElement
    static func same(_ a: AXToken, _ b: AXToken) -> Bool { CFEqual(a.element, b.element) }
}

typealias Snapshot = SelectionSnapshot<AXToken>

enum AXText {
    static let textRoles: Set<String> = ["AXTextField", "AXTextArea", "AXComboBox", "AXSearchField"]

    static func value(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
        var out: CFTypeRef?
        return AXUIElementCopyAttributeValue(element, name as CFString, &out) == .success ? out : nil
    }

    static func settable(_ element: AXUIElement, _ name: String) -> Bool {
        var flag: DarwinBoolean = false
        return AXUIElementIsAttributeSettable(element, name as CFString, &flag) == .success && flag.boolValue
    }

    static func focused(pid: Int32) -> AXUIElement? {
        guard let ref = value(AXUIElementCreateApplication(pid), kAXFocusedUIElementAttribute),
              CFGetTypeID(ref) == AXUIElementGetTypeID() else { return nil }
        return (ref as! AXUIElement)
    }

    static func range(_ element: AXUIElement) -> NSRange? {
        guard let ref = value(element, kAXSelectedTextRangeAttribute), CFGetTypeID(ref) == AXValueGetTypeID() else { return nil }
        var cf = CFRange()
        guard AXValueGetValue(ref as! AXValue, .cfRange, &cf) else { return nil }
        return NSRange(location: cf.location, length: cf.length)
    }

    /// 当前选区快照：焦点元素、选区范围、未裁剪的原文。读不到选中文字返回 nil。
    static func snapshot(pid: Int32) -> Snapshot? {
        guard let element = focused(pid: pid), let text = value(element, kAXSelectedTextAttribute) as? String, !text.isEmpty else { return nil }
        return Snapshot(pid: pid, element: AXToken(element: element), range: range(element), text: text)
    }

    /// 能不能替换：选中文字能直接写，或是文字输入类角色且值可写（排除只读文本框、滚动条之类）。
    static func editable(_ element: AXUIElement) -> Bool {
        if settable(element, kAXSelectedTextAttribute) { return true }
        guard let role = value(element, kAXRoleAttribute) as? String, textRoles.contains(role) else { return false }
        return settable(element, kAXValueAttribute)
    }

    /// 鼠标按下处的元素及其父元素（最多 12 层）。
    static func chain(at point: NSPoint, pid: Int32) -> [AXToken] {
        guard let screen = NSScreen.screens.first else { return [] }
        let y = screen.frame.maxY - point.y // AX 用左上角为原点的坐标
        var hit: AXUIElement?
        guard AXUIElementCopyElementAtPosition(AXUIElementCreateApplication(pid), Float(point.x), Float(y), &hit) == .success,
              var current = hit else { return [] }
        var out = [AXToken(element: current)]
        for _ in 0..<12 {
            guard let parent = value(current, kAXParentAttribute), CFGetTypeID(parent) == AXUIElementGetTypeID() else { break }
            current = parent as! AXUIElement
            out.append(AXToken(element: current))
        }
        return out
    }

    private static var manualEnabled = Set<Int32>()
    /// Chromium / Electron 系应用要先打开辅助功能树；每个进程只设一次。返回这次是否新打开了。
    static func enableManualAccessibility(pid: Int32) -> Bool {
        guard !manualEnabled.contains(pid) else { return false }
        manualEnabled.insert(pid)
        return AXUIElementSetAttributeValue(AXUIElementCreateApplication(pid), "AXManualAccessibility" as CFString, kCFBooleanTrue) == .success
    }

    /// 直接写回选中文字；写完值或选区确实变了才算成功（有的应用报成功却没动）。
    static func writeSelected(_ element: AXUIElement, _ text: String) -> Bool {
        guard settable(element, kAXSelectedTextAttribute) else { return false }
        let before = value(element, kAXValueAttribute) as? String
        let rangeBefore = range(element)
        guard AXUIElementSetAttributeValue(element, kAXSelectedTextAttribute as CFString, text as CFString) == .success else { return false }
        let after = value(element, kAXValueAttribute) as? String
        if let before, let after { return before != after }
        return range(element) != rangeBefore
    }
}

/// 系统剪贴板：临时内容标记为只在本机（不参与通用剪贴板）。
final class SystemClipboard: Clipboard {
    private let board = NSPasteboard.general
    var changeCount: Int { board.changeCount }
    func snapshot() -> [[String: Data]] {
        (board.pasteboardItems ?? []).map { item in
            var out: [String: Data] = [:]
            for type in item.types { if let data = item.data(forType: type) { out[type.rawValue] = data } }
            return out
        }
    }
    func writeLocalOnly(_ text: String) -> Int {
        board.prepareForNewContents(with: .currentHostOnly)
        board.setString(text, forType: .string)
        return board.changeCount
    }
    func restore(_ items: [[String: Data]]) {
        board.clearContents()
        board.writeObjects(items.map { dict in
            let item = NSPasteboardItem()
            for (type, data) in dict { item.setData(data, forType: NSPasteboard.PasteboardType(type)) }
            return item
        })
    }
    func clear() { board.clearContents() }
}

/// 把 ⌘V 只发给原应用进程，不发给届时的前台应用。
enum KeyPost {
    static func paste(to pid: Int32) {
        let source = CGEventSource(stateID: .combinedSessionState)
        for down in [true, false] {
            guard let event = CGEvent(keyboardEventSource: source, virtualKey: 9, keyDown: down) else { continue }
            event.flags = .maskCommand
            event.postToPid(pid)
        }
    }
}
