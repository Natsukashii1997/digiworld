// 替换的核对与判定：替换前核对原输入框、写回后判结果、剪贴板粘贴后确认、异步善后不覆盖新请求。都是纯逻辑，便于单测。
// 读取顺序都是先核对元素和选区位置，对上了才读文字；位置变了只读原位置起译文长度的那一小段，不读新选区的文字。
import Foundation

public enum ReplaceVerdict: Equatable {
    case ok
    case refused(String)
}

public enum ReplaceCheck {
    /// 按需读取：前台、焦点元素、选区位置都对上了才读选中文字（读的仍是原来那一段选区）。
    public static func verify<T>(saved: SelectionSnapshot<T>, frontmostPid: Int32?, focused: T?,
                                 readRange: (T) -> NSRange?, readText: (T) -> String?,
                                 same: (T, T) -> Bool) -> ReplaceVerdict {
        guard frontmostPid == saved.pid else { return .refused("已经切到别的应用，没替换。") }
        guard let focused else { return .refused("找不到原来的输入框，没替换。") }
        guard same(focused, saved.element) else { return .refused("光标已经不在原来的输入框，没替换。") }
        // 选区位置两次都要读得到且一致：同一输入框里两处相同文字，只凭文字分不出来
        guard let a = saved.range, let b = readRange(focused) else { return .refused("读不到选区位置，没替换。") }
        guard a == b else { return .refused("选中的文字变了，没替换。") }
        guard readText(focused) == saved.text else { return .refused("选中的文字变了，没替换。") }
        return .ok
    }

    /// 已读好的快照版本（测试与旧调用用）。
    public static func verify<T>(saved: SelectionSnapshot<T>, frontmostPid: Int32?, now: SelectionSnapshot<T>?,
                                 same: (T, T) -> Bool) -> ReplaceVerdict {
        guard let now, now.pid == saved.pid else {
            return frontmostPid == saved.pid ? .refused("找不到原来的输入框，没替换。") : .refused("已经切到别的应用，没替换。")
        }
        return verify(saved: saved, frontmostPid: frontmostPid, focused: now.element,
                      readRange: { _ in now.range }, readText: { _ in now.text }, same: same)
    }
}

/// 辅助功能写入调用本身的结果（原生层把 AXError 映射过来）。
public enum WriteAttempt: Equatable {
    case notAttempted // 属性不可写，没有调用
    case rejected     // 目标明确拒收：属性不支持、参数不合法
    case succeeded
    case unknown      // 通信失败、应用没响应等：不能确认没执行
}

/// 写回结果：只有「明确没写」才允许改走剪贴板；其余说不清的一律不补写，免得写两遍。
public enum WriteOutcome: Equatable {
    case written            // 原位置读回的正是译文
    case changedUnconfirmed // 选区位置变了，但原位置读回的不是译文或读不到
    case notWritten         // 没有调用，或目标明确拒收且选区原样未动
    case noVisibleChange    // 报成功，选区原样未动（可能应用慢）
    case uncertain          // 调用结果不明、或读不到选区位置
}

public enum WriteCheck {
    /// - readRange: 现在的选区位置；readSelected: 只在位置没变时调用，读的仍是原来那一段；
    ///   readAtTarget: 只在位置变了时调用，读原位置起、译文长度的那一小段。
    public static func classify(attempt: WriteAttempt, saved: NSRange, source: String, result: String,
                                readRange: () -> NSRange?, readSelected: () -> String?, readAtTarget: () -> String?) -> WriteOutcome {
        if attempt == .notAttempted { return .notWritten }
        guard let now = readRange() else { return .uncertain }
        if now == saved {
            guard readSelected() == source else { return readAtTarget() == result ? .written : .changedUnconfirmed }
            switch attempt {
            case .rejected: return .notWritten
            case .succeeded: return .noVisibleChange
            default: return .uncertain
            }
        }
        return readAtTarget() == result ? .written : .changedUnconfirmed
    }
}

/// 剪贴板粘贴后的确认。
/// 粘贴前：原位置起、译文长度的那一段本来就等于译文（如选中「OK」译成「OK!」而后面正好是「!」），写前写后分不清，不走剪贴板。
/// 粘贴后：位置离开原选区时，原位置起读回的正是译文才算收下；位置还在原选区（等长替换后选区留在原处）时，原选区读回的正是译文才算。
/// 读不到、用户自己挪了光标都不算确认。
public enum PasteCheck {
    /// - textBefore: 粘贴前从原位置起读、最多译文长度的那一段（到文末为止）；读不到给 nil。
    public static func distinguishable(result: String, textBefore: String?) -> Bool {
        guard let textBefore else { return false }
        return textBefore != result
    }

    public static func confirmed(saved: NSRange, result: String, readRange: () -> NSRange?,
                                 readSelected: () -> String? = { nil }, readAtTarget: () -> String?) -> Bool {
        guard let now = readRange() else { return false }
        if now == saved { return readSelected() == result }
        return readAtTarget() == result
    }
}

/// 借好剪贴板之后、发 ⌘V 之前的最后一道核对（备份可能要等别的应用交出数据，这期间什么都可能变）：
/// 目标还对得上、原位置起那一段仍和译文分得清（相邻文字可能刚被改成译文的样子）、剪贴板仍归这次借用，三者都成立才粘贴。
public enum PasteGate {
    public static func abortReason(target: () -> String?, distinguishable: () -> Bool, owned: () -> Bool) -> String? {
        if let reason = target() { return reason }
        guard distinguishable() else { return "输入框里原来的文字刚好变了，没法确认粘贴结果，没替换；可以点「复制」后自己粘贴。" }
        return owned() ? nil : "剪贴板刚好有新内容，没替换。"
    }
}

/// 剪贴板借出去之后每次查看该怎么办。没确认就不会自动还原：晚到的粘贴会把旧内容粘进去。
public enum PasteWait {
    public enum Step: Equatable {
        case restore        // 输入框确认收下，或原应用已退出：按所有权还原
        case letGo          // 用户自己复制了新内容：放手，新内容保留
        case askUser        // 原输入框已不在了，再也确认不了：交给用户选还原或保留（菜单栏、退出时都能选）
        case keepWaiting
    }
    public static func step(owned: Bool, appAlive: Bool, elementAlive: Bool, confirmed: () -> Bool) -> Step {
        guard owned else { return .letGo }
        guard appAlive else { return .restore }
        guard elementAlive else { return .askUser }
        return confirmed() ? .restore : .keepWaiting
    }
}

/// 一次替换的异步善后（复核提示、等待提示、还原失败提示）：只有小窗从替换开始到现在没换过内容、没被关掉，才能在小窗里说话。
public struct ReplaceTransaction {
    private var epoch: Int
    public init(epoch: Int) { self.epoch = epoch }
    public func mayNotify(currentEpoch: Int) -> Bool { currentEpoch == epoch }
    /// 自己发了提示（开了一次新请求）之后，记下新的轮次，后续提示照样能说。
    public mutating func noted(currentEpoch: Int) { epoch = currentEpoch }
}

/// 替换的译文保留原选区首尾的空白（翻译用的是去掉首尾空白的原文）。
public enum ReplaceText {
    public static func keepingEdges(of original: String, _ translated: String) -> String {
        let lead = original.prefix { $0.isWhitespace || $0.isNewline }
        let trail = String(original.reversed().prefix { $0.isWhitespace || $0.isNewline }.reversed())
        guard lead.count < original.count else { return original }
        return String(lead) + translated + trail
    }
}
