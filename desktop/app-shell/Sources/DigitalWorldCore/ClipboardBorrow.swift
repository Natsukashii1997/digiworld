// 替换时辅助功能写不回去，才临时借用剪贴板粘贴。规矩（PRD v2 A2「之前剪贴板里的内容还在」）：
// 同一时间只借一次；写入的临时内容只在本机（不参与通用剪贴板）；还原前核对变化计数，
// 期间用户自己复制了新内容就不覆盖；原本是空的就清空，不留下临时译文。
import Foundation

public protocol Clipboard: AnyObject {
    var changeCount: Int { get }
    /// 每一项的全部类型与数据。
    func snapshot() -> [[String: Data]]
    /// 写入只在本机可用的文字，返回写入后的变化计数。
    func writeLocalOnly(_ text: String) -> Int
    func restore(_ items: [[String: Data]])
    func clear()
}

public final class ClipboardBorrow {
    public struct Ticket { let backup: [[String: Data]]; let ownCount: Int }
    public enum Outcome: Equatable { case restored, clearedEmpty, keptUserCopy }
    private let board: Clipboard
    public private(set) var busy = false
    public init(board: Clipboard) { self.board = board }

    /// 开始借用：已在借用中返回 nil（不并发）。
    public func begin(_ text: String) -> Ticket? {
        guard !busy else { return nil }
        busy = true
        let backup = board.snapshot()
        return Ticket(backup: backup, ownCount: board.writeLocalOnly(text))
    }

    @discardableResult public func end(_ ticket: Ticket) -> Outcome {
        defer { busy = false }
        guard board.changeCount == ticket.ownCount else { return .keptUserCopy }
        if ticket.backup.isEmpty { board.clear(); return .clearedEmpty }
        board.restore(ticket.backup)
        return .restored
    }
}
