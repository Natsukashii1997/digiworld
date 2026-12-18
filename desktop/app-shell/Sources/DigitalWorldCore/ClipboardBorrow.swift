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
    /// 清空并写入只在本机可用的文字：count 是清空那一刻取得所有权的计数，ok 是写入成功且回读一致。
    func writeLocalOnly(_ text: String) -> (count: Int, ok: Bool)
    /// 还原（只在本机），回读与备份一致才返回 true。
    func restore(_ items: [[String: Data]]) -> Bool
    func clear()
}

public final class ClipboardBorrow {
    public struct Ticket: Equatable { let backup: [[String: Data]]; let ownCount: Int }
    public enum Refusal: Error, Equatable { case busy, unreadable, changedDuringBackup, writeFailed, writeFailedNotRestored }
    public enum Outcome: Equatable { case restored, restoreFailed, clearedEmpty, keptUserCopy, keptTranslation }
    private let board: Clipboard
    public private(set) var busy = false
    public init(board: Clipboard) { self.board = board }

    /// 开始借用。借用中、备份读不全、写入没成功都不借（写入失败时剪贴板若还归自己，先放回备份）。
    public func begin(_ text: String) -> Result<Ticket, Refusal> {
        guard !busy else { return .failure(.busy) }
        let before = board.changeCount
        guard let backup = board.snapshot() else { return .failure(.unreadable) }
        guard board.changeCount == before else { return .failure(.changedDuringBackup) } // 备份期间有人复制了新内容
        let write = board.writeLocalOnly(text)
        guard write.ok, board.changeCount == write.count else {
            guard board.changeCount == write.count else { return .failure(.writeFailed) } // 被别人抢先：保留别人的
            return putBack(backup) == .restoreFailed ? .failure(.writeFailedNotRestored) : .failure(.writeFailed)
        }
        busy = true
        return .success(Ticket(backup: backup, ownCount: write.count))
    }

    /// 剪贴板还归不归这次借用。
    public func stillOwned(_ ticket: Ticket) -> Bool { board.changeCount == ticket.ownCount }

    /// 目标应用已经收下粘贴、粘贴前发现目标变了要中止、或用户已复制新内容：剪贴板还归自己才还原。
    @discardableResult public func end(_ ticket: Ticket) -> Outcome {
        defer { busy = false }
        guard board.changeCount == ticket.ownCount else { return .keptUserCopy }
        return putBack(ticket.backup)
    }

    /// 用户选了「保留译文」：结束借用，不还原。
    @discardableResult public func release(_ ticket: Ticket) -> Outcome {
        busy = false
        return .keptTranslation
    }

    @discardableResult private func putBack(_ backup: [[String: Data]]) -> Outcome {
        if backup.isEmpty { board.clear(); return .clearedEmpty }
        return board.restore(backup) ? .restored : .restoreFailed
    }
}
