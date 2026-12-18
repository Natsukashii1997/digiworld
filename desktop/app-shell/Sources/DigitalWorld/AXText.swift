// 用系统辅助功能（AX）读写别的应用里的选中文字：不经剪贴板取字，替换优先直接写回。
// 只读选中文字、选区位置，以及替换后原位置起译文长度的那一小段；不读整个输入框。
// Chromium / Electron 系应用（Chrome、飞书等）默认不建辅助功能树，只对这类应用在读不到时打开 AXManualAccessibility。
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

    static func selectedText(_ element: AXUIElement) -> String? { value(element, kAXSelectedTextAttribute) as? String }

    /// 当前选区快照：焦点元素、选区范围、未裁剪的原文。读不到选中文字返回 nil。
    static func snapshot(pid: Int32) -> Snapshot? {
        guard let element = focused(pid: pid), let text = selectedText(element), !text.isEmpty else { return nil }
        return Snapshot(pid: pid, element: AXToken(element: element), range: range(element), text: text)
    }

    /// 只读一小段：从 location 起、length 个 UTF-16 单位。
    static func string(_ element: AXUIElement, location: Int, length: Int) -> String? {
        var cf = CFRange(location: location, length: length)
        guard let param = AXValueCreate(.cfRange, &cf) else { return nil }
        var out: CFTypeRef?
        guard AXUIElementCopyParameterizedAttributeValue(element, kAXStringForRangeParameterizedAttribute as CFString, param, &out) == .success else { return nil }
        return out as? String
    }

    /// 能不能替换：选中文字能直接写，或是文字输入类角色且值可写（排除只读文本框、滚动条之类）。只查能不能写，不读内容。
    static func editable(_ element: AXUIElement) -> Bool {
        if settable(element, kAXSelectedTextAttribute) { return true }
        guard let role = value(element, kAXRoleAttribute) as? String, textRoles.contains(role) else { return false }
        return settable(element, kAXValueAttribute)
    }

    /// 鼠标按下处的元素及其父元素（最多 12 层），带角色。
    static func chain(at point: NSPoint, pid: Int32) -> [(token: AXToken, role: String?)] {
        guard let screen = NSScreen.screens.first else { return [] }
        let y = screen.frame.maxY - point.y // AX 用左上角为原点的坐标
        var hit: AXUIElement?
        guard AXUIElementCopyElementAtPosition(AXUIElementCreateApplication(pid), Float(point.x), Float(y), &hit) == .success,
              var current = hit else { return [] }
        var out: [(token: AXToken, role: String?)] = [(AXToken(element: current), value(current, kAXRoleAttribute) as? String)]
        for _ in 0..<12 {
            guard let parent = value(current, kAXParentAttribute), CFGetTypeID(parent) == AXUIElementGetTypeID() else { break }
            current = parent as! AXUIElement
            out.append((AXToken(element: current), value(current, kAXRoleAttribute) as? String))
        }
        return out
    }

    /// Chromium / Electron 系应用：框架里带 Chromium 的 chrome_100_percent.pak（本机 Chrome、飞书、VS Code、Obsidian 等都有）。
    static func chromiumLike(pid: Int32) -> Bool {
        guard let bundle = NSRunningApplication(processIdentifier: pid)?.bundleURL else { return false }
        let frameworks = bundle.appendingPathComponent("Contents/Frameworks")
        let names = (try? FileManager.default.contentsOfDirectory(atPath: frameworks.path)) ?? []
        return names.contains { name in
            name.hasSuffix(".framework") && FileManager.default.fileExists(
                atPath: frameworks.appendingPathComponent(name).appendingPathComponent("Resources/chrome_100_percent.pak").path)
        }
    }

    static let manual = ManualAccessibilityBook()
    /// 打开辅助功能树，成功才记下；失败允许下次再试（最多 3 次，见 ManualAccessibilityBook）。
    static func enableManualAccessibility(pid: Int32) -> Bool {
        let ok = AXUIElementSetAttributeValue(AXUIElementCreateApplication(pid), "AXManualAccessibility" as CFString, kCFBooleanTrue) == .success
        manual.record(pid: pid, success: ok)
        return ok
    }

    /// 写回或粘贴之后在原位置核对：只读选区位置、选中文字和原位置起译文长度的那一小段。
    static func check(_ target: Snapshot, source: String, result: String, setSucceeded: Bool) -> WriteOutcome {
        let element = target.element.element
        guard let saved = target.range else { return .changedUnconfirmed }
        return WriteCheck.classify(setSucceeded: setSucceeded, saved: saved, source: source, result: result,
                                   nowRange: range(element), nowSelected: selectedText(element),
                                   textAtTarget: string(element, location: saved.location, length: (result as NSString).length))
    }

    /// 直接写回选中文字。不可写就不写（明确没写）；写了就按原位置核对结果。
    static func writeSelected(_ target: Snapshot, source: String, result: String) -> WriteOutcome {
        let element = target.element.element
        guard settable(element, kAXSelectedTextAttribute) else { return .notWritten }
        let ok = AXUIElementSetAttributeValue(element, kAXSelectedTextAttribute as CFString, result as CFString) == .success
        return check(target, source: source, result: result, setSucceeded: ok)
    }
}

/// 系统剪贴板：临时内容和还原的内容都标记为只在本机（不参与通用剪贴板）。
final class SystemClipboard: Clipboard {
    private let board = NSPasteboard.general
    var changeCount: Int { board.changeCount }
    func snapshot() -> [[String: Data]]? {
        guard let items = board.pasteboardItems else { return nil } // 读出错：不当成空剪贴板
        var out: [[String: Data]] = []
        for item in items {
            var dict: [String: Data] = [:]
            for type in item.types {
                guard let data = item.data(forType: type) else { return nil } // 有一项读不出：备份不完整
                dict[type.rawValue] = data
            }
            out.append(dict)
        }
        return out
    }
    func writeLocalOnly(_ text: String) -> (count: Int, ok: Bool) {
        let count = board.prepareForNewContents(with: .currentHostOnly)
        let ok = board.setString(text, forType: .string) && board.string(forType: .string) == text
        return (count, ok)
    }
    func restore(_ items: [[String: Data]]) -> Bool {
        let count = board.prepareForNewContents(with: .currentHostOnly)
        let ok = board.writeObjects(items.map { dict in
            let item = NSPasteboardItem()
            for (type, data) in dict { item.setData(data, forType: NSPasteboard.PasteboardType(type)) }
            return item
        })
        return ok && board.changeCount == count && snapshot() == items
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
