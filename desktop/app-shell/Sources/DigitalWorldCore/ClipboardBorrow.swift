// 替换时辅助功能明确没写进去，才临时借用剪贴板粘贴。规矩（PRD v2 A2「之前剪贴板里的内容还在」）：
// 同一时间只借一次；备份读不全就不借；写入的临时内容只在本机（不参与通用剪贴板），以清空那一刻的变化计数认领所有权，
// 写入失败或被别人抢先就不当成自己的；还原前核对变化计数，期间用户自己复制了新内容就不覆盖；
// 原本是空的就清空，不留下临时译文；还原的内容同样只在本机，并回读核对。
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
    public enum Refusal: Error, Equatable { case busy, unreadable, writeFailed }
    public enum Outcome: Equatable { case restored, restoreFailed, clearedEmpty, keptUserCopy, abandoned }
    private let board: Clipboard
    public private(set) var busy = false
    public init(board: Clipboard) { self.board = board }

    /// 开始借用。借用中、备份读不全、写入没成功都不借（写入失败时剪贴板若还归自己，先放回备份）。
    public func begin(_ text: String) -> Result<Ticket, Refusal> {
        guard !busy else { return .failure(.busy) }
        guard let backup = board.snapshot() else { return .failure(.unreadable) }
        let write = board.writeLocalOnly(text)
        guard write.ok, board.changeCount == write.count else {
            if board.changeCount == write.count { putBack(backup) }
            return .failure(.writeFailed)
        }
        busy = true
        return .success(Ticket(backup: backup, ownCount: write.count))
    }

    /// 目标应用已经处理了粘贴：剪贴板还归自己才还原。
    @discardableResult public func end(_ ticket: Ticket) -> Outcome {
        defer { busy = false }
        guard board.changeCount == ticket.ownCount else { return .keptUserCopy }
        return putBack(ticket.backup)
    }

    /// 目标应用一直没处理粘贴：不还原（免得它晚些时候把旧内容粘进去），只结束借用。
    @discardableResult public func abandon(_ ticket: Ticket) -> Outcome {
        busy = false
        return .abandoned
    }

    @discardableResult private func putBack(_ backup: [[String: Data]]) -> Outcome {
        if backup.isEmpty { board.clear(); return .clearedEmpty }
        return board.restore(backup) ? .restored : .restoreFailed
    }
}
