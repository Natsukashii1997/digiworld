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

    /// 划词落在哪个元素上（见 Target.pick）。
    static func target(pid: Int32, chain: [(token: AXToken, role: String?)]) -> AXToken? {
        let focus = focused(pid: pid).map(AXToken.init)
        return Target.pick(focused: focus, focusIsField: focus.map { isField($0.element) } ?? false, chain: chain, fieldRoles: textRoles,
                           hasSelection: { (range($0.element)?.length ?? 0) > 0 }, same: AXToken.same)
    }

    /// 替换前核对用：键盘现在会打进哪个元素。焦点元素就是原输入框，或焦点只报到包着它的整页且它没说自己失焦，才算还在原处；
    /// 焦点到了地址栏、另一个输入框或别的窗口，一律按现在的焦点算，核对就通不过。
    static func stillTarget(_ element: AXUIElement, pid: Int32) -> AXToken? {
        guard let focus = focused(pid: pid) else { return nil }
        let typing = isField(focus) || settable(focus, kAXSelectedTextAttribute)
        return Target.current(original: AXToken(element: element), focused: AXToken(element: focus), focusIsField: typing,
                              originalFocused: value(element, kAXFocusedAttribute) as? Bool, parent: {
            guard let up = value($0.element, kAXParentAttribute), CFGetTypeID(up) == AXUIElementGetTypeID() else { return nil }
            return AXToken(element: up as! AXUIElement)
        }, same: AXToken.same)
    }

    /// 键盘焦点是不是明确在别的应用手里：聚焦搜索这类浮窗不改变前台应用，却会收走按键。系统说不清时给 false。
    static func keyboardElsewhere(pid: Int32) -> Bool {
        guard let app = value(AXUIElementCreateSystemWide(), kAXFocusedApplicationAttribute), CFGetTypeID(app) == AXUIElementGetTypeID() else { return false }
        var owner: pid_t = 0
        return AXUIElementGetPid(app as! AXUIElement, &owner) == .success && owner != pid
    }

    static func range(_ element: AXUIElement) -> NSRange? {
        guard let ref = value(element, kAXSelectedTextRangeAttribute), CFGetTypeID(ref) == AXValueGetTypeID() else { return nil }
        var cf = CFRange()
        guard AXValueGetValue(ref as! AXValue, .cfRange, &cf) else { return nil }
        return NSRange(location: cf.location, length: cf.length)
    }

    static func selectedText(_ element: AXUIElement) -> String? { value(element, kAXSelectedTextAttribute) as? String }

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

    /// 是不是能打字的输入框：只看角色和值可不可写，不读内容。终端这类只读文本区不算，它们的选区位置不一定准。
    static func isField(_ element: AXUIElement) -> Bool {
        guard let role = value(element, kAXRoleAttribute) as? String, textRoles.contains(role) else { return false }
        return settable(element, kAXValueAttribute)
    }

    /// 选区标记：网页正文（WebKit、Chromium）用它表示选区起止，不含文字，只拿来比较变了没有。
    static func selectionMarker(_ element: AXUIElement) -> CFTypeRef? { value(element, "AXSelectedTextMarkerRange") }

    /// 鼠标所在处最上面那个普通窗口属于哪个进程（不看数码世界自己的窗口）：点在后台窗口上直接拖选时，按下那一刻前台还是别的应用。
    static func pidUnderPointer(_ point: NSPoint, excluding selfPid: Int32) -> Int32? {
        guard let screen = NSScreen.screens.first,
              let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return nil }
        let p = CGPoint(x: point.x, y: screen.frame.maxY - point.y) // 窗口列表用左上角为原点的坐标
        for info in list { // 从前往后
            guard let pid = info[kCGWindowOwnerPID as String] as? Int32, pid != selfPid,
                  let layer = info[kCGWindowLayer as String] as? Int, layer >= 0, layer < Int(CGWindowLevelForKey(.dockWindow)), // 程序坞铺满全屏的透明窗口在 20 层，菜单栏、悬浮侧栏更高
                  (info[kCGWindowAlpha as String] as? Double ?? 1) > 0,
                  let b = info[kCGWindowBounds as String] as? NSDictionary, let rect = CGRect(dictionaryRepresentation: b), rect.contains(p) else { continue }
            return pid
        }
        return nil
    }

    /// 屏幕上现在是不是文字光标（I 形）：各应用选字时都用系统自带的这个光标。
    static func textCursorShown() -> Bool {
        guard let current = NSCursor.currentSystem else { return false }
        for beam in [NSCursor.iBeam, NSCursor.iBeamCursorForVerticalLayout] {
            if current.hotSpot == beam.hotSpot, current.image.size == beam.image.size { return true }
            if current.image.tiffRepresentation == beam.image.tiffRepresentation { return true }
        }
        return false
    }

    /// 原应用前台窗口的位置和大小（认出拖的是窗口）；读不到给 nil。
    static func windowFrame(pid: Int32) -> CGRect? {
        guard let ref = value(AXUIElementCreateApplication(pid), kAXFocusedWindowAttribute), CFGetTypeID(ref) == AXUIElementGetTypeID() else { return nil }
        return frame(ref as! AXUIElement)
    }

    /// 按下处在不在输入框里或紧挨着它（外沿 16 点以内）。
    static func near(_ point: NSPoint, _ element: AXUIElement) -> Bool {
        guard let screen = NSScreen.screens.first, let box = frame(element) else { return false }
        return box.insetBy(dx: -16, dy: -16).contains(CGPoint(x: point.x, y: screen.frame.maxY - point.y)) // AX 用左上角为原点的坐标
    }

    private static func frame(_ element: AXUIElement) -> CGRect? {
        var origin = CGPoint.zero, size = CGSize.zero
        guard let p = value(element, kAXPositionAttribute), CFGetTypeID(p) == AXValueGetTypeID(), AXValueGetValue(p as! AXValue, .cgPoint, &origin),
              let s = value(element, kAXSizeAttribute), CFGetTypeID(s) == AXValueGetTypeID(), AXValueGetValue(s as! AXValue, .cgSize, &size) else { return nil }
        return CGRect(origin: origin, size: size)
    }

    /// 悬浮窗「回原应用」（#199）：按位置大小认出那一个窗口，抬到最前。认不出就算了，应用照样激活。
    static func raiseWindow(pid: Int32, frame: CGRect) {
        guard let windows = value(AXUIElementCreateApplication(pid), kAXWindowsAttribute) as? [AXUIElement] else { return }
        for window in windows {
            var origin = CGPoint.zero, size = CGSize.zero
            guard let p = value(window, kAXPositionAttribute), CFGetTypeID(p) == AXValueGetTypeID(), AXValueGetValue(p as! AXValue, .cgPoint, &origin),
                  let s = value(window, kAXSizeAttribute), CFGetTypeID(s) == AXValueGetTypeID(), AXValueGetValue(s as! AXValue, .cgSize, &size),
                  abs(origin.x - frame.minX) < 2, abs(origin.y - frame.minY) < 2, abs(size.width - frame.width) < 2, abs(size.height - frame.height) < 2 else { continue }
            AXUIElementPerformAction(window, kAXRaiseAction as CFString)
            return
        }
    }

    /// 网页内核的应用层级深（飞书输入框在第 25 层，Claude 在第 30 层），最多往上找 60 层（#214）。
    static func chain(at point: NSPoint, pid: Int32) -> [(token: AXToken, role: String?)] {
        guard let screen = NSScreen.screens.first else { return [] }
        let y = screen.frame.maxY - point.y // AX 用左上角为原点的坐标
        var hit: AXUIElement?
        guard AXUIElementCopyElementAtPosition(AXUIElementCreateApplication(pid), Float(point.x), Float(y), &hit) == .success,
              var current = hit else { return [] }
        var out: [(token: AXToken, role: String?)] = [(AXToken(element: current), value(current, kAXRoleAttribute) as? String)]
        for _ in 0..<60 {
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
    /// 进程退出后清掉它的记录，免得进程号被复用时认错。
    static func forget(pid: Int32) { manual.forget(pid: pid) }
    /// 打开辅助功能树，成功才记下；失败允许下次再试（最多 3 次，见 ManualAccessibilityBook）。
    static func enableManualAccessibility(pid: Int32) -> Bool {
        let ok = AXUIElementSetAttributeValue(AXUIElementCreateApplication(pid), "AXManualAccessibility" as CFString, kCFBooleanTrue) == .success
        manual.record(pid: pid, success: ok)
        return ok
    }

    /// 替换前核对：先核对前台、焦点元素和选区位置，对上了才读选中文字（读的仍是原来那一段）。
    static func verify(_ target: Snapshot) -> ReplaceVerdict {
        ReplaceCheck.verify(saved: target, frontmostPid: NSWorkspace.shared.frontmostApplication?.processIdentifier,
                            focused: stillTarget(target.element.element, pid: target.pid),
                            readRange: { range($0.element) }, readText: { selectedText($0.element) }, same: AXToken.same)
    }

    /// 原位置起、译文长度的那一小段。
    private static func atTarget(_ element: AXUIElement, _ saved: NSRange, _ result: String) -> String? {
        string(element, location: saved.location, length: (result as NSString).length)
    }

    /// 写回之后核对：位置没变才读原选区那一段，位置变了只读原位置起译文长度的一小段。
    static func check(_ target: Snapshot, result: String, attempt: WriteAttempt) -> WriteOutcome {
        let element = target.element.element
        guard let saved = target.range else { return .uncertain }
        return WriteCheck.classify(attempt: attempt, saved: saved, source: target.text, result: result,
                                   readRange: { range(element) }, readSelected: { selectedText(element) },
                                   readAtTarget: { atTarget(element, saved, result) })
    }

    /// 粘贴后确认输入框收下了：位置离开原选区时原位置读回正是译文；位置还在原选区时原选区读回正是译文。
    static func pasteConfirmed(_ target: Snapshot, result: String) -> Bool {
        let element = target.element.element
        guard let saved = target.range else { return false }
        return PasteCheck.confirmed(saved: saved, result: result, readRange: { range(element) },
                                    readSelected: { selectedText(element) }, readAtTarget: { atTarget(element, saved, result) })
    }

    /// 能不能可靠确认粘贴结果：原选区本身读得回来，且粘贴前原位置起、最多译文长度的那一段（到文末为止）不等于译文。
    static func confirmable(_ target: Snapshot, result: String) -> Bool {
        let element = target.element.element
        guard let saved = target.range, string(element, location: saved.location, length: saved.length) == target.text,
              let total = value(element, kAXNumberOfCharactersAttribute) as? Int, total >= saved.location else { return false }
        let length = min((result as NSString).length, total - saved.location) // 只取到文末，不读超出的部分
        return PasteCheck.distinguishable(result: result, textBefore: string(element, location: saved.location, length: length))
    }

    /// 原输入框还在不在：读它的角色，报元素已失效就是不在了（文档关了、标签页关了）。
    static func alive(_ target: Snapshot) -> Bool {
        var out: CFTypeRef?
        return AXUIElementCopyAttributeValue(target.element.element, kAXRoleAttribute as CFString, &out) != .invalidUIElement
    }

    /// AX 写入调用的结果：只有属性不支持、参数不合法算明确拒收；通信失败、应用没响应等都算不明。
    static func attempt(_ error: AXError) -> WriteAttempt {
        switch error {
        case .success: return .succeeded
        case .attributeUnsupported, .illegalArgument: return .rejected
        default: return .unknown
        }
    }

    /// 直接写回选中文字。不可写就不调用（明确没写）；写了就按原位置核对结果。
    static func writeSelected(_ target: Snapshot, result: String) -> WriteOutcome {
        let element = target.element.element
        // Chromium / Electron 系应用（Chrome、Claude、飞书）报可写、写入也报成功，内容却不变（#214 实测）：不调用，直接走剪贴板
        guard settable(element, kAXSelectedTextAttribute), !chromiumLike(pid: target.pid) else { return .notWritten }
        let error = AXUIElementSetAttributeValue(element, kAXSelectedTextAttribute as CFString, result as CFString)
        return check(target, result: result, attempt: attempt(error))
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
    /// 没有纯文字再从 RTF 里取，去掉图片占位符；不读 HTML（导入慢，纯图片也会读出占位符）。
    func plainText() -> String? {
        if let text = board.string(forType: .string), !text.isEmpty { return text }
        return board.data(forType: .rtf).flatMap { NSAttributedString(rtf: $0, documentAttributes: nil) }?.string.replacingOccurrences(of: "\u{FFFC}", with: "")
    }
    func writeLocalOnly(_ text: String) -> (count: Int, ok: Bool) {
        let count = board.prepareForNewContents(with: .currentHostOnly)
        let ok = board.setString(text, forType: .string) && board.string(forType: .string) == text
        return (count, ok)
    }
    func restore(_ items: [[String: Data]]) -> (count: Int, ok: Bool) {
        let count = board.prepareForNewContents(with: .currentHostOnly)
        let ok = board.writeObjects(items.map { dict in
            let item = NSPasteboardItem()
            for (type, data) in dict { item.setData(data, forType: NSPasteboard.PasteboardType(type)) }
            return item
        })
        return (count, ok && board.changeCount == count && snapshot() == items)
    }
    func clear() { board.clearContents() }
}

/// 发 ⌘C / ⌘V：走系统键盘事件通道，和真按键一样送到前台应用，发之前都要核对前台就是原应用。
/// 不用 postToPid：Chromium 系应用不认，窗口在最前也粘不进去（#214 实测）。
enum KeyPost {
    /// 拷贝取字（#193）：只在用户点了图标、核对原应用仍在前台后发一次 ⌘C。
    static func copyToFrontmost() { frontmost(8) }
    /// 剪贴板历史贴回（#195）：小窗收起、核对原应用仍在前台后发一次 ⌘V；替换的兜底也用它（#214）。
    static func pasteToFrontmost() { frontmost(9) }
    private static func frontmost(_ key: CGKeyCode) {
        let source = CGEventSource(stateID: .combinedSessionState)
        for down in [true, false] {
            guard let event = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: down) else { continue }
            event.flags = .maskCommand
            event.post(tap: .cghidEventTap)
        }
    }
}
