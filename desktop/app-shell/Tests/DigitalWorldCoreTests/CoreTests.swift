// 划词判定逻辑的回归（issue 190，ChatGPT 第 1 轮 P1-01、03、04、06、07 与 P1-02 的失败路径）。
// 本机 Command Line Tools 只带 swift-testing，所以用 Testing 而不是 XCTest。
import Foundation
import Testing
@testable import DigitalWorldCore

@Suite struct LanguageDirectionTests {
    @Test func japaneseWithKanjiGoesToChinese() {
        #expect(LanguageDirection.decide("明日は東京で会議です。") == ("ja", "zh-Hans"))
        #expect(LanguageDirection.decide("今日は晴れです") == ("ja", "zh-Hans"))
    }
    @Test func koreanGoesToChinese() {
        #expect(LanguageDirection.decide("안녕하세요 회의는 내일입니다").target == "zh-Hans")
    }
    @Test func chineseGoesToEnglish() {
        #expect(LanguageDirection.decide("今晚七点开会") == ("zh-Hans", "en"))
        #expect(LanguageDirection.decide("好").target == "en", "短中文")
        #expect(LanguageDirection.decide("这个 bug 明天修").target == "en", "中英混排、中文为主")
    }
    @Test func englishAndOthersGoToChinese() {
        #expect(LanguageDirection.decide("The quick brown fox jumps over the lazy dog.") == ("en", "zh-Hans"))
        #expect(LanguageDirection.decide("Bonjour, la réunion est demain matin.").target == "zh-Hans")
    }
}

@Suite struct LanguageVariantTests {
    let supported = ["en-US", "en-GB", "zh-Hans-CN", "zh-Hant-TW", "ja-JP"]
    // 照本机 12-18 实测：只下了「英语（英国）」和「中文（普通话，简体）」，en 报没装、en-GB 已装
    func installed(_ s: String, _ t: String) async -> Bool {
        let pairs: Set<String> = ["zh-Hans>en-GB", "en-GB>zh-Hans", "en-GB>zh-Hans-CN", "zh-Hans-CN>en-GB"]
        return pairs.contains("\(s)>\(t)")
    }
    @Test func usesInstalledEnglishVariant() async {
        let a = await LanguageVariants.pick(source: "en", target: "zh-Hans", supported: supported, installed: installed)
        #expect(a?.source == "en-GB" && a?.target == "zh-Hans")
        let b = await LanguageVariants.pick(source: "zh-Hans", target: "en", supported: supported, installed: installed)
        #expect(b?.source == "zh-Hans" && b?.target == "en-GB")
    }
    @Test func neverSwapsSimplifiedForTraditional() {
        #expect(LanguageVariants.family("zh-Hans") != LanguageVariants.family("zh-Hant-TW"))
        #expect(LanguageVariants.family("en") == LanguageVariants.family("en-GB"))
    }
    @Test func nothingInstalledGivesNil() async {
        let none = await LanguageVariants.pick(source: "ja", target: "zh-Hans", supported: supported, installed: installed)
        #expect(none == nil)
    }
}

@Suite struct GestureTests {
    func q(_ d: Double, _ c: Int, _ down: Int32?, _ up: Int32?, enabled: Bool = true, trusted: Bool = true) -> Bool {
        Gesture.qualifies(distance: d, clickCount: c, downPid: down, upPid: up, selfPid: 1, enabled: enabled, trusted: trusted)
    }
    @Test func rules() {
        #expect(q(40, 1, 10, 10))
        #expect(q(0, 2, 10, 10), "双击")
        #expect(!q(3, 1, 10, 10), "单击不算")
        #expect(!q(40, 1, 10, 11), "拖的过程中换了应用")
        #expect(!q(40, 1, 1, 1), "自己的窗口")
        #expect(!q(40, 1, 10, 10, enabled: false), "关着")
        #expect(!q(40, 1, 10, 10, trusted: false), "没权限")
        #expect(!q(40, 1, nil, 10))
    }
    @Test func pointerMustBeInsideFocusedElement() {
        #expect(Gesture.pointerInside(chain: ["text", "area", "window"], focused: "area", same: ==))
        #expect(!Gesture.pointerInside(chain: ["scrollbar", "window"], focused: "area", same: ==), "拖滚动条、拖窗口时残留的旧选区不算")
    }
    @Test func generationInvalidatesPendingCapture() {
        let g = Generation()
        let ticket = g.next()
        g.invalidate() // 150ms 内又按下鼠标、关掉划词或切换应用
        #expect(!g.isCurrent(ticket))
        #expect(g.isCurrent(g.next()))
    }
}

@Suite struct ReplaceCheckTests {
    let saved = SelectionSnapshot(pid: 10, element: "input-1", range: NSRange(location: 3, length: 5), text: "今晚七点开会")
    func verify(_ front: Int32?, _ now: SelectionSnapshot<String>?) -> ReplaceVerdict {
        ReplaceCheck.verify(saved: saved, frontmostPid: front, now: now, same: ==)
    }
    func refused(_ v: ReplaceVerdict) -> Bool { if case .refused = v { return true } else { return false } }

    @Test func unchangedIsOk() { #expect(verify(10, saved) == .ok) }
    @Test func switchedAppIsRefused() {
        #expect(refused(verify(11, SelectionSnapshot(pid: 11, element: "other", range: nil, text: "今晚七点开会"))))
    }
    @Test func otherInputIsRefused() {
        #expect(refused(verify(10, SelectionSnapshot(pid: 10, element: "input-2", range: NSRange(location: 3, length: 5), text: "今晚七点开会"))))
    }
    @Test func movedOrEditedSelectionIsRefused() {
        #expect(refused(verify(10, SelectionSnapshot(pid: 10, element: "input-1", range: NSRange(location: 4, length: 5), text: "今晚七点开会"))))
        #expect(refused(verify(10, SelectionSnapshot(pid: 10, element: "input-1", range: nil, text: "今晚八点开会"))))
    }
    @Test func lostFocusIsRefused() { #expect(refused(verify(10, nil))) }
}

@Suite struct RequestBookTests {
    @Test func sameTextDifferentRequestsDoNotShareReplace() {
        let book = RequestBook<String>()
        let first = book.begin(source: "Hello", canReplace: true, context: "input")
        let second = book.begin(source: "Hello", canReplace: false, context: nil) // 网页正文里又选了一次 Hello
        #expect(book.finish(id: first.id, result: "你好") == nil, "第一次晚回来，作废")
        #expect(book.finish(id: second.id, result: "你好")?.canReplace == false)
        #expect(book.takeReplaceable(id: first.id) == nil)
        #expect(book.takeReplaceable(id: second.id) == nil, "正文里选中的不能替换")
    }
    @Test func replaceOnlyOnceAndOnlyWhenDone() {
        let book = RequestBook<String>()
        let r = book.begin(source: "今晚", canReplace: true, context: "input")
        #expect(book.takeReplaceable(id: r.id) == nil, "还没译完")
        _ = book.finish(id: r.id, result: "Tonight")
        #expect(book.takeReplaceable(id: r.id)?.result == "Tonight")
        #expect(book.takeReplaceable(id: r.id) == nil, "不能重复替换")
    }
    @Test func closeInvalidates() {
        let book = RequestBook<String>()
        let r = book.begin(source: "a", canReplace: true, context: "input")
        book.close()
        #expect(book.finish(id: r.id, result: "b") == nil)
        #expect(book.copyable(id: r.id) == nil)
    }
    @Test func noContextMeansNoReplace() {
        let book = RequestBook<String>()
        let r = book.begin(source: "试译", canReplace: true, context: nil) // --try-translate 没有真实选区
        _ = book.finish(id: r.id, result: "x")
        #expect(book.takeReplaceable(id: r.id) == nil)
    }
}

@Suite struct PanelLoaderTests {
    @Test func lateServiceRecovers() {
        let loader = PanelLoader(now: 0)
        #expect(!loader.deliver(id: 1, payload: "loading-1"))
        loader.failed() // 开机时服务还没起来
        #expect(loader.needsReload(now: 1))
        loader.startLoad(now: 2)
        #expect(!loader.deliver(id: 1, payload: "done-1"))
        #expect(loader.ready(currentId: 1) == "done-1", "只补发最新一条")
        #expect(loader.deliver(id: 1, payload: "x"))
        #expect(!loader.needsReload(now: 100))
    }
    @Test func stuckLoadingTimesOut() {
        let loader = PanelLoader(now: 0, timeout: 5)
        #expect(!loader.needsReload(now: 3))
        #expect(loader.needsReload(now: 6))
    }
    @Test func stalePayloadNotReplayed() {
        let loader = PanelLoader(now: 0)
        _ = loader.deliver(id: 1, payload: "old")
        #expect(loader.ready(currentId: 2) == nil)
    }
}

/// 照 NSPasteboard 的行为做的替身：每次写入、清空、还原都让变化计数加一；写入的临时内容记下是否只在本机。
final class FakeBoard: Clipboard {
    var items: [[String: Data]]
    var changeCount = 0
    var localOnly = false
    init(_ items: [[String: Data]]) { self.items = items }
    func snapshot() -> [[String: Data]] { items }
    func writeLocalOnly(_ text: String) -> Int { items = [["public.utf8-plain-text": Data(text.utf8)]]; localOnly = true; changeCount += 1; return changeCount }
    func restore(_ items: [[String: Data]]) { self.items = items; localOnly = false; changeCount += 1 }
    func clear() { items = []; localOnly = false; changeCount += 1 }
    func userCopies(_ text: String) { items = [["public.utf8-plain-text": Data(text.utf8)]]; localOnly = false; changeCount += 1 }
}

@Suite struct ClipboardBorrowTests {
    let image: [[String: Data]] = [["public.png": Data([1, 2, 3]), "public.tiff": Data([4])]]
    @Test func restoresAllTypes() throws {
        let board = FakeBoard(image)
        let borrow = ClipboardBorrow(board: board)
        let t = try #require(borrow.begin("Tonight"))
        #expect(board.localOnly, "临时内容只在本机")
        #expect(borrow.end(t) == .restored)
        #expect(board.items == image, "非文字内容也原样还原")
    }
    @Test func userCopyDuringPasteIsKept() throws {
        let board = FakeBoard(image)
        let borrow = ClipboardBorrow(board: board)
        let t = try #require(borrow.begin("Tonight"))
        board.userCopies("用户新复制的")
        #expect(borrow.end(t) == .keptUserCopy)
        #expect(board.items == [["public.utf8-plain-text": Data("用户新复制的".utf8)]])
    }
    @Test func emptyClipboardIsClearedNotLeftWithTranslation() throws {
        let board = FakeBoard([])
        let borrow = ClipboardBorrow(board: board)
        let t = try #require(borrow.begin("Tonight"))
        #expect(borrow.end(t) == .clearedEmpty)
        #expect(board.items.isEmpty)
    }
    @Test func noConcurrentBorrow() throws {
        let borrow = ClipboardBorrow(board: FakeBoard(image))
        let t = try #require(borrow.begin("a"))
        #expect(borrow.begin("b") == nil)
        borrow.end(t)
        #expect(borrow.begin("c") != nil)
    }
}
