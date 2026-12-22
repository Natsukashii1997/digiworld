// 替换时辅助功能明确没写进去，才临时借用剪贴板粘贴。规矩（PRD v2 A2「之前剪贴板里的内容还在」）：
// 同一时间只借一次；备份读不全、备份期间剪贴板变了就不借；写入的临时内容只在本机（不参与通用剪贴板），以清空那一刻的变化计数认领所有权，
// 写入失败或被别人抢先就不当成自己的；还原前核对变化计数，期间用户自己复制了新内容就不覆盖；
// 原本是空的就清空，不留下临时译文；还原的内容同样只在本机，并回读核对。
// 输入框没确认收下粘贴之前不还原、也不丢备份：确认后还原，或用户自己复制了新内容后放手（新内容保留）。
import Foundation

public protocol Clipboard: AnyObject {
    var changeCount: Int { get }
    /// 每一项的全部类型与数据；读不到或有一项数据读不出返回 nil。
    func snapshot() -> [[String: Data]]?
    /// 只读纯文字：别的类型读不出也不影响。
    func plainText() -> String?
    /// 清空并写入只在本机可用的文字：count 是清空那一刻取得所有权的计数，ok 是写入成功且回读一致。
    func writeLocalOnly(_ text: String) -> (count: Int, ok: Bool)
    /// 还原（只在本机）：count 是清空那一刻取得所有权的计数，ok 是写入成功且回读与备份一致。
    func restore(_ items: [[String: Data]]) -> (count: Int, ok: Bool)
    func clear()
}

extension Clipboard {
    public func plainText() -> String? {
        snapshot()?.lazy.compactMap { $0["public.utf8-plain-text"].flatMap { String(data: $0, encoding: .utf8) } }.first
    }
}

public final class ClipboardBorrow {
    /// 一次借用。所有权计数由 ClipboardBorrow 自己记（还原失败重试时会变），票据只认是哪一次。
    public struct Ticket: Equatable { let id: Int; let backup: [[String: Data]] }
    public enum Refusal: Error, Equatable {
        case busy, unreadable, changedDuringBackup, writeFailed
        /// 写入失败、放回也失败：备份还留着、借用没结束，可以用 end 重试还原或 release 放弃
        case writeFailedNotRestored(Ticket)
    }
    public enum Outcome: Equatable {
        case restored, clearedEmpty, keptUserCopy, keptTranslation
        /// 还原没成功：备份还留着、借用没结束，剪贴板还归这次借用，可以再 end 重试或 release 放弃
        case restoreFailed
    }
    private let board: Clipboard
    private var active: Int?
    private var ownCount = 0
    /// 拷贝取字：还没认领到原应用那一次拷贝（剪贴板还没被动过）
    private var awaitingCopy = false
    /// 拷贝取字：第一次看到原应用动剪贴板的时刻（可能只清空了，文字还没写进来）
    private var copySeenAt: Double?
    /// 拷贝取字：上一次来看剪贴板的时刻。新变化一定发生在它之后
    private var lastLook: Double?
    /// 同一次拷贝里先清空再写入的间隔上限（秒）
    static let burst = 0.15
    private var nextId = 0
    /// 数码世界自己造成的剪贴板变化（写入的临时译文、拷贝取字那一次、事后还原）：剪贴板历史据此跳过（#195）。
    private var ownChanges: [Int] = []
    public var busy: Bool { active != nil }
    public init(board: Clipboard) { self.board = board }

    public enum Claim: Equatable {
        case none
        /// 这个计数是借用自己造成的
        case own
        /// 正等着认领拷贝取字的那一次，现在还说不准是谁的
        case undecided
    }
    /// 剪贴板历史问：这个变化计数是不是数码世界借用剪贴板造成的。
    public func claim(on count: Int) -> Claim {
        if ownChanges.contains(count) { return .own }
        return awaitingCopy && count != ownCount ? .undecided : .none
    }
    private func own(_ count: Int) { ownChanges = ownChanges.suffix(31) + [count] }

    /// 开始借用。借用中、备份读不全、写入没成功都不借（写入失败时剪贴板若还归自己，先放回备份；放回也失败就把借用留着）。
    public func begin(_ text: String) -> Result<Ticket, Refusal> {
        guard !busy else { return .failure(.busy) }
        let before = board.changeCount
        guard let backup = board.snapshot() else { return .failure(.unreadable) }
        guard board.changeCount == before else { return .failure(.changedDuringBackup) } // 备份期间有人复制了新内容
        nextId += 1
        let ticket = Ticket(id: nextId, backup: backup)
        let write = board.writeLocalOnly(text)
        active = ticket.id
        ownCount = write.count
        own(write.count)
        guard write.ok, board.changeCount == write.count else {
            switch end(ticket) { // 被别人抢先时 end 会保留别人的内容
            case .restoreFailed: return .failure(.writeFailedNotRestored(ticket))
            default: return .failure(.writeFailed)
            }
        }
        return .success(ticket)
    }

    /// 拷贝取字（#193）：辅助功能读不到选中文字的应用，用户点了图标才借用。先备份，不写入；之后原应用响应 ⌘C 写进剪贴板，
    /// 由 claimCopy 认领那一次拷贝、读出文字，再经 end 按所有权还原（还原失败同样留着备份）。没等到拷贝就 cancelCopy，剪贴板一点没动。
    public func beginCopy() -> Result<Ticket, Refusal> {
        guard !busy else { return .failure(.busy) }
        let before = board.changeCount
        guard let backup = board.snapshot() else { return .failure(.unreadable) }
        guard board.changeCount == before else { return .failure(.changedDuringBackup) }
        nextId += 1
        let ticket = Ticket(id: nextId, backup: backup)
        active = ticket.id
        ownCount = before
        awaitingCopy = true
        copySeenAt = nil
        lastLook = nil
        return .success(ticket)
    }

    public enum CopyState: Equatable {
        case waiting
        /// 原应用拷贝了：text 是剪贴板里的纯文字（拷贝来的不是文字时为 nil）
        case copied(text: String?)
        /// 等文字期间用户自己复制了新内容：没认领，剪贴板归用户
        case userCopied
        case notActive
    }

    /// 剪贴板变了就认领为原应用的这次拷贝，读出纯文字。
    /// giveUp 为 false 时，变了但还读不到文字就继续等：有的应用先清空、隔一会儿才写文字，或紧接着分几次写。
    /// 紧跟第一次变化（burst 秒内）的新变化算同一次拷贝；再晚的当成用户自己复制的，不认领、不翻译、不覆盖，历史照记。
    /// 晚不晚按「上一次来看时还没变」推算，不按看到的时刻：主线程卡住、来得晚时，仍算原应用的。
    /// 到点传 true：仍没有文字就按「拷贝来的不是文字」了结，剪贴板没变过则仍返回 waiting，由调用方取消。
    public func claimCopy(_ ticket: Ticket, giveUp: Bool = true, at time: Double = ProcessInfo.processInfo.systemUptime) -> CopyState {
        guard active == ticket.id, awaitingCopy else { return .notActive }
        defer { lastLook = time }
        let now = board.changeCount
        if now != ownCount {
            if let seen = copySeenAt, let lastLook, lastLook - seen > Self.burst {
                awaitingCopy = false
                return .userCopied
            }
            ownCount = now
            own(now)
            copySeenAt = copySeenAt ?? time
        }
        guard copySeenAt != nil else { return .waiting }
        let text = board.plainText()
        if board.changeCount != now, !giveUp { return .waiting } // 读的时候又变了：下一次再读
        let hasText = !(text ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        guard hasText || giveUp else { return .waiting }
        awaitingCopy = false
        return .copied(text: text)
    }

    /// 没等到拷贝：结束借用，剪贴板没动过所以不还原（动过的要用 claimCopy(giveUp: true) 了结再 end）。
    public func cancelCopy(_ ticket: Ticket) {
        guard active == ticket.id, awaitingCopy else { return }
        awaitingCopy = false
        active = nil
    }

    /// 剪贴板还归不归这次借用。
    public func stillOwned(_ ticket: Ticket) -> Bool { active == ticket.id && board.changeCount == ownCount }

    /// 结束借用并还原：剪贴板还归自己才还原，否则保留别人（用户）新复制的内容。
    /// 还原失败不丢备份：借用留着，所有权改认还原时取得的计数，可以再调 end 重试或 release 放弃。
    @discardableResult public func end(_ ticket: Ticket) -> Outcome {
        guard active == ticket.id else { return .keptUserCopy } // 这次借用已经了结
        if awaitingCopy, copySeenAt == nil { cancelCopy(ticket); return .keptUserCopy } // 拷贝取字还没认领到拷贝：剪贴板没动过
        awaitingCopy = false
        guard board.changeCount == ownCount else { active = nil; return .keptUserCopy }
        if ticket.backup.isEmpty { board.clear(); active = nil; return .clearedEmpty }
        let put = board.restore(ticket.backup)
        own(put.count)
        if put.ok { active = nil; return .restored }
        guard board.changeCount == put.count else { active = nil; return .keptUserCopy } // 还原途中别人写了：保留别人的
        ownCount = put.count
        return .restoreFailed
    }

    /// 用户选了「保留译文」或明确放弃原内容：结束借用，不还原。
    @discardableResult public func release(_ ticket: Ticket) -> Outcome {
        if active == ticket.id { active = nil; awaitingCopy = false }
        return .keptTranslation
    }
}

/// 借出去还没了结的那一次（等输入框确认、等用户选，或还原失败等重试）。菜单栏和退出前都经它了结。
public final class PendingClipboard {
    public enum QuitChoice { case restore, keep, cancel }
    public let borrow: ClipboardBorrow
    public private(set) var ticket: ClipboardBorrow.Ticket?
    /// 还原试过没成功：原内容仍暂存着，等用户重试或放弃
    public private(set) var restoreFailed = false
    public init(borrow: ClipboardBorrow) { self.borrow = borrow }

    public func hold(_ ticket: ClipboardBorrow.Ticket, restoreFailed: Bool = false) {
        self.ticket = ticket
        self.restoreFailed = restoreFailed
    }

    /// 还有没了结的借用（剪贴板已被用户的新内容占了就了结，新内容保留）。
    public var isPending: Bool { refresh(); return ticket != nil }

    public func refresh() {
        guard let t = ticket, !borrow.stillOwned(t) else { return }
        borrow.end(t)
        clear()
    }

    /// 还原原来的剪贴板。失败时照旧留着，可以再试。
    @discardableResult public func restore() -> ClipboardBorrow.Outcome? {
        guard let t = ticket else { return nil }
        let outcome = borrow.end(t)
        if outcome == .restoreFailed { restoreFailed = true } else { clear() }
        return outcome
    }

    /// 保留译文（还原失败后则是明确放弃原内容）。
    public func keep() {
        guard let t = ticket else { return }
        borrow.release(t)
        clear()
    }

    /// 退出前了结：问用户（参数是上次还原是否失败），还原失败就再问，直到了结或取消退出。返回能否退出。
    public func settleBeforeQuit(ask: (_ restoreFailed: Bool) -> QuitChoice) -> Bool {
        while isPending {
            switch ask(restoreFailed) {
            case .restore: restore()
            case .keep: keep()
            case .cancel: return false
            }
        }
        return true
    }

    private func clear() { ticket = nil; restoreFailed = false }
}
