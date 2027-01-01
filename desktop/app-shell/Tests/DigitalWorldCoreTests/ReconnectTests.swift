// 主窗口连不上服务时的重连规则（#264）。
import Foundation
import Testing
@testable import DigitalWorldCore

@Suite struct ReconnectTests {
    @Test func serviceDownCounts() {
        for code in [NSURLErrorCannotConnectToHost, NSURLErrorTimedOut, NSURLErrorNetworkConnectionLost] {
            #expect(ReconnectRules.offline(domain: NSURLErrorDomain, code: code))
        }
    }
    @Test func supersededAndDownloadsDoNot() {
        #expect(!ReconnectRules.offline(domain: NSURLErrorDomain, code: NSURLErrorCancelled))
        #expect(!ReconnectRules.offline(domain: "WebKitErrorDomain", code: 102)) // 转成下载时 WebKit 报的「加载被中断」
    }
    @Test func waitsGrowThenHold() {
        #expect((1...6).map(ReconnectRules.wait) == [1, 2, 4, 5, 5, 5])
        #expect(ReconnectRules.wait(failures: 100_000) == 5)
        #expect(ReconnectRules.wait(failures: 0) == 1)
    }
}
