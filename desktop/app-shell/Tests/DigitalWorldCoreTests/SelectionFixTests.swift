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
        for (text, code) in [("God påske til alle sammen", ["nb", "da"]), ("Dobré ráno", ["cs"]), ("Smørrebrød", ["da"])] {
            #expect(code.contains(LanguageDirection.decide(text).source), "\(text)：不支持的语言照实说，不冒充德语、西班牙语")
        }
        #expect(LanguageDirection.decide("Über", isEnglish: { _ in true }).source == "de", "很有把握又带重音：词典里的外来词不推翻")
        #expect(LanguageDirection.decide("ＯＫ").source == "en", "全角字母按半角认")
    }
    @Test func mixedTextFollowsTheMainLanguage() {
        for text in ["明天 meeting 改到 3pm", "这个feature的deadline是下周五", "Kevin 说 budget 不够", "tommy哥开心", "修 bug", "改 PPT", "用 AI", "给 Tom 发 email", "我用 Claude Code 写 PR",
                     "iPhone 17 Pro Max 多少钱", "帮我看下 https://github.com/foo/bar", "发到 someone@example.com",
                     "用 Claude Code", "跑 npm test", "看 GitHub PR", "MacBook Pro M4 Max 降价了", "Kevin 和 Tommy 都 OK", "选 A", "to B 业务", "to do 清单", "找 IT", "plan A 可以",
                     "看 github.com/foo/bar", "打开 www.example.com/docs/a", "在 /Users/me/work/app 目录"] {
            #expect(LanguageDirection.decide(text) == ("zh-Hans", "en"), "\(text)")
        }
        for text in ["OK，我知道了，see you tomorrow at the office", "Please review the 设计稿 before Friday", "好的 thanks a lot for your help",
                     "What does 你好 mean", "How to say 谢谢", "See you at 国贸", "Please call 张三 now", "I live in 北京 now", "The 设计稿 is ready"] {
            #expect(LanguageDirection.decide(text) == ("en", "zh-Hans"), "\(text)")
        }
        #expect(LanguageDirection.decide("https://a.com/b?c=1").source == "en", "只有网址：不猜语种")
        #expect(LanguageDirection.wordsToLookUp("ａｌｌｅｖｉａｔｅ") == ["alleviate"], "全角也查词典")
        #expect(LanguageDirection.decide("関西国際空港駅発着時刻表 KIX").source == "ja", "夹字母的全汉字日文仍认日文")
    }
}

@Suite struct LineBreaksTests {
    @Test func resultKeepsTheSourceLineBreaks() {
        #expect(LineBreaks.restore(source: "One.\nTwo.\nThree", result: "一。\n\n二。\n\n三") == "一。\n二。\n三", "单个换行不变成空行")
        #expect(LineBreaks.restore(source: "One.\r\nTwo.", result: "一。\n\n二。") == "一。\n二。")
        #expect(LineBreaks.restore(source: "One.\n\nTwo.\nThree", result: "一。\n\n二。\n\n三") == "一。\n\n二。\n三", "原来的空行照留")
        #expect(LineBreaks.restore(source: "One.\nTwo.\nThree", result: "一。二。\n\n三") == "一。二。\n\n三", "行数对不上就不动")
        #expect(LineBreaks.restore(source: "One line", result: "一行") == "一行")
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
        #expect(borrow.claimCopy(t, giveUp: false, at: 10) == .waiting)
        board.put("我爱你")
        #expect(borrow.claimCopy(t, giveUp: false, at: 10.04) == .copied(text: "我爱你"))
        #expect(borrow.end(t) == .restored && board.items == old)
    }
    @Test func lateLookStillClaimsTheSameCopy() throws {
        // 主线程卡了 0.4 秒才来看第二次：两次写入可能挨得很近，仍算原应用的这次拷贝
        let board = StepBoard(old)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.beginCopy().get()
        board.clear()
        #expect(borrow.claimCopy(t, giveUp: false, at: 10) == .waiting)
        board.put("我爱你")
        #expect(borrow.claimCopy(t, giveUp: false, at: 10.4) == .copied(text: "我爱你"))
        #expect(borrow.end(t) == .restored && board.items == old)
    }
    @Test func userCopyWhileWaitingIsKept() throws {
        // 原应用拷贝来的是图片，等文字期间用户自己复制了东西：不翻译它、不覆盖它，历史照记
        let board = StepBoard(old)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.beginCopy().get()
        board.changeCount += 1; board.items = [["public.png": Data([9])]]
        #expect(borrow.claimCopy(t, giveUp: false, at: 10) == .waiting)
        #expect(borrow.claimCopy(t, giveUp: false, at: 10.36) == .waiting)
        board.put("用户自己复制的")
        #expect(borrow.claimCopy(t, giveUp: false, at: 10.4) == .userCopied)
        #expect(borrow.end(t) == .keptUserCopy)
        #expect(board.plainText() == "用户自己复制的" && borrow.claim(on: board.changeCount) == .none && !borrow.busy)
    }
    @Test func endingWhileWaitingForTextRestores() throws {
        // 原应用刚清空就要退出：原内容放回去
        let board = StepBoard(old)
        let borrow = ClipboardBorrow(board: board)
        let t = try borrow.beginCopy().get()
        board.clear()
        #expect(borrow.claimCopy(t, giveUp: false) == .waiting)
        #expect(borrow.end(t) == .restored && board.items == old && !borrow.busy)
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
