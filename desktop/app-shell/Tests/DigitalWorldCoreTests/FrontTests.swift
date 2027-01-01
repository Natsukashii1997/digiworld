// 工具轮盘对眼前应用做的事（#240）：网页标题、收藏按钮的结果、访达当前文件夹、哪些外部链接不转交。
import Foundation
import Testing
@testable import DigitalWorldCore

@Suite struct FrontTests {
    @Test func pageTitleDropsTheBrowserName() {
        #expect(FrontRules.pageTitle(window: "合成网页 - Google Chrome - 用户甲", app: "Google Chrome") == "合成网页")
        #expect(FrontRules.pageTitle(window: "怎么用 - Google Chrome 截图 - Google Chrome", app: "Google Chrome") == "怎么用 - Google Chrome 截图")
        #expect(FrontRules.pageTitle(window: "合成网页 — Firefox", app: "Firefox") == "合成网页")
        #expect(FrontRules.pageTitle(window: "合成网页", app: "Safari") == "合成网页")
    }

    @Test func progressIsTheTextAfterTheColon() {
        #expect(FrontRules.progress("收藏：已收藏") == "已收藏")
        #expect(FrontRules.progress("收藏并添加Get笔记：已收藏，GET状态请到同卡解析页查看") == "已收藏，GET状态请到同卡解析页查看")
        #expect(FrontRules.progress("收藏") == "" && FrontRules.progress(nil) == "")
    }

    @Test func pressWaitsUntilTheButtonSaysHowItWent() {
        #expect(FrontRules.press(before: "", now: "", moved: false, elapsed: 1) == .wait)
        #expect(FrontRules.press(before: "", now: "正在收藏…", moved: false, elapsed: 2) == .wait)
        #expect(FrontRules.press(before: "", now: "已收藏", moved: true, elapsed: 4) == .done("已收藏"))
        #expect(FrontRules.press(before: "", now: "正在收藏…", moved: true, elapsed: 21) == .done("正在收藏…"), "视频存得久，不一直等")
        #expect(FrontRules.press(before: "", now: "请先打开数码世界", moved: false, elapsed: 0.3) == .done("请先打开数码世界"))
    }

    @Test func pressDoesNotReportTheLastResultAsThisOne() {
        #expect(FrontRules.press(before: "已收藏", now: "已收藏", moved: false, elapsed: 1) == .wait, "上一次留下的字")
        #expect(FrontRules.press(before: "已收藏", now: "已收藏", moved: true, elapsed: 2) == .done("已收藏"))
        #expect(FrontRules.press(before: "已收藏", now: "已收藏", moved: false, elapsed: 3) == .ignored)
        #expect(FrontRules.press(before: "", now: "", moved: false, elapsed: 3) == .ignored)
        #expect(FrontRules.press(before: "当前作品尚在加载，请稍后再试", now: "当前作品尚在加载，请稍后再试", moved: false, elapsed: 3) == .done("当前作品尚在加载，请稍后再试"))
    }

    @Test func folderIsTheSegmentNamedLikeTheWindow() {
        let path = ["/", "/用户", "/用户/甲", "/用户/甲/资料", "/用户/甲/资料/甲"].map { URL(fileURLWithPath: $0) }
        #expect(FrontRules.folder(title: "资料", path: path) { $0.lastPathComponent }?.path == "/用户/甲/资料", "末尾那段是选中的文件")
        #expect(FrontRules.folder(title: "甲", path: Array(path.prefix(3))) { $0.lastPathComponent }?.path == "/用户/甲")
        #expect(FrontRules.folder(title: "最近使用", path: path) { $0.lastPathComponent } == nil)
        #expect(FrontRules.folder(title: "下载", path: [URL(fileURLWithPath: "/用户/甲/Downloads")]) { _ in "下载" }?.lastPathComponent == "Downloads", "按访达显示的名字比")
    }

    @Test func pagesCannotAskDiskSlimToClean() throws {
        for text in ["diskslim://clean/picked?x=1", "DISKSLIM://Clean/picked", "diskslim:clean"] { #expect(!FrontRules.mayOpen(try #require(URL(string: text))), "\(text)") }
        for text in ["diskslim://panel/toggle?x=1", "https://example.com", "mailto:a@example.com"] { #expect(FrontRules.mayOpen(try #require(URL(string: text))), "\(text)") }
    }

    @Test func pagesCannotAskForACapture() throws {
        for text in ["materialsnap://capture?x=1&y=2", "MaterialSnap://capture", "materialsnap:capture"] { #expect(!FrontRules.mayOpen(try #require(URL(string: text))), "\(text)") }
    }

    @Test func pointedMessageIsPinnedByItsNumber() {
        let id = "1234567890123456789", row = (classes: ["Message-Item", "js-message-item"], id: Optional(id)), plain = (classes: ["text"], id: String?.none)
        #expect(FrontRules.message([plain, row, plain]) == id)
        #expect(FrontRules.message([plain, (classes: ["message-item"], id: id)]) == "none", "指着文档或空白")
        #expect(FrontRules.message([]) == "none")
        #expect(FrontRules.message([row, row]) == nil, "套着两条，认不准")
        for bad in [nil, "", "123", "12345678901234567a9", "１234567890123456789"] { #expect(FrontRules.message([(classes: row.classes, id: bad)]) == nil) }
    }

    @Test func collectorIsKnownByItsLinkType() {
        func info(_ schemes: [String]) -> [String: Any] { ["CFBundleURLTypes": [["CFBundleURLSchemes": ["other"]], ["CFBundleURLSchemes": schemes]]] }
        #expect(FrontRules.takes("materialsnap", info: info(["MaterialSnap"])))
        #expect(!FrontRules.takes("materialsnap", info: info(["diskslim"])))
        #expect(!FrontRules.takes("materialsnap", info: [:]) && !FrontRules.takes("materialsnap", info: nil), "没登记链接的应用不算")
    }
}
