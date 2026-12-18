// 划词判定逻辑的回归（issue 190，ChatGPT 第 1、2 轮 P1-01～08 的失败路径）。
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
    @Test func kanjiOnlyJapaneseTrustsRecognizer() {
        // 第 2 轮反例：全是汉字的日文，识别器很有把握是日文，汉字比例不能盖过它
        #expect(LanguageDirection.decide("関西国際空港駅発着時刻表") == ("ja", "zh-Hans"))
        #expect(LanguageDirection.decide("東京都立高等学校入学者選抜実施要綱") == ("ja", "zh-Hans"))
    }
    @Test func middleDotIsNotKana() {
        #expect(LanguageDirection.decide("产品设计・本周工作总结") == ("zh-Hans", "en"), "「・」不算假名")
    }
    @Test func shortAmbiguousHanFallsBackToChinese() {
        #expect(LanguageDirection.decide("学校") == ("zh-Hans", "en"), "两个字识别器拿不准，按中文")
        #expect(LanguageDirection.decide("好") == ("zh-Hans", "en"), "简繁同形按简体")
        #expect(LanguageDirection.decide("國立臺灣大學") == ("zh-Hant", "en"), "很有把握的繁体照认")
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
    @Test func scrollbarInsideWebAreaIsNotSelecting() {
        // 第 2 轮：焦点是网页 AXWebArea，按在它里面的滚动条上，往上能找到焦点也不算
        let chain: [(token: String, role: String?)] = [("thumb", "AXValueIndicator"), ("bar", "AXScrollBar"), ("web", "AXWebArea"), ("window", "AXWindow")]
        #expect(!Gesture.reaches(chain: chain, focused: "web", same: ==))
        #expect(Gesture.reaches(chain: [("p", "AXStaticText"), ("web", "AXWebArea")], focused: "web", same: ==))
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
    @Test func missingRangeIsRefused() {
        // 第 2 轮反例：同一输入框两处「今晚七点开会」，键盘改选第二处后范围读不到，文字相同也不能放行
        #expect(refused(verify(10, SelectionSnapshot(pid: 10, element: "input-1", range: nil, text: "今晚七点开会"))))
        let noSaved = SelectionSnapshot(pid: 10, element: "input-1", range: nil, text: "今晚七点开会")
        #expect(refused(ReplaceCheck.verify(saved: noSaved, frontmostPid: 10, now: noSaved, same: ==)), "选中时就没读到范围")
    }
}

@Suite struct WriteCheckTests {
    let saved = NSRange(location: 3, length: 6)
    func classify(_ ok: Bool, _ range: NSRange?, _ selected: String?, _ at: String?, source: String = "今晚七点开会", result: String = "Meet at 7") -> WriteOutcome {
        WriteCheck.classify(setSucceeded: ok, saved: saved, source: source, result: result, nowRange: range, nowSelected: selected, textAtTarget: at)
    }
    @Test func confirmedWrite() {
        #expect(classify(true, NSRange(location: 12, length: 0), "", "Meet at 7") == .written)
    }
    @Test func sameWordWrittenIsNotRetried() {
        // 第 2 轮 P1-08：专有名词译前译后相同，写成功后选区收起、输入框全文不变，不能当成没写再粘一次
        #expect(classify(true, NSRange(location: 9, length: 0), "", "iPhone", source: "iPhone", result: "iPhone") == .written)
    }
    @Test func onlyCleanFailureAllowsFallback() {
        #expect(classify(false, saved, "今晚七点开会", "今晚七点开会") == .notWritten, "调用失败且原样未动：可以改走剪贴板")
        #expect(classify(true, saved, "今晚七点开会", "今晚七点开会") == .noVisibleChange, "报成功但看不到变化：说不清，不补写")
        #expect(classify(false, NSRange(location: 12, length: 0), "", nil) == .changedUnconfirmed, "报失败但选区动了：说不清，不补写")
        #expect(classify(true, NSRange(location: 12, length: 0), "", nil) == .changedUnconfirmed)
    }
}

@Suite struct CaptureTests {
    typealias Link = (token: String, role: String?)
    final class Reads { var text = 0 }
    func decide(focused: String?, chain: [Link], down: (element: String, range: NSRange)? = nil, canEnable: Bool,
                range: NSRange? = NSRange(location: 0, length: 5), text: String? = "Hello", reads: Reads = Reads()) -> Capture.Outcome<String> {
        Capture.decide(pid: 10, focused: focused, chain: chain, down: down, canEnable: canEnable,
                       readRange: { _ in range }, readText: { _ in reads.text += 1; return text }, same: ==)
    }
    func isRetry(_ o: Capture.Outcome<String>) -> Bool { if case .enableAndRetry = o { return true } else { return false } }
    func isNothing(_ o: Capture.Outcome<String>) -> Bool { if case .nothing = o { return true } else { return false } }

    @Test func coldStartChromeRetriesWithFreshChain() {
        // 第 2 轮：Chrome 还没建辅助功能树，按下时的命中链只有窗口；打开后按原坐标重新命中才找得到焦点
        #expect(isRetry(decide(focused: nil, chain: [], canEnable: true)))
        let fresh: [Link] = [("p", "AXStaticText"), ("web", "AXWebArea"), ("window", "AXWindow")]
        guard case let .found(snapshot) = decide(focused: "web", chain: fresh, canEnable: false) else { Issue.record("重新命中后应读到"); return }
        #expect(snapshot.text == "Hello" && snapshot.range == NSRange(location: 0, length: 5))
    }
    @Test func checksPointerBeforeReadingText() {
        let reads = Reads()
        #expect(isNothing(decide(focused: "web", chain: [("bar", "AXScrollBar"), ("web", "AXWebArea")], canEnable: false, reads: reads)))
        #expect(reads.text == 0, "手势落点不在焦点里就不读选中文字")
    }
    @Test func unchangedSelectionIsResidue() {
        let reads = Reads()
        let o = decide(focused: "web", chain: [("web", "AXWebArea")], down: ("web", NSRange(location: 0, length: 5)), canEnable: false, reads: reads)
        #expect(isNothing(o), "抬起后选区位置和按下时一样：拖的是别的东西，残留旧选区")
        #expect(reads.text == 0)
    }
    @Test func notChromiumNeverEnables() {
        #expect(isNothing(decide(focused: nil, chain: [], canEnable: false)))
    }
}

@Suite struct ManualAccessibilityTests {
    @Test func onlyChromiumAndOnlyRecordedOnSuccess() {
        let book = ManualAccessibilityBook(maxAttempts: 3)
        #expect(!book.shouldTry(pid: 5, chromiumLike: false), "不是 Chromium / Electron 系就不碰")
        #expect(book.shouldTry(pid: 5, chromiumLike: true))
        book.record(pid: 5, success: false)
        #expect(book.shouldTry(pid: 5, chromiumLike: true), "第一次设置失败，下次还能再试")
        book.record(pid: 5, success: false)
        book.record(pid: 5, success: false)
        #expect(!book.shouldTry(pid: 5, chromiumLike: true), "最多试 3 次")
        book.record(pid: 6, success: true)
        #expect(!book.shouldTry(pid: 6, chromiumLike: true), "成功后不再设")
    }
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
    @Test func staleRetryAfterEarlyRecoveryDoesNothing() {
        // 第 2 轮反例：首次失败排了 5 秒后重试；第 2 秒服务恢复、用户划词提前加载成功；第 5 秒旧定时器不能再重载清掉译文
        let loader = PanelLoader(now: 0)
        let first = loader.navigation
        #expect(loader.failed(navigation: first))
        let second = loader.startLoad(now: 2)
        _ = loader.deliver(id: 7, payload: "done-7")
        #expect(loader.ready(currentId: 7) == "done-7")
        #expect(!loader.shouldRetry(navigation: first), "旧重试作废")
        #expect(!loader.failed(navigation: first), "旧导航的失败不算")
        #expect(!loader.timedOut(navigation: second, now: 100), "已就绪不算超时")
    }
    @Test func reloadAfterProcessDeathReplaysCurrentResult() {
        let loader = PanelLoader(now: 0)
        _ = loader.ready(currentId: nil)
        #expect(loader.deliver(id: 3, payload: "done-3"), "就绪时直接发")
        loader.terminated()
        loader.startLoad(now: 10)
        #expect(loader.ready(currentId: 3) == "done-3", "页面进程被杀重载后，当前译文补发")
        loader.forget()
        #expect(loader.ready(currentId: 3) == nil, "关小窗后不再补发")
    }
    @Test func eachLoadHasItsOwnTimeout() {
        let loader = PanelLoader(now: 0, timeout: 5)
        let n = loader.startLoad(now: 1)
        #expect(!loader.timedOut(navigation: n, now: 5))
        #expect(loader.timedOut(navigation: n, now: 6.1), "不等下次弹窗，到点就算失败")
        let m = loader.startLoad(now: 7)
        #expect(!loader.timedOut(navigation: n, now: 20), "旧导航的超时不算")
        #expect(loader.timedOut(navigation: m, now: 20))
    }
    @Test func stalePayloadNotReplayed() {
        let loader = PanelLoader(now: 0)
        _ = loader.deliver(id: 1, payload: "old")
        #expect(loader.ready(currentId: 2) == nil)
    }
}

/// 照 NSPasteboard 的行为做的替身（12-18 本机实测：清空时计数加一，随后 setString、writeObjects 不再加）；
/// 记下内容是否只在本机；可模拟读不出、写入失败、写入时被别的应用抢先。
final class FakeBoard: Clipboard {
    var items: [[String: Data]]
    var changeCount = 0
    var localOnly = false
    var unreadable = false
    var writeFails = false
    var restoreFails = false
    var otherAppWritesDuringWrite = false
    init(_ items: [[String: Data]]) { self.items = items }
    func snapshot() -> [[String: Data]]? { unreadable ? nil : items }
    func writeLocalOnly(_ text: String) -> (count: Int, ok: Bool) {
        changeCount += 1; let count = changeCount; items = []; localOnly = true
        if otherAppWritesDuringWrite { userCopies("别的应用的内容"); return (count, false) }
        if writeFails { return (count, false) }
        items = [["public.utf8-plain-text": Data(text.utf8)]]
        return (count, true)
    }
    func restore(_ items: [[String: Data]]) -> Bool {
        changeCount += 1; localOnly = true
        if restoreFails { self.items = []; return false }
        self.items = items; return true
    }
    func clear() { items = []; localOnly = false; changeCount += 1 }
    func userCopies(_ text: String) { items = [["public.utf8-plain-text": Data(text.utf8)]]; localOnly = false; changeCount += 1 }
}

@Suite struct ClipboardBorrowTests {
    let image: [[String: Data]] = [["public.png": Data([1, 2, 3]), "public.tiff": Data([4])]]
    @Test func restoresAllTypes() throws {
        let board = FakeBoard(image)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.begin("Tonight").get()
        #expect(board.localOnly, "临时内容只在本机")
        #expect(borrow.end(t) == .restored)
        #expect(board.items == image, "非文字内容也原样还原")
        #expect(board.localOnly, "还原的内容同样只在本机")
    }
    @Test func userCopyDuringPasteIsKept() throws {
        let board = FakeBoard(image)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.begin("Tonight").get()
        board.userCopies("用户新复制的")
        #expect(borrow.end(t) == .keptUserCopy)
        #expect(board.items == [["public.utf8-plain-text": Data("用户新复制的".utf8)]])
    }
    @Test func emptyClipboardIsClearedNotLeftWithTranslation() throws {
        let board = FakeBoard([])
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.begin("Tonight").get()
        #expect(borrow.end(t) == .clearedEmpty)
        #expect(board.items.isEmpty)
    }
    @Test func noConcurrentBorrow() throws {
        let borrow = ClipboardBorrow(board: FakeBoard(image))
        let t = try borrow.begin("a").get()
        #expect((try? borrow.begin("b").get()) == nil)
        borrow.end(t)
        #expect((try? borrow.begin("c").get()) != nil)
    }
    @Test func unreadableBackupRefusesInsteadOfClearing() {
        // 第 2 轮：读剪贴板出错不能当成空的，否则结束时会清空原内容
        let board = FakeBoard(image); board.unreadable = true
        let borrow = ClipboardBorrow(board: board)
        #expect(borrow.begin("Tonight") == .failure(.unreadable))
        #expect(board.items == image && board.changeCount == 0, "什么都没动")
    }
    @Test func failedWritePutsBackupBack() {
        let board = FakeBoard(image); board.writeFails = true
        let borrow = ClipboardBorrow(board: board)
        #expect(borrow.begin("Tonight") == .failure(.writeFailed))
        #expect(board.items == image, "写入失败时剪贴板还归自己，放回原内容")
        #expect(!borrow.busy)
    }
    @Test func otherAppTakingOwnershipIsNotOurs() {
        // 第 2 轮：setString 期间别的应用写了剪贴板，不能把它的计数当成自己的，更不能事后覆盖
        let board = FakeBoard(image); board.otherAppWritesDuringWrite = true
        let borrow = ClipboardBorrow(board: board)
        #expect(borrow.begin("Tonight") == .failure(.writeFailed))
        #expect(board.items == [["public.utf8-plain-text": Data("别的应用的内容".utf8)]], "别人的内容保留")
    }
    @Test func restoreFailureIsReported() throws {
        let board = FakeBoard(image)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.begin("Tonight").get()
        board.restoreFails = true
        #expect(borrow.end(t) == .restoreFailed)
    }
    @Test func abandonedPasteDoesNotRestore() throws {
        // 输入框一直没处理粘贴：不还原，免得它晚些把旧内容粘进去
        let board = FakeBoard(image)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.begin("Tonight").get()
        #expect(borrow.abandon(t) == .abandoned)
        #expect(board.items == [["public.utf8-plain-text": Data("Tonight".utf8)]])
        #expect(!borrow.busy)
    }
}
