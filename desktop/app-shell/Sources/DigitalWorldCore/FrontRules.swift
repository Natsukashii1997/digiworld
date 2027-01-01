// 工具轮盘对眼前那个应用做的事（#240）里的判定：窗口标题里哪段是网页名、收藏按钮按下去之后算什么结果、访达路径栏里哪段是当前文件夹。纯逻辑，便于单测。
import Foundation

public enum FrontRules {
    /// 浏览器把应用名、个人资料名接在窗口标题后面：从最后一个「 - 应用名」起去掉。没有就原样。
    public static func pageTitle(window: String, app: String) -> String {
        let marks = [" - ", " – ", " — "].compactMap { window.range(of: $0 + app, options: .backwards)?.lowerBound }
        return (marks.max().map { String(window[..<$0]) } ?? window).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// 收藏插件把进度写进按钮的读屏文字：「收藏：已收藏」取冒号后面那段；还没按过的只有「收藏」，算没有进度。
    public static func progress(_ label: String?) -> String {
        guard let label, let mark = label.range(of: "：") else { return "" }
        return String(label[mark.upperBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    public enum Press: Equatable { case wait, done(String), ignored }
    /// 按下去之后隔一会儿看一次。before 是按之前写着什么，moved 是按了以后变过没有，elapsed 是按了多久（秒）。
    public static func press(before: String, now: String, moved: Bool, elapsed: Double) -> Press {
        let busy = now.hasPrefix("正在")
        if busy { return elapsed < 20 ? .wait : .done(now) } // 视频要存很久：不一直等，结果看网页
        if moved || now != before { return .done(now) }
        if elapsed < 3 { return .wait }
        return now.isEmpty || now.hasPrefix("已") ? .ignored : .done(now) // 同一个原因又失败一次，照样报出来
    }

    /// 访达路径栏从左到右是一层层的文件夹，选中文件时末尾还多一段文件：名字和窗口标题一样的那段（从右往左第一个）是当前文件夹。
    public static func folder(title: String, path: [URL], name: (URL) -> String) -> URL? {
        path.last { name($0) == title }
    }

    /// 主窗口里点到的外部链接能不能交给系统打开。磁盘瘦身的「直接清」、一键收录的「收下」只能由轮盘来发，网页里出现的一律不转交：它们认的是发送方，转交就成了替网页点。
    public static func mayOpen(_ url: URL) -> Bool {
        switch url.scheme?.lowercased() {
        case "diskslim": return url.host?.lowercased() == "panel"
        case collectScheme: return false
        default: return true
        }
    }

    /// 一键收录（#265）：轮盘只在飞书里给这一格。应用认它登记的链接类型，不认名字和编号。
    public static let feishu = "com.bytedance.macos.feishu", collectScheme = "materialsnap"
    /// 从指着的元素往上到窗口，落在哪条飞书消息里：返回 19 位编号；不在消息里返回 none；认不准返回 nil。
    public static func message(_ chain: [(classes: [String], id: String?)]) -> String? {
        let rows = chain.filter { one in ["message-item", "js-message-item"].allSatisfy { name in one.classes.contains { $0.lowercased() == name } } }
        guard let row = rows.first else { return "none" }
        guard rows.count == 1, let id = row.id, id.count == 19, id.allSatisfy({ $0.isASCII && $0.isNumber }) else { return nil }
        return id
    }
    public static func takes(_ scheme: String, info: [String: Any]?) -> Bool {
        (info?["CFBundleURLTypes"] as? [[String: Any]] ?? []).contains { ($0["CFBundleURLSchemes"] as? [String] ?? []).contains { $0.lowercased() == scheme } }
    }
}
