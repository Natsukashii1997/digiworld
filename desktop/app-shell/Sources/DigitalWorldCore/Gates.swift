// 划词各步的「还算不算数」：取字批次、翻译请求、替换前核对原输入框、小窗页面加载。都是纯逻辑，便于单测。
import Foundation
import CoreGraphics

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
    /// extend：按住 Shift 点一下扩展选区，也算选字。
    public static func qualifies(distance: Double, clickCount: Int, downPid: Int32?, upPid: Int32?, selfPid: Int32,
                                 enabled: Bool, trusted: Bool, extend: Bool = false) -> Bool {
        guard enabled, trusted, distance > 6 || clickCount >= 2 || extend else { return false }
        guard let downPid, let upPid, downPid == upPid, upPid != selfPid else { return false }
        return true
    }

    /// 鼠标按下处的元素（自己及上溯的父元素）里要有当前焦点元素：防止拖窗口、拖滚动条时把旧选区当成新选中。
    public static func pointerInside<T>(chain: [T], focused: T, same: (T, T) -> Bool) -> Bool {
        reaches(chain: chain.map { ($0, nil) }, focused: focused, same: same)
    }

    /// 按下处这些角色的元素是在拖控件，不是选字；焦点元素（如网页 AXWebArea）里面的滚动条也算。
    public static let controlRoles: Set<String> = ["AXScrollBar", "AXValueIndicator", "AXSplitter", "AXSlider", "AXIncrementor"]

    /// 从按下处往上（到焦点元素为止）碰到了滚动条之类的控件：拖的是控件，不是选字。
    public static func touchesControl<T>(chain: [(token: T, role: String?)], focused: T?, same: (T, T) -> Bool) -> Bool {
        for link in chain {
            if let focused, same(link.token, focused) { return false }
            if let role = link.role, controlRoles.contains(role) { return true }
        }
        return false
    }

    /// 拖动前后原应用的前台窗口位置或大小变了：拖的是窗口，不是选字。读不到时不算变。
    public static func windowMoved(down: CGRect?, up: CGRect?) -> Bool {
        guard let down, let up else { return false }
        return down != up
    }

    /// 是不是按在文字上：按下那一刻是文字光标；按下前应用还在后台时光标不归它管（多半还是箭头），激活后再看一次（#211）。
    public static func onText(atDown: Bool, wasInBackground: Bool, now: () -> Bool) -> Bool {
        atDown || (wasInBackground && now())
    }

    /// 按下前应用是不是在后台：按下时前台是别的应用，或者它在按下之后才被激活（全局监听送达较晚，前台可能已经切过来了）。
    public static func wasInBackground(pid: Int32, frontAtDown: Int32?, downTime: Double, activated: (pid: Int32, time: Double)?) -> Bool {
        if frontAtDown != pid { return true }
        guard let activated, activated.pid == pid else { return false }
        return activated.time >= downTime
    }

    /// 辅助功能没读到新选中文字时要不要仍浮出图标（点了才拷贝）：说不清（微信、飞书）或报得不准（网页正文、自绘文字）的应用，
    /// 按下那一刻鼠标是文字光标（I 形）才算划词；点按钮手抖、连点、拖滑块或文件时不是文字光标，不浮出（#211）。
    public static func offersCopy<T>(_ outcome: Capture.Outcome<T>, textCursor: Bool, touchedControl: Bool) -> Bool {
        switch outcome {
        case .unknown, .nothing: return textCursor && !touchedControl
        case .found, .enableAndRetry, .emptyField: return false
        }
    }

    /// 从按下处往上找到焦点元素之前，不能先碰到滚动条之类的控件。
    public static func reaches<T>(chain: [(token: T, role: String?)], focused: T, same: (T, T) -> Bool) -> Bool {
        for link in chain {
            if same(link.token, focused) { return true }
            if let role = link.role, controlRoles.contains(role) { return false }
        }
        return false
    }
}

/// Chromium / Electron 系应用（Chrome、飞书等）的辅助功能树要手动打开：只对这类应用、设置成功才记下、失败最多试 3 次。
public final class ManualAccessibilityBook {
    public let maxAttempts: Int
    private var enabled = Set<Int32>()
    private var attempts: [Int32: Int] = [:]
    public init(maxAttempts: Int = 3) { self.maxAttempts = maxAttempts }
    public func shouldTry(pid: Int32, chromiumLike: Bool) -> Bool {
        chromiumLike && !enabled.contains(pid) && attempts[pid, default: 0] < maxAttempts
    }
    public func forget(pid: Int32) { enabled.remove(pid); attempts[pid] = nil }
    /// 关掉划词时清空：关着的时候收不到进程退出通知，进程号可能被复用。
    public func reset() { enabled.removeAll(); attempts.removeAll() }
    public func record(pid: Int32, success: Bool) {
        attempts[pid, default: 0] += 1
        if success { enabled.insert(pid) }
    }
}

/// 划词落在哪个元素上：一般是焦点元素；飞书这类应用焦点只报到整页，改认按下处往上最近的输入框（#214）。
public enum Target {
    /// - focusIsField: 焦点元素本身是不是输入框；是就只认它，不去找别的。
    /// - hasSelection: 那个输入框里有没有选中文字（只看选区长度，不读文字）。
    public static func pick<T>(focused: T?, focusIsField: Bool, chain: [(token: T, role: String?)], fieldRoles: Set<String>,
                               hasSelection: (T) -> Bool, same: (T, T) -> Bool) -> T? {
        if focusIsField { return focused }
        for link in chain {
            if let focused, same(link.token, focused) { return focused } // 先碰到焦点元素：它里面没有输入框
            if let role = link.role, Gesture.controlRoles.contains(role) { return focused }
            if let role = link.role, fieldRoles.contains(role) { return hasSelection(link.token) ? link.token : focused }
        }
        return focused
    }

    /// 替换前，键盘会打进哪个元素：返回原输入框才能替换。
    /// - focusIsField: 现在的焦点元素能不能打字；能打字又不是原输入框，就是换了地方。
    /// - originalFocused: 原输入框报不报自己有焦点；读不到给 nil。
    public static func current<T>(original: T, focused: T, focusIsField: Bool, originalFocused: Bool?, parent: (T) -> T?, same: (T, T) -> Bool) -> T {
        if same(focused, original) { return original }
        guard !focusIsField, originalFocused != false else { return focused }
        var link = original
        for _ in 0..<60 {
            guard let up = parent(link) else { break }
            if same(up, focused) { return original }
            link = up
        }
        return focused
    }
}

/// 取字：先核对手势落点和焦点元素的关系，再读选中文字；没读到且能打开辅助功能树时，打开后按原按下坐标重新命中再读。
public enum Capture {
    public enum Outcome<T> {
        case found(SelectionSnapshot<T>)
        case enableAndRetry
        /// 辅助功能说不清有没有选中（没有焦点元素、按下处够不着焦点元素、读不出选中文字）：
        /// 按下时是文字光标就交给「点图标才拷贝」兜底（#193、#211，微信、飞书这类应用）
        case unknown
        /// 辅助功能说没有新选中（拖的是控件、选区没变、选区是空的、太长）；网页正文等会报不准
        case nothing
        /// 输入框报得出选区位置，又是空的或没变：确实没选中，不看文字光标
        case emptyField
    }
    /// - down: 按下鼠标那一刻焦点元素及其选区位置（只读位置，不读文字），用来认出没变的旧选区。
    /// - doubleClick: 双击选词时目标应用可能在第二次按下时就选好了（全局监听是异步送达的），按下和抬起时位置相同不算残留；
    ///   但得按在文字上（textCursor），否则是连点按钮时读到了别处的旧选区。
    /// - isField: 是不是能打字的输入框（只看角色和可不可写）。
    /// - near: 按下处是不是紧挨着这个输入框。输入框四周的留白看着是一体的，辅助功能里却不算在框内（#214，Claude 的框只有一行字高）。
    /// - markerChanged: 网页正文读不到选区位置时，用选区标记比较和按下时变了没有；比不了给 nil。
    public static func decide<T>(pid: Int32, focused: T?, chain: [(token: T, role: String?)], down: (element: T, range: NSRange)?,
                                 doubleClick: Bool = false, textCursor: Bool,
                                 canEnable: Bool, isField: (T) -> Bool, near: (T) -> Bool = { _ in false }, markerChanged: (T) -> Bool? = { _ in nil }, readRange: (T) -> NSRange?, readText: (T) -> String?,
                                 same: (T, T) -> Bool) -> Outcome<T> {
        if Gesture.touchesControl(chain: chain, focused: focused, same: same) { return .nothing }
        // 按在输入框外沿起拖：焦点输入框里现在有选中，且这一拖让选区变了；按下前焦点还不在这里时，看按下处是不是紧挨着它
        func besideField(_ field: T) -> Bool {
            guard isField(field), let now = readRange(field), now.length > 0 else { return false }
            if let down, same(down.element, field) { return down.range != now }
            return textCursor && near(field)
        }
        guard let focused, Gesture.reaches(chain: chain, focused: focused, same: same) || besideField(focused) else {
            return canEnable ? .enableAndRetry : .unknown
        }
        let range = readRange(focused)
        var changed: Bool? // 选区和按下时比变了没有；读不到位置或换了元素时不知道
        if let range { if let down, same(down.element, focused) { changed = down.range != range } } else { changed = markerChanged(focused) }
        if !textCursor, changed != true { return .nothing } // 按的不是文字，也看不出选区变了：别把旧选区当成新选中
        if !doubleClick, changed == false { return isField(focused) ? .emptyField : .nothing } // 拖选后选区没变：拖的是别的东西
        guard let text = readText(focused) else { return canEnable ? .enableAndRetry : .unknown }
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            if canEnable { return .enableAndRetry }
            guard range != nil else { return .unknown }
            return isField(focused) ? .emptyField : .nothing // 报了选区位置又是空的
        }
        guard text.count <= 5000 else { return .nothing }
        return .found(SelectionSnapshot(pid: pid, element: focused, range: range, text: text))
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
    /// 每开始一次请求或关小窗就加一：异步的替换善后据此判断小窗是不是已经换了内容或被关掉。
    public private(set) var epoch = 0
    private var counter = 0
    public init() {}

    public func begin(source: String, canReplace: Bool, context: Context?) -> Request {
        counter += 1
        epoch += 1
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
    public func close() { current = nil; epoch += 1 }
    public func copyable(id: Int) -> String? { current?.id == id ? current?.result : nil }
    /// 取出可替换的请求：当前、已译完、允许替换；取出即作废，防止重复替换。
    public func takeReplaceable(id: Int) -> Request? {
        guard let request = current, request.id == id, request.result != nil, request.canReplace else { return nil }
        current = nil
        return request
    }
}

/// 结果小窗的页面：每次加载一个导航编号，旧导航的失败、旧的重试定时器、旧的超时都不算；
/// 当前请求最新一条显示内容一直留着，页面重载（含页面进程被杀）就绪后再补发，直到关小窗或换下一次。
public final class PanelLoader {
    public enum State: Equatable { case loading(since: Double), ready, failed }
    public private(set) var state: State
    public private(set) var navigation = 0
    public private(set) var latest: (id: Int, payload: String)?
    public let timeout: Double
    public init(now: Double, timeout: Double = 5) { state = .loading(since: now); self.timeout = timeout }

    /// 开始一次加载，返回它的导航编号。
    @discardableResult public func startLoad(now: Double) -> Int {
        navigation += 1
        state = .loading(since: now)
        return navigation
    }
    /// 加载失败：只认当前导航，旧导航的失败返回 false 并忽略。
    @discardableResult public func failed(navigation n: Int) -> Bool {
        guard n == navigation, state != .ready else { return false }
        state = .failed
        return true
    }
    /// 当前导航失败（老写法）。
    public func failed() { failed(navigation: navigation) }
    /// 页面进程被杀：当前页面没了，不管是否就绪都要重载。
    public func terminated() { state = .failed }
    /// 重试定时器到点：只有它还是当前导航、而且仍是失败状态才重载。
    public func shouldRetry(navigation n: Int) -> Bool { n == navigation && state == .failed }
    /// 超时检查到点：当前导航还在加载且超过时限，算失败。
    public func timedOut(navigation n: Int, now: Double) -> Bool {
        guard n == navigation, case let .loading(since) = state else { return false }
        return now - since >= timeout
    }
    /// 页面报就绪（带页面自己的导航编号）：不是当前导航的就绪不算，不改状态、不补发。
    public func ready(navigation n: Int, currentId: Int?) -> (accepted: Bool, replay: String?) {
        guard n == navigation, state != .failed else { return (false, nil) }
        return (true, ready(currentId: currentId))
    }
    /// 页面报就绪：返回要补发的那一条（只在它还属于当前请求时）；内容保留，页面再重载还能补发。
    public func ready(currentId: Int?) -> String? {
        state = .ready
        guard let latest, latest.id == currentId else { return nil }
        return latest.payload
    }
    /// 送一条：都记成最新一条；就绪就直接发（返回 true），否则等就绪后补发。
    public func deliver(id: Int, payload: String) -> Bool {
        latest = (id, payload)
        return state == .ready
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
