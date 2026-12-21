// 剪贴板历史写不进、删不掉时要说出来（#195 自审发现）：失败说明不能被紧接着的一次读取成功盖掉。
import Foundation
import SQLite3
import Testing
@testable import DigitalWorldCore

@Suite struct ClipVaultTests {
    private func capture(_ s: String) -> ClipCapture { ClipRules.capture(items: [([ClipType.string], { _ in Data(s.utf8) })])! }

    @Test func writeFailureSurvivesReadsUntilAWriteWorks() throws {
        let dir = NSTemporaryDirectory() + "clip-\(UUID().uuidString)"
        let vault = ClipVault(path: dir + "/history.sqlite")
        defer { try? FileManager.default.removeItem(atPath: dir) }
        #expect(vault.write { try $0.add(capture("第一条"), app: nil, appName: nil, thumb: nil, at: 1) } && vault.error == nil)
        let id = try #require(vault.read { try $0.list(query: "", limit: 1).items.first?.id } ?? nil)

        var other: OpaquePointer? // 另一个连接占住写锁：写入失败，读取照常
        defer { sqlite3_close(other) }
        #expect(sqlite3_open(dir + "/history.sqlite", &other) == SQLITE_OK && sqlite3_exec(other, "BEGIN IMMEDIATE", nil, nil, nil) == SQLITE_OK)
        #expect(!vault.write { try $0.delete(id: id) }, "删除没成功要如实返回")
        #expect(vault.read { try $0.counts().total } == 1, "还能读")
        #expect(vault.error?.contains("写入出错") == true, "读成功不能把写失败盖掉")

        #expect(sqlite3_exec(other, "ROLLBACK", nil, nil, nil) == SQLITE_OK)
        #expect(vault.write { try $0.delete(id: id) } && vault.error == nil, "写成功后说明才消失")
        #expect(vault.read { try $0.counts().total } == 0)
    }

    @Test func openFailureStays() {
        let vault = ClipVault(path: "/dev/null/history.sqlite")
        #expect(!vault.write { try $0.clear() } && vault.read { try $0.counts().total } == nil)
        #expect(vault.error?.contains("打不开") == true)
    }
}
