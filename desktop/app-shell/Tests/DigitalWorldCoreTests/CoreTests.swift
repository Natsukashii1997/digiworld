// 划词判定逻辑的回归（issue 190，ChatGPT 第 1～3 轮 P1-01～11 的失败路径）。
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
    @Test func textReadOnlyAfterElementAndRangeMatch() {
        // 第 3 轮 P1-05：先核对元素和位置，对上了才读选中文字；用户全选了整篇正文时不读
        var textReads = 0
        let v = ReplaceCheck.verify(saved: saved, frontmostPid: 10, focused: "input-1", readRange: { _ in NSRange(location: 0, length: 5000) },
                                    readText: { _ in textReads += 1; return "整篇正文" }, same: ==)
        #expect(refused(v) && textReads == 0)
        _ = ReplaceCheck.verify(saved: saved, frontmostPid: 10, focused: "input-2", readRange: { _ in saved.range },
                                readText: { _ in textReads += 1; return "x" }, same: ==)
        #expect(textReads == 0, "换了输入框也不读")
    }
    @Test func missingRangeIsRefused() {
        // 第 2 轮反例：同一输入框两处「今晚七点开会」，键盘改选第二处后范围读不到，文字相同也不能放行
        #expect(refused(verify(10, SelectionSnapshot(pid: 10, element: "input-1", range: nil, text: "今晚七点开会"))))
        let noSaved = SelectionSnapshot(pid: 10, element: "input-1", range: nil, text: "今晚七点开会")
        #expect(refused(ReplaceCheck.verify(saved: noSaved, frontmostPid: 10, now: noSaved, same: ==)), "选中时就没读到范围")
    }
}

@Suite struct WriteCheckTests {
    let saved = NSRange(location: 3, length: 6)
    final class Reads { var selected = 0; var atTarget = 0 }
    func classify(_ attempt: WriteAttempt, _ range: NSRange?, _ selected: String?, _ at: String?, source: String = "今晚七点开会",
                  result: String = "Meet at 7", reads: Reads = Reads()) -> WriteOutcome {
        WriteCheck.classify(attempt: attempt, saved: saved, source: source, result: result, readRange: { range },
                            readSelected: { reads.selected += 1; return selected }, readAtTarget: { reads.atTarget += 1; return at })
    }
    @Test func confirmedWrite() {
        #expect(classify(.succeeded, NSRange(location: 12, length: 0), nil, "Meet at 7") == .written)
    }
    @Test func sameWordWrittenIsNotRetried() {
        // 第 2 轮 P1-08：专有名词译前译后相同，写成功后选区收起、输入框全文不变，不能当成没写再粘一次
        #expect(classify(.succeeded, NSRange(location: 9, length: 0), nil, "iPhone", source: "iPhone", result: "iPhone") == .written)
    }
    @Test func onlyCleanFailureAllowsFallback() {
        #expect(classify(.notAttempted, nil, nil, nil) == .notWritten, "属性不可写、根本没调用：可以改走剪贴板")
        #expect(classify(.rejected, saved, "今晚七点开会", nil) == .notWritten, "目标明确拒收且原样未动：可以改走剪贴板")
        #expect(classify(.succeeded, saved, "今晚七点开会", nil) == .noVisibleChange, "报成功但看不到变化：说不清，不补写")
        #expect(classify(.rejected, NSRange(location: 12, length: 0), nil, nil) == .changedUnconfirmed, "报拒收但选区动了：说不清，不补写")
        #expect(classify(.rejected, nil, nil, nil) == .uncertain, "读不到选区位置：说不清，不补写")
    }
    @Test func communicationFailureNeverFallsBack() {
        // 第 3 轮 P1-08：AX 通信超时（kAXErrorCannotComplete），当下读到的还是旧选区，写入可能稍后才生效
        #expect(classify(.unknown, saved, "今晚七点开会", nil) == .uncertain, "调用结果不明：不能当成没写")
        #expect(classify(.unknown, NSRange(location: 12, length: 0), nil, "Meet at 7") == .written, "稍后生效也认得出")
    }
    @Test func movedSelectionIsNotReadInFull() {
        // 第 3 轮 P1-05：等待期间用户 ⌘A 全选，位置变了就只读原位置那一小段，不读新选区全文
        let reads = Reads()
        _ = classify(.succeeded, NSRange(location: 0, length: 5000), "整篇正文……", "xx", reads: reads)
        #expect(reads.selected == 0 && reads.atTarget == 1)
    }
}

@Suite struct PasteCheckTests {
    let saved = NSRange(location: 3, length: 6)
    final class Reads { var atTarget = 0 }
    func confirmed(_ range: NSRange?, _ at: String?, reads: Reads = Reads()) -> Bool {
        PasteCheck.confirmed(saved: saved, result: "Meet at 7", readRange: { range }, readAtTarget: { reads.atTarget += 1; return at })
    }
    @Test func onlyConfirmedWhenTranslationLandsAtOriginalPlace() {
        #expect(confirmed(NSRange(location: 12, length: 0), "Meet at 7"))
        let reads = Reads()
        #expect(!confirmed(saved, "Meet at 7", reads: reads), "还没处理粘贴：位置没变就不算，也不读文字")
        #expect(reads.atTarget == 0)
        #expect(!confirmed(nil, nil), "读不到：不算")
        #expect(!confirmed(NSRange(location: 20, length: 0), "开会；明早"), "用户自己挪了光标：不算")
    }
    @Test func untrimmedSelectionIsNotMistakenForProcessed() {
        // 第 3 轮 P1-02 反例：选中「 开会 」（带空格），选区原样未动，不能因为与去掉空白的原文比较不等就当成已处理
        #expect(!PasteCheck.confirmed(saved: NSRange(location: 3, length: 4), result: " meeting ", readRange: { NSRange(location: 3, length: 4) }, readAtTarget: { " 开会 " }))
    }
}

@Suite struct PasteAmbiguityTests {
    // 第 4 轮 P1-02 ①：原位置本来就以译文开头时，只要光标一收起就会被误认成已粘贴，这类输入不走剪贴板
    @Test func prefixOverlapIsNotDistinguishable() {
        #expect(!PasteCheck.distinguishable(result: "OK", textBefore: "OK"), "选中「OK（好的）」译成「OK」")
        #expect(!PasteCheck.distinguishable(result: "OK!", textBefore: "OK!"), "「OK!」里选中「OK」译成「OK!」")
        #expect(!PasteCheck.distinguishable(result: "meeting", textBefore: nil), "读不到：分不清")
        #expect(PasteCheck.distinguishable(result: "meeting", textBefore: "开会；明早九点"))
        #expect(PasteCheck.distinguishable(result: "meeting", textBefore: "开会"), "原位置到文末不够译文长：不可能已经等于译文")
    }
    @Test func cursorMoveWithUnchangedTextIsNotConfirmedWhenDistinguishable() {
        // 粘贴前已核对原位置起那一段不等于译文；正文没变、只挪了光标时读回的仍是旧内容，不算确认
        let saved = NSRange(location: 0, length: 2)
        #expect(!PasteCheck.confirmed(saved: saved, result: "meeting", readRange: { NSRange(location: 2, length: 0) }, readAtTarget: { "开会；明早九" }))
    }
    @Test func sameLengthPasteKeepingSelectionIsConfirmed() {
        // 第 4 轮 P1-02 ②：等长替换后输入框把选区留在原处，读原选区就能确认
        let saved = NSRange(location: 0, length: 2)
        #expect(PasteCheck.confirmed(saved: saved, result: "OK", readRange: { saved }, readSelected: { "OK" }, readAtTarget: { nil }))
        #expect(!PasteCheck.confirmed(saved: saved, result: "OK", readRange: { saved }, readSelected: { "好的" }, readAtTarget: { nil }), "还没粘")
    }
}

@Suite struct PasteGateTests {
    // 第 5 轮 P1-02 ①：借剪贴板前「OK?」分得清，备份期间相邻的「?」被改成「!」，原选区不变；发 ⌘V 前必须再核一次
    @Test func neighbourChangeDuringBackupAbortsPaste() {
        var document = "OK? 好的"
        let saved = NSRange(location: 0, length: 2), result = "OK!"
        func before() -> String? { // 原位置起、最多译文长度、到文末为止
            let ns = document as NSString
            return ns.substring(with: NSRange(location: saved.location, length: min((result as NSString).length, ns.length - saved.location)))
        }
        #expect(PasteCheck.distinguishable(result: result, textBefore: before()), "借之前分得清")
        document = "OK! 好的" // 备份期间别处改了相邻文字，原选区「OK」不变
        let reason = PasteGate.abortReason(target: { nil }, distinguishable: { PasteCheck.distinguishable(result: result, textBefore: before()) }, owned: { true })
        #expect(reason?.contains("没法确认粘贴结果") == true, "不再分得清：中止，不发 ⌘V")
    }
    @Test func gateOrder() {
        #expect(PasteGate.abortReason(target: { "焦点变了" }, distinguishable: { true }, owned: { true }) == "焦点变了")
        #expect(PasteGate.abortReason(target: { nil }, distinguishable: { true }, owned: { false })?.contains("新内容") == true)
        #expect(PasteGate.abortReason(target: { nil }, distinguishable: { true }, owned: { true }) == nil)
    }
}

@Suite struct AnyAppGestureTests {
    // #193：辅助功能只当加分项，不当门槛
    @Test func shiftClickExtendsSelection() {
        #expect(Gesture.qualifies(distance: 0, clickCount: 1, downPid: 5, upPid: 5, selfPid: 1, enabled: true, trusted: true, extend: true))
        #expect(!Gesture.qualifies(distance: 0, clickCount: 1, downPid: 5, upPid: 5, selfPid: 1, enabled: true, trusted: true), "单击不算")
        #expect(!Gesture.qualifies(distance: 0, clickCount: 1, downPid: 5, upPid: 5, selfPid: 1, enabled: true, trusted: false, extend: true), "没权限不算")
    }
    @Test func backgroundWindowChecksCursorAfterActivation() {
        // #211 审查：点在后台窗口上直接拖选，按下那一刻光标还不归它管，激活后再看；前台应用只认按下那一刻
        #expect(Gesture.onText(atDown: true, wasInBackground: false, now: { false }))
        #expect(Gesture.onText(atDown: false, wasInBackground: true, now: { true }), "后台窗口：激活后是文字光标就算")
        #expect(!Gesture.onText(atDown: false, wasInBackground: true, now: { false }))
        #expect(!Gesture.onText(atDown: false, wasInBackground: false, now: { true }), "前台应用里拖别的东西、松手时停在文字上不算")
        func bg(_ front: Int32?, _ activated: (pid: Int32, time: Double)?) -> Bool {
            Gesture.wasInBackground(pid: 5, frontAtDown: front, downTime: 100, activated: activated)
        }
        #expect(bg(9, nil))
        #expect(bg(5, (5, 100.05)), "监听送达晚，前台已经切过来，但激活发生在按下之后")
        #expect(!bg(5, (5, 90)), "早就在前台")
        #expect(!bg(5, (9, 100.05)))
        #expect(!bg(5, nil))
    }
    @Test func copyFallbackNeedsTextCursor() {
        // #211：辅助功能说不清时，拖过、连点都不够，按下那一刻得是文字光标，才算划词
        for outcome in [Capture.Outcome<String>.unknown, .nothing] {
            #expect(Gesture.offersCopy(outcome, textCursor: true, touchedControl: false), "按在文字上：浮出图标")
            #expect(!Gesture.offersCopy(outcome, textCursor: false, touchedControl: false), "点按钮手抖、连点、拖滑块、拖文件：不浮出")
            #expect(!Gesture.offersCopy(outcome, textCursor: true, touchedControl: true), "拖的是滚动条之类的控件：不浮出")
        }
        #expect(!Gesture.offersCopy(Capture.Outcome<String>.emptyField, textCursor: true, touchedControl: false), "输入框明确说没选中：不浮出")
        #expect(!Gesture.offersCopy(Capture.Outcome<String>.enableAndRetry, textCursor: true, touchedControl: false), "要先打开辅助功能树再读")
    }
}

@Suite struct CopyGrabTests {
    // #193：辅助功能读不到的应用，点了图标才发 ⌘C 取字，取完按所有权还原
    let image: [[String: Data]] = [["public.png": Data([1, 2, 3])]]
    @Test func copyIsClaimedThenRestored() throws {
        let board = FakeBoard(image)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.beginCopy().get()
        #expect(board.changeCount == 0, "开始时只备份，不写剪贴板")
        #expect(borrow.claimCopy(t) == .waiting)
        board.userCopies("Hello world") // 原应用响应 ⌘C
        #expect(borrow.claimCopy(t) == .copied(text: "Hello world"))
        #expect(borrow.end(t) == .restored)
        #expect(board.items == image, "取完原样还原")
        #expect(!borrow.busy)
    }
    @Test func noCopyLeavesClipboardUntouched() throws {
        let board = FakeBoard(image)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.beginCopy().get()
        borrow.cancelCopy(t)
        #expect(board.changeCount == 0 && board.items == image, "没等到拷贝：剪贴板一点没动")
        #expect(!borrow.busy)
        #expect(borrow.claimCopy(t) == .notActive)
    }
    @Test func endBeforeCopyDoesNotRestore() throws {
        let board = FakeBoard(image)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.beginCopy().get()
        #expect(borrow.end(t) == .keptUserCopy)
        #expect(board.changeCount == 0, "还没认领到拷贝就结束：不写剪贴板")
    }
    @Test func nonTextCopy() throws {
        let board = FakeBoard([])
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.beginCopy().get()
        board.items = [["public.png": Data([9])]]; board.changeCount += 1
        #expect(borrow.claimCopy(t) == .copied(text: nil))
        #expect(borrow.end(t) == .clearedEmpty, "原本是空的：清空，不留下拷贝来的内容")
    }
    @Test func userCopyAfterClaimIsKept() throws {
        let board = FakeBoard(image)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.beginCopy().get()
        board.userCopies("选中的")
        _ = borrow.claimCopy(t)
        board.userCopies("用户随后复制的")
        #expect(borrow.end(t) == .keptUserCopy)
        #expect(board.items == [["public.utf8-plain-text": Data("用户随后复制的".utf8)]])
    }
    @Test func restoreFailureKeepsBackup() throws {
        let board = FakeBoard(image)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.beginCopy().get()
        board.userCopies("选中的")
        _ = borrow.claimCopy(t)
        board.restoreFails = true
        #expect(borrow.end(t) == .restoreFailed)
        #expect(borrow.busy, "还原失败：备份留着，可以经 PendingClipboard 重试或放弃")
        board.restoreFails = false
        #expect(borrow.end(t) == .restored && board.items == image)
    }
    @Test func onlyOneBorrowAtATime() throws {
        let board = FakeBoard(image)
        let borrow = ClipboardBorrow(board: board)
        _ = try borrow.beginCopy().get()
        #expect(borrow.begin("译文") == .failure(.busy), "取字期间不借给替换")
        #expect(borrow.beginCopy() == .failure(.busy))
    }
    @Test func unreadableOrChangingClipboardIsNotBorrowed() {
        let board = FakeBoard(image); board.unreadable = true
        #expect(ClipboardBorrow(board: board).beginCopy() == .failure(.unreadable))
        let busyBoard = FakeBoard(image); busyBoard.copyDuringSnapshot = "备份期间复制的"
        #expect(ClipboardBorrow(board: busyBoard).beginCopy() == .failure(.changedDuringBackup))
    }
}

@Suite struct PendingClipboardTests {
    let image: [[String: Data]] = [["public.png": Data([1, 2, 3])]]
    func failedHold() throws -> (FakeBoard, PendingClipboard) {
        let board = FakeBoard(image)
        let held = PendingClipboard(borrow: ClipboardBorrow(board: board))
        held.hold(try held.borrow.begin("Tonight").get())
        return (board, held)
    }
    @Test func menuRestoreFailureCanBeRetried() throws {
        let (board, held) = try failedHold()
        board.restoreFails = true
        #expect(held.restore() == .restoreFailed)
        #expect(held.isPending && held.restoreFailed, "菜单还原失败：原内容仍留着，菜单显示重试")
        board.restoreFails = false
        #expect(held.restore() == .restored)
        #expect(!held.isPending)
        #expect(board.items == image)
    }
    @Test func quitRestoreFailureAsksAgain() throws {
        let (board, held) = try failedHold()
        board.restoreFails = true
        var asked: [Bool] = []
        // 第一次选还原（失败）→ 再问，这次是失败后的问法；选取消 → 不退出，原内容仍留着
        let quit = held.settleBeforeQuit { failed in asked.append(failed); return asked.count == 1 ? .restore : .cancel }
        #expect(!quit)
        #expect(asked == [false, true])
        #expect(held.isPending)
        // 再退出：重试还原成功 → 能退出
        board.restoreFails = false
        #expect(held.settleBeforeQuit { _ in .restore })
        #expect(board.items == image)
    }
    @Test func quitCanExplicitlyGiveUp() throws {
        let (board, held) = try failedHold()
        board.restoreFails = true
        held.restore()
        #expect(held.settleBeforeQuit { failed in failed ? .keep : .restore }, "失败后明确放弃才退出")
        #expect(!held.isPending && !held.borrow.busy)
    }
    @Test func userCopyAfterFailureIsKept() throws {
        let (board, held) = try failedHold()
        board.restoreFails = true
        held.restore()
        board.userCopies("失败后用户复制的")
        #expect(!held.isPending, "剪贴板归用户的新内容：了结")
        #expect(!held.borrow.busy)
        #expect(held.restore() == nil)
        #expect(board.items == [["public.utf8-plain-text": Data("失败后用户复制的".utf8)]], "新内容不被覆盖")
        #expect(held.settleBeforeQuit { _ in .restore }, "退出时不再问")
    }
}

@Suite struct PasteWaitTests {
    @Test func endsOnlyOnEvidenceOrUserChoice() {
        #expect(PasteWait.step(owned: false, appAlive: true, elementAlive: true, confirmed: { false }) == .letGo, "用户复制了新内容")
        #expect(PasteWait.step(owned: true, appAlive: false, elementAlive: false, confirmed: { false }) == .restore, "原应用退出：不会再有晚到的粘贴")
        #expect(PasteWait.step(owned: true, appAlive: true, elementAlive: false, confirmed: { false }) == .askUser, "原输入框不在了：交给用户选，不自动还原")
        #expect(PasteWait.step(owned: true, appAlive: true, elementAlive: true, confirmed: { true }) == .restore)
        #expect(PasteWait.step(owned: true, appAlive: true, elementAlive: true, confirmed: { false }) == .keepWaiting, "没证据就一直等，不按时间还原")
    }
}

@Suite struct ReplaceTransactionTests {
    @Test func lateNoticesDoNotOverrideNewTranslation() {
        // 第 3 轮 P1-10：替换 A 在等反馈，用户开始翻译 B；A 的 0.3 秒、5 秒提示都不能覆盖 B
        let book = RequestBook<String>()
        let a = book.begin(source: "今晚", canReplace: true, context: "input")
        _ = book.finish(id: a.id, result: "Tonight")
        _ = book.takeReplaceable(id: a.id)
        var tx = ReplaceTransaction(epoch: book.epoch)
        #expect(tx.mayNotify(currentEpoch: book.epoch), "替换刚开始：可以提示")
        _ = book.begin(source: "明早", canReplace: false, context: nil) // 翻译 B
        #expect(!tx.mayNotify(currentEpoch: book.epoch), "B 开始后，A 的提示不再出现")
        tx = ReplaceTransaction(epoch: book.epoch)
        book.close()
        #expect(!tx.mayNotify(currentEpoch: book.epoch), "小窗关了：不重新打开")
    }
    @Test func ownNoticeKeepsLaterNoticesAllowed() {
        let book = RequestBook<String>()
        var tx = ReplaceTransaction(epoch: book.epoch)
        _ = book.begin(source: "x", canReplace: false, context: nil) // 自己的 5 秒提示
        tx.noted(currentEpoch: book.epoch)
        #expect(tx.mayNotify(currentEpoch: book.epoch), "自己发的提示之后，后续提示（如还原失败）照样能说")
    }
}

@Suite struct ReplaceTextTests {
    @Test func keepsOriginalEdges() {
        #expect(ReplaceText.keepingEdges(of: " 开会 ", "meeting") == " meeting ")
        #expect(ReplaceText.keepingEdges(of: "开会\n", "meeting") == "meeting\n")
        #expect(ReplaceText.keepingEdges(of: "开会", "meeting") == "meeting")
    }
}

@Suite struct TargetTests {
    // #214：划词落在哪个元素上，决定给不给「替换」
    typealias Link = (token: String, role: String?)
    let fields: Set<String> = ["AXTextArea", "AXTextField"]
    func pick(_ focused: String?, isField: Bool = false, _ chain: [Link], selected: Bool = true) -> String? {
        Target.pick(focused: focused, focusIsField: isField, chain: chain, fieldRoles: fields, hasSelection: { _ in selected }, same: ==)
    }
    @Test func pageLevelFocusFindsInnerField() {
        // 飞书：焦点只报到整页 AXWebArea，按下处往上能找到消息输入框
        let composer: [Link] = [("line", "AXGroup"), ("composer", "AXTextArea"), ("box", "AXGroup"), ("page", "AXWebArea")]
        #expect(pick("page", composer) == "composer")
        #expect(pick(nil, composer) == "composer", "读不到焦点元素也认得出")
        #expect(pick("page", composer, selected: false) == "page", "输入框里没选中：不认")
    }
    @Test func replaceOnlyWhereTheKeyboardGoes() {
        let up = ["composer": "box", "box": "page", "page": "window"]
        func now(_ focused: String, isField: Bool = false, original: Bool? = nil) -> String {
            Target.current(original: "composer", focused: focused, focusIsField: isField, originalFocused: original, parent: { up[$0] }, same: ==)
        }
        #expect(now("composer", isField: true) == "composer")
        #expect(now("page") == "composer" && now("page", original: true) == "composer", "焦点只报到整页")
        #expect(now("page", original: false) == "page", "原输入框说自己没有焦点：不替换")
        #expect(now("address", isField: true, original: true) == "address", "按 ⌘L 到了地址栏：原输入框还报有焦点也不替换")
        #expect(now("button", original: true) == "button", "焦点在同页别的元素上")
    }
    @Test func messagesAndPagesStayReadOnly() {
        let message: [Link] = [("text", "AXStaticText"), ("list", "AXTable"), ("page", "AXWebArea")]
        #expect(pick("page", message) == "page", "聊天记录、网页正文里没有输入框")
        #expect(pick("composer", isField: true, message) == "composer", "焦点是输入框就只认它，够不够得着由取字那一步判")
        #expect(pick("inner", [("t", "AXStaticText"), ("inner", "AXGroup"), ("outer", "AXTextArea")]) == "inner", "先碰到焦点元素就不再往外找")
        #expect(pick("page", [("bar", "AXScrollBar"), ("composer", "AXTextArea"), ("page", "AXWebArea")]) == "page", "拖的是输入框里的滚动条")
    }
}

@Suite struct CaptureTests {
    typealias Link = (token: String, role: String?)
    final class Reads { var text = 0 }
    func decide(focused: String?, chain: [Link], down: (element: String, range: NSRange)? = nil, doubleClick: Bool = false, textCursor: Bool = true, field: Bool = false, near: Bool = false, marker: Bool? = nil, canEnable: Bool,
                range: NSRange? = NSRange(location: 0, length: 5), text: String? = "Hello", reads: Reads = Reads()) -> Capture.Outcome<String> {
        Capture.decide(pid: 10, focused: focused, chain: chain, down: down, doubleClick: doubleClick, textCursor: textCursor, canEnable: canEnable,
                       isField: { _ in field }, near: { _ in near }, markerChanged: { _ in marker }, readRange: { _ in range }, readText: { _ in reads.text += 1; return text }, same: ==)
    }
    func isRetry(_ o: Capture.Outcome<String>) -> Bool { if case .enableAndRetry = o { return true } else { return false } }
    func isNothing(_ o: Capture.Outcome<String>) -> Bool { if case .nothing = o { return true } else { return false } }
    func isUnknown(_ o: Capture.Outcome<String>) -> Bool { if case .unknown = o { return true } else { return false } }

    @Test func dragStartingBesideTheFieldCounts() {
        // #214：Claude 输入框的辅助功能框只有一行字高，从四周留白起拖时按下处的链里没有输入框
        let margin: [Link] = [("padding", "AXGroup"), ("page", "AXWebArea")]
        func isFound(_ o: Capture.Outcome<String>) -> Bool { if case .found = o { return true } else { return false } }
        let caret = NSRange(location: 5, length: 0), same = NSRange(location: 0, length: 5)
        #expect(isFound(decide(focused: "field", chain: margin, down: ("field", caret), field: true, canEnable: false)), "这一拖让输入框里有了选中")
        #expect(isFound(decide(focused: "field", chain: margin, down: ("page", caret), field: true, near: true, canEnable: false)), "按下前焦点在别处，按下处紧挨着输入框")
        #expect(isUnknown(decide(focused: "field", chain: margin, down: ("page", caret), field: true, canEnable: false)), "离得远：不认")
        #expect(isUnknown(decide(focused: "field", chain: margin, down: ("page", caret), textCursor: false, field: true, near: true, canEnable: false)), "按的不是文字：不认")
        #expect(isUnknown(decide(focused: "field", chain: margin, down: ("field", same), field: true, near: true, canEnable: false)), "选区没变：是输入框里留着的旧选中")
        #expect(isUnknown(decide(focused: "field", chain: [("message", "AXStaticText"), ("page", "AXWebArea")], down: ("field", NSRange(location: 2, length: 0)), field: true, near: true, canEnable: false, range: caret)), "选的是聊天记录，输入框里只有光标：不认")
        #expect(isUnknown(decide(focused: "page", chain: [("text", "AXStaticText")], down: ("page", caret), near: true, canEnable: false)), "焦点不是输入框：不认")
        #expect(isNothing(decide(focused: "field", chain: [("bar", "AXScrollBar"), ("page", "AXWebArea")], down: ("field", caret), field: true, near: true, canEnable: false)), "拖的是输入框旁边的滚动条")
    }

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
    @Test func doubleClickWhereAppSelectedBeforeMonitorSawDown() {
        // 第 3 轮 P1-11：Chrome 在第二次按下时就选好了词，全局监听晚一步收到按下，记下的已是新选区；双击不能当残留
        let o = decide(focused: "web", chain: [("w", "AXStaticText"), ("web", "AXWebArea")], down: ("web", NSRange(location: 0, length: 5)),
                       doubleClick: true, canEnable: false)
        guard case .found = o else { Issue.record("双击应读到选词"); return }
    }
    @Test func dragOffTextIgnoresOldSelection() {
        // #211 审查：读不到选区位置的网页里留着旧选区，点按钮手抖或拖图片，也不能读到旧文字就浮出
        let chain: [Link] = [("img", "AXImage"), ("web", "AXWebArea")]
        let reads = Reads()
        #expect(isNothing(decide(focused: "web", chain: chain, textCursor: false, canEnable: false, range: nil, reads: reads)), "比不出变没变")
        #expect(isNothing(decide(focused: "web", chain: chain, textCursor: false, marker: false, canEnable: false, range: nil, reads: reads)), "选区标记没变")
        #expect(reads.text == 0)
        guard case .found = decide(focused: "web", chain: chain, textCursor: false, marker: true, canEnable: false, range: nil)
        else { Issue.record("从空白处拖选、选区标记变了：是真划词"); return }
    }
    @Test func doubleClickOnButtonIgnoresOldSelection() {
        // #211：网页里留着旧选区，连点页面上的按钮，不能把旧选区当成新选中
        let chain: [Link] = [("b", "AXButton"), ("web", "AXWebArea")]
        let old = NSRange(location: 0, length: 5)
        let reads = Reads()
        #expect(isNothing(decide(focused: "web", chain: chain, down: ("web", old), doubleClick: true, textCursor: false, canEnable: false, reads: reads)))
        #expect(isNothing(decide(focused: "web", chain: chain, doubleClick: true, textCursor: false, canEnable: false, range: nil, reads: reads)), "读不到选区位置也不算")
        #expect(reads.text == 0)
        guard case .found = decide(focused: "web", chain: chain, down: ("web", NSRange(location: 9, length: 0)), doubleClick: true, textCursor: false, canEnable: false)
        else { Issue.record("选区确实变了就算，不看光标"); return }
    }
    @Test func textFieldThatReportsNoSelectionIsTrusted() {
        // #211：输入框报得出选区位置，又是空的或没变，就是没划到词；网页正文等报不准的仍归「没有新选中」，由文字光标决定
        func isEmptyField(_ o: Capture.Outcome<String>) -> Bool { if case .emptyField = o { return true } else { return false } }
        let empty = NSRange(location: 3, length: 0), five = NSRange(location: 0, length: 5)
        #expect(isEmptyField(decide(focused: "f", chain: [("f", "AXTextArea")], field: true, canEnable: false, range: empty, text: "")))
        #expect(isEmptyField(decide(focused: "f", chain: [("f", "AXTextArea")], down: ("f", five), field: true, canEnable: false, range: five)))
        #expect(isNothing(decide(focused: "web", chain: [("web", "AXWebArea")], canEnable: false, range: empty, text: "")))
        #expect(isUnknown(decide(focused: "f", chain: [("f", "AXTextArea")], field: true, canEnable: false, range: nil, text: "")), "报不出位置的输入框不算明确")
        guard case .found = decide(focused: "f", chain: [("f", "AXTextArea")], down: ("f", empty), field: true, canEnable: false, range: five)
        else { Issue.record("输入框里真选中了要读到"); return }
    }
    @Test func notChromiumNeverEnablesButFallsBackToCopy() {
        // #193：不是 Chromium 系不打开开关；辅助功能说不清（微信只报 5 个元素、没有焦点元素）就交给点图标才拷贝
        #expect(isUnknown(decide(focused: nil, chain: [], canEnable: false)))
    }
    @Test func unreachableFocusFallsBackToCopy() {
        // #193 飞书：选的是聊天消息，焦点还在下面的输入框，按下处够不着焦点元素
        let reads = Reads()
        #expect(isUnknown(decide(focused: "composer", chain: [("msg", "AXStaticText"), ("list", "AXGroup")], canEnable: false, reads: reads)))
        #expect(reads.text == 0, "说不清时不读焦点输入框的文字")
    }
    @Test func controlsAreNeverOffered() {
        #expect(isNothing(decide(focused: nil, chain: [("bar", "AXScrollBar"), ("w", "AXWindow")], canEnable: false)), "没有焦点元素时拖滚动条也不浮出图标")
        #expect(isNothing(decide(focused: nil, chain: [("s", "AXSlider")], canEnable: true)), "拖控件也不去打开辅助功能开关")
    }
    @Test func unreadableTextFallsBackButEmptySelectionDoesNot() {
        #expect(isUnknown(decide(focused: "f", chain: [("f", "AXTextArea")], canEnable: false, text: nil)), "读不出选中文字：说不清")
        #expect(isNothing(decide(focused: "f", chain: [("f", "AXTextArea")], canEnable: false, range: NSRange(location: 3, length: 0), text: "")),
                "报了选区位置而且是空的：确实没选中，不浮出")
        #expect(isUnknown(decide(focused: "f", chain: [("f", "AXGroup")], canEnable: false, range: nil, text: "")), "没有位置又是空的：说不清")
        #expect(isNothing(decide(focused: "f", chain: [("f", "AXTextArea")], canEnable: false, text: String(repeating: "长", count: 5001))))
    }
    @Test func windowDragIsNotSelection() {
        let a = CGRect(x: 10, y: 10, width: 800, height: 600)
        #expect(Gesture.windowMoved(down: a, up: a.offsetBy(dx: 30, dy: 0)), "拖窗口")
        #expect(Gesture.windowMoved(down: a, up: CGRect(x: 10, y: 10, width: 900, height: 600)), "拉窗口边")
        #expect(!Gesture.windowMoved(down: a, up: a))
        #expect(!Gesture.windowMoved(down: nil, up: a), "读不到不算拖窗口")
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
        book.forget(pid: 6)
        #expect(book.shouldTry(pid: 6, chromiumLike: true), "进程退出后清掉，进程号复用时重新判断")
        book.record(pid: 7, success: true)
        book.reset()
        #expect(book.shouldTry(pid: 7, chromiumLike: true), "关掉划词时全部清空")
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
    @Test func staleReadyDoesNotDisarmNewLoad() {
        // 第 3 轮 P1-06：导航 A 超时后开了 B，A 晚到的就绪不能让 B 失去超时保护
        let loader = PanelLoader(now: 0, timeout: 5)
        let a = loader.startLoad(now: 0)
        #expect(loader.timedOut(navigation: a, now: 6))
        loader.failed(navigation: a)
        let b = loader.startLoad(now: 6)
        let late = loader.ready(navigation: a, currentId: nil)
        #expect(!late.accepted, "旧页面的就绪不算")
        #expect(loader.timedOut(navigation: b, now: 12), "B 仍会超时")
        #expect(loader.ready(navigation: b, currentId: nil).accepted)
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
    var copyDuringSnapshot: String?
    init(_ items: [[String: Data]]) { self.items = items }
    func snapshot() -> [[String: Data]]? {
        if unreadable { return nil }
        let copy = items
        if let text = copyDuringSnapshot { copyDuringSnapshot = nil; userCopies(text) }
        return copy
    }
    func writeLocalOnly(_ text: String) -> (count: Int, ok: Bool) {
        changeCount += 1; let count = changeCount; items = []; localOnly = true
        if otherAppWritesDuringWrite { userCopies("别的应用的内容"); return (count, false) }
        if writeFails { return (count, false) }
        items = [["public.utf8-plain-text": Data(text.utf8)]]
        return (count, true)
    }
    func restore(_ items: [[String: Data]]) -> (count: Int, ok: Bool) {
        changeCount += 1; localOnly = true
        if restoreFails { self.items = []; return (changeCount, false) } // 已清空、写入失败（prepareForNewContents 之后 writeObjects 失败）
        self.items = items; return (changeCount, true)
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
    @Test func restoreFailureKeepsBackupForRetry() throws {
        // 第 5 轮 P1-02 ②：还原失败不丢备份，借用不结束；所有权改认还原时的计数，重试能成功
        let board = FakeBoard(image)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.begin("Tonight").get()
        board.restoreFails = true
        #expect(borrow.end(t) == .restoreFailed)
        #expect(borrow.busy, "借用没结束")
        #expect(borrow.stillOwned(t), "还原清空后剪贴板仍归这次借用")
        board.restoreFails = false
        #expect(borrow.end(t) == .restored)
        #expect(board.items == image)
        #expect(!borrow.busy)
    }
    @Test func copyDuringBackupIsNotCleared() {
        // 第 3 轮 P1-02：备份期间用户复制了新内容，不能接着清空剪贴板
        let board = FakeBoard(image); board.copyDuringSnapshot = "备份期间复制的"
        let borrow = ClipboardBorrow(board: board)
        #expect(borrow.begin("Tonight") == .failure(.changedDuringBackup))
        #expect(board.items == [["public.utf8-plain-text": Data("备份期间复制的".utf8)]])
    }
    @Test func failedWriteWithFailedPutBackKeepsBackup() throws {
        // 写入失败、放回也失败：备份照留，之后能重试还原
        let board = FakeBoard(image); board.writeFails = true; board.restoreFails = true
        let borrow = ClipboardBorrow(board: board)
        guard case let .failure(.writeFailedNotRestored(t)) = borrow.begin("Tonight") else { Issue.record("应报写入失败且没放回"); return }
        #expect(borrow.busy)
        board.restoreFails = false
        #expect(borrow.end(t) == .restored)
        #expect(board.items == image)
    }
    @Test func unconfirmedPasteKeepsBackupUntilUserCopies() throws {
        // 第 3 轮 P1-02：输入框没确认收下就不还原、也不丢备份；用户自己复制新内容后放手，新内容保留
        let board = FakeBoard(image)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.begin("Tonight").get()
        #expect(borrow.stillOwned(t) && borrow.busy, "还在等：备份留着")
        board.userCopies("用户新复制的")
        #expect(!borrow.stillOwned(t))
        #expect(borrow.end(t) == .keptUserCopy)
        #expect(!borrow.busy)
    }
    @Test func userCanKeepTranslation() throws {
        // 第 4 轮：一直没确认时用户在菜单栏或退出前选「保留译文」
        let board = FakeBoard(image)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.begin("Tonight").get()
        #expect(borrow.release(t) == .keptTranslation)
        #expect(!borrow.busy)
        #expect(board.items == [["public.utf8-plain-text": Data("Tonight".utf8)]])
    }
    @Test func abortBeforePasteRestoresBackup() throws {
        // 第 3 轮 P1-01：借好后发现目标变了，中止粘贴，按所有权放回原内容
        let board = FakeBoard(image)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.begin("Tonight").get()
        #expect(borrow.end(t) == .restored)
        #expect(board.items == image)
    }
}
