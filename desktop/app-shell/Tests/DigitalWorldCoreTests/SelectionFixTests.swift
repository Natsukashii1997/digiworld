// 2026-12-22 真机反馈的回归：微信里选中「tommy」报「不支持瑞典语」，选中「我爱你」报「拷贝到的不是文字」。
import Foundation
import Testing
@testable import DigitalWorldCore

@Suite struct ShortLatinDirectionTests {
    @Test func shortEnglishIsNotGuessedAsOtherLanguage() {
        // 系统识别器对这些短词分别猜成瑞典语、波兰语、加泰罗尼亚语、土耳其语、丹麦语、荷兰语，把握都不到 0.9
        for word in ["tommy", "Tommy", "@tommy", "OK", "hi", "baby", "budget", "gift", "brief", "design review", "Hi Tommy", "iPhone 17", "lol"] {
            #expect(LanguageDirection.decide(word) == ("en", "zh-Hans"), "\(word)")
        }
    }
    @Test func englishDictionaryWordBeatsConfidentGuess() {
        // 识别器有九成把握说「alleviate」是意大利语：英语词典里有就按英语
        #expect(LanguageDirection.decide("alleviate", isEnglish: { $0 == "alleviate" }) == ("en", "zh-Hans"))
        #expect(LanguageDirection.decide("danke", isEnglish: { _ in false }) == ("de", "zh-Hans"), "不是英语词、又很有把握：照识别结果")
    }
    @Test func confidentOrAccentedForeignTextKeepsItsLanguage() {
        #expect(LanguageDirection.decide("Schönes Wochenende") == ("de", "zh-Hans"))
        #expect(LanguageDirection.decide("Buenos días") == ("es", "zh-Hans"))
        #expect(LanguageDirection.decide("Merci beaucoup") == ("fr", "zh-Hans"))
        #expect(LanguageDirection.decide("Vi ses i morgon på kontoret").source == "sv", "真的瑞典语句子不冒充英语")
        #expect(LanguageDirection.decide("Привет").source == "ru", "没把握时只在 Apple 翻译支持的语言里挑，不猜成保加利亚语")
        #expect(LanguageDirection.decide("café", isEnglish: { $0 == "café" }).source == "en", "带重音但英语词典里有")
        #expect(LanguageDirection.decide("ＯＫ").source == "en", "全角字母按半角认")
    }
    @Test func mixedTextFollowsTheMainLanguage() {
        for text in ["明天 meeting 改到 3pm", "这个feature的deadline是下周五", "Kevin 说 budget 不够", "tommy哥开心"] {
            #expect(LanguageDirection.decide(text) == ("zh-Hans", "en"), "\(text)")
        }
        for text in ["OK，我知道了，see you tomorrow at the office", "Please review the 设计稿 before Friday", "好的 thanks a lot for your help"] {
            #expect(LanguageDirection.decide(text) == ("en", "zh-Hans"), "\(text)")
        }
        #expect(LanguageDirection.decide("関西国際空港駅発着時刻表 KIX").source == "ja", "夹字母的全汉字日文仍认日文")
    }
}

/// 能分步写入、能让某个类型读不出的假剪贴板。
private final class StepBoard: Clipboard {
    var changeCount = 0
    var items: [[String: Data]]
    var partlyUnreadable = false
    init(_ items: [[String: Data]]) { self.items = items }
    func snapshot() -> [[String: Data]]? { partlyUnreadable ? nil : items }
    func plainText() -> String? { items.lazy.compactMap { $0["public.utf8-plain-text"] }.first.flatMap { String(data: $0, encoding: .utf8) } }
    func writeLocalOnly(_ text: String) -> (count: Int, ok: Bool) { put(text); return (changeCount, true) }
    func restore(_ items: [[String: Data]]) -> (count: Int, ok: Bool) { changeCount += 1; self.items = items; return (changeCount, true) }
    func clear() { changeCount += 1; items = [] }
    func put(_ text: String) { changeCount += 1; items = [["public.utf8-plain-text": Data(text.utf8)]] }
}

@Suite struct SlowCopyTests {
    let old: [[String: Data]] = [["public.utf8-plain-text": Data("原来的".utf8)]]

    @Test func clearedButNotYetWrittenKeepsWaiting() throws {
        // 原应用先清空、隔一会儿才写文字：不能在中间那一刻就断定「不是文字」并把旧内容放回去
        let board = StepBoard(old)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.beginCopy().get()
        board.clear()
        #expect(borrow.claimCopy(t, giveUp: false) == .waiting)
        #expect(borrow.claim(on: board.changeCount) == .own, "剪贴板历史不记中间这一步")
        board.items = [["public.utf8-plain-text": Data("我爱你".utf8)]] // 同一次清空后写入，计数不变
        #expect(borrow.claimCopy(t, giveUp: false) == .copied(text: "我爱你"))
        #expect(borrow.end(t) == .restored && board.items == old)
    }
    @Test func secondWriteOfTheSameCopyIsClaimed() throws {
        let board = StepBoard(old)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.beginCopy().get()
        board.changeCount += 1; board.items = [["com.example.rich": Data([1])]]
        #expect(borrow.claimCopy(t, giveUp: false) == .waiting)
        board.put("我爱你")
        #expect(borrow.claimCopy(t, giveUp: false) == .copied(text: "我爱你"))
        #expect(borrow.end(t) == .restored && board.items == old)
    }
    @Test func oneUnreadableTypeDoesNotHideTheText() throws {
        let board = StepBoard(old)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.beginCopy().get()
        board.put("我爱你"); board.partlyUnreadable = true // 自有格式读不出，纯文字是好的
        #expect(borrow.claimCopy(t, giveUp: false) == .copied(text: "我爱你"))
    }
    @Test func reallyNotTextGivesUpAtDeadline() throws {
        let board = StepBoard(old)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.beginCopy().get()
        board.changeCount += 1; board.items = [["public.png": Data([9])]]
        #expect(borrow.claimCopy(t, giveUp: false) == .waiting)
        #expect(borrow.claimCopy(t, giveUp: true) == .copied(text: nil))
        #expect(borrow.end(t) == .restored && board.items == old, "放弃时照样还原")
    }
    @Test func nothingCopiedStaysWaitingEvenAtDeadline() throws {
        let board = StepBoard(old)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.beginCopy().get()
        #expect(borrow.claimCopy(t, giveUp: true) == .waiting, "剪贴板没变过：由调用方取消，不还原")
        borrow.cancelCopy(t)
        #expect(board.changeCount == 0 && !borrow.busy)
    }
}
