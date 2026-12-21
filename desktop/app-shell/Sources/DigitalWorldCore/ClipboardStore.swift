// 剪贴板历史的本机存储（#195）：系统自带的 SQLite，一个文件，只有本人可读。
// Maccy 用 SwiftData，它的宏只随完整 Xcode 提供，本机 Command Line Tools 编不了，所以这一层自己写。
// 删除即抹掉（secure_delete），不留日志文件残留；清空后收缩文件。
import Foundation
import SQLite3

public struct ClipItem: Equatable {
    public let id: Int64
    public let kind: ClipKind
    public let title: String
    public let app: String?
    public let appName: String?
    public let firstAt: Double
    public let lastAt: Double
    public let copies: Int
    public let pinned: Bool
    public let thumb: Data?
}

public final class ClipStore {
    public struct Failure: Error, CustomStringConvertible { public let description: String }
    private var db: OpaquePointer?
    private static let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

    /// path 为 ":memory:" 时只在内存里（单测用）。
    public init(path: String) throws {
        if path != ":memory:" {
            let dir = (path as NSString).deletingLastPathComponent
            try FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
            try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: dir)
            if !FileManager.default.fileExists(atPath: path) {
                guard FileManager.default.createFile(atPath: path, contents: nil, attributes: [.posixPermissions: 0o600]) else {
                    throw Failure(description: "建不了剪贴板历史文件")
                }
            }
            try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: path)
        }
        guard sqlite3_open_v2(path, &db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, nil) == SQLITE_OK else {
            let message = db.map { String(cString: sqlite3_errmsg($0)) } ?? "打不开"
            sqlite3_close(db); db = nil
            throw Failure(description: message)
        }
        do {
            try exec("PRAGMA secure_delete=ON"); try exec("PRAGMA journal_mode=TRUNCATE"); try exec("PRAGMA foreign_keys=ON")
            let version = try rows("PRAGMA user_version") { Int(sqlite3_column_int64($0, 0)) }.first ?? 0
            guard version <= 1 else { throw Failure(description: "剪贴板历史是更新版本的数码世界写的，这一版读不了") }
            try transaction {
                try exec("""
                    CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, title TEXT NOT NULL,
                      search TEXT NOT NULL, app TEXT, app_name TEXT, first_at REAL NOT NULL, last_at REAL NOT NULL,
                      copies INTEGER NOT NULL, pinned INTEGER NOT NULL DEFAULT 0, digest TEXT NOT NULL UNIQUE, thumb BLOB)
                    """)
                try exec("""
                    CREATE TABLE IF NOT EXISTS contents(item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
                      pos INTEGER NOT NULL, type TEXT NOT NULL, value BLOB NOT NULL, PRIMARY KEY(item_id, pos))
                    """)
                try exec("PRAGMA user_version=1")
            }
        } catch {
            sqlite3_close(db); db = nil
            throw error
        }
    }
    deinit { sqlite3_close(db) }

    /// 记一条：同一内容已经有了就并成一条、移到最前，固定状态和第一次复制的时间照留。
    @discardableResult public func add(_ c: ClipCapture, app: String?, appName: String?, thumb: Data?, at now: Double) throws -> Int64 {
        var id: Int64 = 0
        try transaction {
            if let old = try rows("SELECT id FROM items WHERE digest=?", [c.digest], { sqlite3_column_int64($0, 0) }).first {
                id = old
                let kept = ClipRules.merged(existing: try contents(id: old), new: c.contents)
                try run("UPDATE items SET last_at=?, copies=copies+1, app=?, app_name=? WHERE id=?", [now, app, appName, old])
                if kept == c.contents { try write(kept, to: old) }
            } else {
                try run("INSERT INTO items(kind,title,search,app,app_name,first_at,last_at,copies,digest,thumb) VALUES(?,?,?,?,?,?,?,1,?,?)",
                        [c.kind.rawValue, c.title, c.search, app, appName, now, now, c.digest, thumb])
                id = sqlite3_last_insert_rowid(db)
                try write(c.contents, to: id)
            }
            try trim(now: now)
        }
        return id
    }

    /// 过期（30 天）和超出条数（500）的清掉；固定的不清。
    public func prune(now: Double) throws { try transaction { try trim(now: now) } }
    private func trim(now: Double) throws {
        try run("DELETE FROM items WHERE pinned=0 AND last_at<?", [now - ClipRules.maxAge])
        try run("DELETE FROM items WHERE pinned=0 AND id NOT IN (SELECT id FROM items WHERE pinned=0 ORDER BY last_at DESC, id DESC LIMIT ?)", [ClipRules.maxItems])
    }

    /// 固定的在前，其余按最近复制倒序。total 是搜到的总条数，items 最多给 limit 条。
    public func list(query: String, limit: Int) throws -> (total: Int, items: [ClipItem]) {
        let hits = try rows("SELECT id,search,app_name FROM items ORDER BY pinned DESC, last_at DESC, id DESC") {
            (id: sqlite3_column_int64($0, 0), text: Self.text($0, 1) ?? "", app: Self.text($0, 2) ?? "")
        }.filter { ClipRules.matches("\($0.text)\n\($0.app)", query: query) }
        return (hits.count, try hits.prefix(max(0, limit)).compactMap { try item(id: $0.id) })
    }

    public func item(id: Int64) throws -> ClipItem? {
        try rows("SELECT id,kind,title,app,app_name,first_at,last_at,copies,pinned,thumb FROM items WHERE id=?", [id]) { s in
            ClipItem(id: sqlite3_column_int64(s, 0), kind: ClipKind(rawValue: Self.text(s, 1) ?? "") ?? .text, title: Self.text(s, 2) ?? "",
                     app: Self.text(s, 3), appName: Self.text(s, 4), firstAt: sqlite3_column_double(s, 5), lastAt: sqlite3_column_double(s, 6),
                     copies: Int(sqlite3_column_int64(s, 7)), pinned: sqlite3_column_int64(s, 8) != 0, thumb: Self.blob(s, 9))
        }.first
    }

    public func contents(id: Int64) throws -> [ClipContent] {
        try rows("SELECT type,value FROM contents WHERE item_id=? ORDER BY pos", [id]) {
            ClipContent(type: Self.text($0, 0) ?? "", value: Self.blob($0, 1) ?? Data())
        }
    }

    /// 从历史里用了一次：移到最前，不算又复制一次。
    public func touch(id: Int64, at now: Double) throws { try run("UPDATE items SET last_at=? WHERE id=?", [now, id]) }
    public func pin(id: Int64, _ on: Bool) throws { try run("UPDATE items SET pinned=? WHERE id=?", [on ? 1 : 0, id]) }
    public func delete(id: Int64) throws { try run("DELETE FROM items WHERE id=?", [id]) }

    /// 清空全部（含固定的），并收缩文件。
    public func clear() throws {
        try exec("DELETE FROM items")
        try exec("VACUUM")
    }

    public func counts() throws -> (total: Int, pinned: Int) {
        try rows("SELECT count(*), coalesce(sum(pinned),0) FROM items") { (Int(sqlite3_column_int64($0, 0)), Int(sqlite3_column_int64($0, 1))) }.first ?? (0, 0)
    }

    // MARK: SQLite

    private func write(_ contents: [ClipContent], to id: Int64) throws {
        try run("DELETE FROM contents WHERE item_id=?", [id])
        for (i, c) in contents.enumerated() { try run("INSERT INTO contents VALUES(?,?,?,?)", [id, i, c.type, c.value]) }
    }
    private func fail() -> Failure { Failure(description: String(cString: sqlite3_errmsg(db))) }
    private func exec(_ sql: String) throws { guard sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK else { throw fail() } }
    private func transaction(_ body: () throws -> Void) throws {
        try exec("BEGIN IMMEDIATE")
        do { try body(); try exec("COMMIT") } catch { sqlite3_exec(db, "ROLLBACK", nil, nil, nil); throw error }
    }
    private func run(_ sql: String, _ values: [Any?] = []) throws { _ = try rows(sql, values) { _ in () } }
    private func rows<T>(_ sql: String, _ values: [Any?] = [], _ map: (OpaquePointer) throws -> T) throws -> [T] {
        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK, let s = statement else { throw fail() }
        defer { sqlite3_finalize(s) }
        for (i, value) in values.enumerated() {
            let n = Int32(i + 1), ok: Int32
            switch value {
            case nil: ok = sqlite3_bind_null(s, n)
            case let v as Int: ok = sqlite3_bind_int64(s, n, Int64(v))
            case let v as Int64: ok = sqlite3_bind_int64(s, n, v)
            case let v as Double: ok = sqlite3_bind_double(s, n, v)
            case let v as String: ok = sqlite3_bind_text(s, n, v, -1, Self.transient)
            case let v as Data: ok = v.withUnsafeBytes { sqlite3_bind_blob(s, n, $0.baseAddress, Int32(v.count), Self.transient) }
            default: throw Failure(description: "不支持的参数类型")
            }
            guard ok == SQLITE_OK else { throw fail() }
        }
        var out: [T] = []
        while true {
            switch sqlite3_step(s) {
            case SQLITE_ROW: out.append(try map(s))
            case SQLITE_DONE: return out
            default: throw fail()
            }
        }
    }
    private static func text(_ s: OpaquePointer, _ i: Int32) -> String? { sqlite3_column_text(s, i).map { String(cString: $0) } }
    private static func blob(_ s: OpaquePointer, _ i: Int32) -> Data? {
        guard sqlite3_column_type(s, i) != SQLITE_NULL else { return nil }
        guard let p = sqlite3_column_blob(s, i) else { return Data() }
        return Data(bytes: p, count: Int(sqlite3_column_bytes(s, i)))
    }
}

/// 历史库加上出错记录（#195）：写不进、删不掉的说明一直留到下一次写成功，不会被紧接着的一次读取成功盖掉。
public final class ClipVault {
    private var store: ClipStore?
    private var openError: String?, writeError: String?, readError: String?
    public var error: String? { openError ?? writeError ?? readError }

    public init(path: String) {
        do { store = try ClipStore(path: path) } catch { openError = "剪贴板历史打不开：\(error)" }
    }
    public func read<T>(_ body: (ClipStore) throws -> T) -> T? {
        guard let store else { return nil }
        do { let value = try body(store); readError = nil; return value } catch {
            readError = "剪贴板历史读取出错：\(error)"
            return nil
        }
    }
    /// 返回写成功没有。
    @discardableResult public func write(_ body: (ClipStore) throws -> Void) -> Bool {
        guard let store else { return false }
        do { try body(store); writeError = nil; return true } catch {
            writeError = "剪贴板历史写入出错：\(error)"
            return false
        }
    }
}
