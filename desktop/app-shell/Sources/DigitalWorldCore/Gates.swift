// 划词各步的「还算不算数」：取字批次、翻译请求、替换前核对原输入框、小窗页面加载。都是纯逻辑，便于单测。
import Foundation

/// 取字批次：按下鼠标、关掉划词、切换应用、按键滚动都作废正在进行的取字；异步回来时核对批次再用。
public final class Generation {
    public private(set) var value = 0
    public init() {}
    @discardableResult public func next() -> Int { value += 1; return value }
    public func invalidate() { value += 1 }
    public func isCurrent(_ ticket: Int) -> Bool { ticket == value }
}

/// 鼠标抬起时要不要去取字：开着、有权限、拖过或双击、按下与抬起时前台是同一个别的应用。
public enum Gesture {
    public static func qualifies(distance: Double, clickCount: Int, downPid: Int32?, upPid: Int32?, selfPid: Int32,
                                 enabled: Bool, trusted: Bool) -> Bool {
        guard enabled, trusted, distance > 6 || clickCount >= 2 else { return false }
        guard let downPid, let upPid, downPid == upPid, upPid != selfPid else { return false }
        return true
    }

    /// 鼠标按下处的元素（自己及上溯的父元素）里要有当前焦点元素：防止拖窗口、拖滚动条时把旧选区当成新选中。
    public static func pointerInside<T>(chain: [T], focused: T, same: (T, T) -> Bool) -> Bool {
        chain.contains { same($0, focused) }
    }
}

/// 选中那一刻的原输入框：哪个进程、哪个元素、选区范围、原文（未裁剪）。替换前逐项核对，变了就不替换。
public struct SelectionSnapshot<Token> {
    public let pid: Int32
    public let element: Token
    public let range: NSRange?
    public let text: String
    public init(pid: Int32, element: Token, range: NSRange?, text: String) {
        self.pid = pid; self.element = element; self.range = range; self.text = text
    }
}

public enum ReplaceVerdict: Equatable {
    case ok
    case refused(String)
}

public enum ReplaceCheck {
    public static func verify<T>(saved: SelectionSnapshot<T>, frontmostPid: Int32?, now: SelectionSnapshot<T>?,
                                 same: (T, T) -> Bool) -> ReplaceVerdict {
        guard frontmostPid == saved.pid else { return .refused("已经切到别的应用，没替换。") }
        guard let now, now.pid == saved.pid else { return .refused("找不到原来的输入框，没替换。") }
        guard same(now.element, saved.element) else { return .refused("光标已经不在原来的输入框，没替换。") }
        if let a = saved.range, let b = now.range, a != b { return .refused("选中的文字变了，没替换。") }
        guard now.text == saved.text else { return .refused("选中的文字变了，没替换。") }
        return .ok
    }
}

/// 翻译请求：每次一个编号，贯穿翻译、页面消息和替换；关小窗或开始下一次就作废旧编号，原文相同也不串。
public final class RequestBook<Context> {
    public struct Request {
        public let id: Int
        public let source: String
        public let canReplace: Bool
        public let context: Context?
        public fileprivate(set) var result: String?
    }
    public private(set) var current: Request?
    private var counter = 0
    public init() {}

    public func begin(source: String, canReplace: Bool, context: Context?) -> Request {
        counter += 1
        let request = Request(id: counter, source: source, canReplace: canReplace && context != nil, context: context, result: nil)
        current = request
        return request
    }
    /// 翻译完成：只有还是当前请求才记结果，返回更新后的请求；过期的返回 nil。
    public func finish(id: Int, result: String) -> Request? {
        guard current?.id == id else { return nil }
        current?.result = result
        return current
    }
    public func isCurrent(_ id: Int) -> Bool { current?.id == id }
    public func close() { current = nil }
    public func copyable(id: Int) -> String? { current?.id == id ? current?.result : nil }
    /// 取出可替换的请求：当前、已译完、允许替换；取出即作废，防止重复替换。
    public func takeReplaceable(id: Int) -> Request? {
        guard let request = current, request.id == id, request.result != nil, request.canReplace else { return nil }
        current = nil
        return request
    }
}

/// 结果小窗的页面：加载失败、页面进程被杀、迟迟不就绪都要重载；就绪后只重放当前请求的最新一条。
public final class PanelLoader {
    public enum State: Equatable { case loading(since: Double), ready, failed }
    public private(set) var state: State
    public private(set) var latest: (id: Int, payload: String)?
    public let timeout: Double
    public init(now: Double, timeout: Double = 5) { state = .loading(since: now); self.timeout = timeout }

    public func startLoad(now: Double) { state = .loading(since: now) }
    public func failed() { state = .failed }
    /// 页面报就绪：返回要补发的那一条（只在它还属于当前请求时）。
    public func ready(currentId: Int?) -> String? {
        state = .ready
        defer { latest = nil }
        guard let latest, latest.id == currentId else { return nil }
        return latest.payload
    }
    /// 送一条：就绪就直接发（返回 true），否则记下最新一条等就绪后补发。
    public func deliver(id: Int, payload: String) -> Bool {
        if state == .ready { return true }
        latest = (id, payload)
        return false
    }
    public func forget() { latest = nil }
    /// 弹出小窗时要不要立刻重载。
    public func needsReload(now: Double) -> Bool {
        switch state {
        case .ready: return false
        case .failed: return true
        case let .loading(since): return now - since > timeout
        }
    }
}
