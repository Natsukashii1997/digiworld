// 退出指令是谁发的，决定真退出还是只收起窗口（#245）。
import Testing
@testable import DigitalWorldCore

@Suite struct QuitTests {
    @Test func dockOnlyTucks() { #expect(QuitRules.tucks(sender: "com.apple.dock")) }
    @Test func othersStillQuit() {
        // 菜单和 ⌘Q、关机和注销、系统设置的「退出并重新打开」、装机脚本
        for sender in [nil, "com.apple.loginwindow", "com.apple.systempreferences", "com.apple.osascript", "", "com.apple.dock.extra"] { #expect(!QuitRules.tucks(sender: sender)) }
    }
}
