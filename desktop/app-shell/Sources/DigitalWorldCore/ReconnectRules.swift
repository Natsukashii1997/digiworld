import Foundation

/// 主窗口连不上常驻服务时怎么重连（#264）。开机时应用常比服务先起来，第一次加载会落空。
public enum ReconnectRules {
    /// 这次加载失败算不算连不上服务。被新的加载顶掉、转成下载的都不算，原来的页面要留着。
    public static func offline(domain: String, code: Int) -> Bool { domain == NSURLErrorDomain && code != NSURLErrorCancelled }
    /// 连续失败 failures 次之后，隔几秒再试：1、2、4 秒，之后每 5 秒一次。只连本机，不用拉得更长。
    public static func wait(failures: Int) -> TimeInterval { min(pow(2, Double(max(failures, 1) - 1)), 5) }
}
