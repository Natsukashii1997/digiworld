// 翻译方向（PRD v2）：中文译成英文，其他语言译成简体中文。
// 先看文字特征：有假名是日文、有谚文是韩文（「・」「゠」这类假名区里的公共标点不算）；再看语言识别；
// 汉字比例只在短文本且识别不确定时兜底（识别器常把很短的中文认成日文），不覆盖可信的其他语言结果。
// 中文夹英文按哪种为主定方向；很短的无重音拉丁文字识别器基本靠猜（「tommy」猜瑞典语，把握 0.13），拿不准一律按英语。
import Foundation
import NaturalLanguage

public enum LanguageDirection {
    /// 假名，去掉区间里中日文都用的「゠」(30A0)、「・」(30FB) 和半角「･」(FF65)。
    static let kana: [ClosedRange<UInt32>] = [0x3041...0x3096, 0x3099...0x309F, 0x30A1...0x30FA, 0x30FC...0x30FF, 0x31F0...0x31FF, 0xFF66...0xFF9D]
    static let hangul: [ClosedRange<UInt32>] = [0xAC00...0xD7AF, 0x1100...0x11FF, 0x3130...0x318F]
    /// 兜底只用于这么短的文本（不算空白）。
    static let shortLimit = 12
    /// 不带重音的拉丁文字短到这个数（字母数）以内，识别结果没把握就按英语。
    static let shortLatinLimit = 24
    /// Apple 翻译能译成中文的语言（macOS 27 本机查得）。没把握时只在这里面挑，免得把俄语猜成它不支持的保加利亚语；很有把握时照实报。
    static let translatable: Set<String> = ["ar", "de", "en", "es", "fr", "hi", "id", "it", "ja", "ko", "nl", "pl", "pt", "ru", "th", "tr", "uk", "vi", "zh-Hans", "zh-Hant"]
    /// 没把握时改挑支持的语言，至少要有这么多把握。
    static let plausible = 0.2
    /// 识别结果的把握达到这个数就照它走。
    static let sure = 0.9

    /// isEnglish：查一个词是不是英语词（外壳接系统拼写词典）；不给就只看识别结果。
    public static func decide(_ text: String, isEnglish: (String) -> Bool = { _ in false }) -> (source: String, target: String) {
        let text = normalized(text)
        let scalars = text.unicodeScalars.filter { !CharacterSet.whitespacesAndNewlines.contains($0) }
        func has(_ ranges: [ClosedRange<UInt32>]) -> Bool { scalars.contains { s in ranges.contains { $0.contains(s.value) } } }
        guard scalars.contains(where: \.properties.isAlphabetic) else { return ("en", "zh-Hans") } // 只有网址、数字、符号
        if has(kana) { return ("ja", "zh-Hans") }
        if has(hangul) { return ("ko", "zh-Hans") }
        let isHan: (Unicode.Scalar) -> Bool = { (0x4E00...0x9FFF).contains($0.value) || (0x3400...0x4DBF).contains($0.value) }
        let han = scalars.filter(isHan).count
        let words = latinWords(text)
        if han > 0, !words.isEmpty {
            // 中英夹杂：英文词比汉字多、又多到像句子（「用 Claude Code」不算）才当外文；三个词以上、带英文虚词的短句也算（「Please call 张三 now」；「to B 业务」不算）。
            // 否则只拿汉字部分去认（中文、繁体还是日文）
            let sentence = words.contains { functionWords.contains($0.lowercased()) }
            if words.count > max(han, 4) || (sentence && words.count >= max(han, 3)) { return latin(text, words: words, isEnglish: isEnglish) }
            return decide(String(String.UnicodeScalarView(scalars.filter(isHan))))
        }
        if han == 0, !words.isEmpty, scalars.allSatisfy({ !$0.properties.isAlphabetic || isLatin($0) }) {
            return latin(text, words: words, isEnglish: isEnglish)
        }
        let top = recognize(text)
        if let top, top.key.rawValue.hasPrefix("zh") {
            // 繁体只在很有把握时才认（「好」这类简繁同形的字按简体）
            return (top.key.rawValue == "zh-Hant" && top.value >= sure ? "zh-Hant" : "zh-Hans", "en")
        }
        // 长文本一律照识别结果走（含识别不出的情况），兜底只给短文本
        let unsure = scalars.count <= shortLimit && (top.map { $0.value < sure } ?? true)
        if unsure, !scalars.isEmpty, Double(han) / Double(scalars.count) >= 0.3 { return ("zh-Hans", "en") }
        return (top?.key.rawValue ?? "en", "zh-Hans")
    }

    /// 要查英语词典的词：只有短文本才查。外壳先在主线程查好，再到后台判断方向。
    public static func wordsToLookUp(_ text: String) -> [String] {
        let words = latinWords(normalized(text))
        return words.joined().count <= shortLatinLimit ? words : []
    }

    private static func recognize(_ text: String) -> (key: NLLanguage, value: Double)? {
        let recognizer = NLLanguageRecognizer()
        recognizer.processString(text)
        let guesses = recognizer.languageHypotheses(withMaximum: 5)
        guard let top = guesses.max(by: { $0.value < $1.value }), top.value < sure else { return guesses.max { $0.value < $1.value } }
        // 换成支持的语言也要有几分把握，否则照实报第一名（丹麦语、捷克语不冒充德语）
        return guesses.filter { translatable.contains($0.key.rawValue) && $0.value >= plausible }.max { $0.value < $1.value } ?? top
    }

    /// 英文句子里才有的虚词；中文里夹的英文多是名词，不带这些（不收 a、i：「选 A」）。
    private static let functionWords: Set<String> = [
        "the", "is", "are", "was", "were", "am", "be", "do", "does", "did", "to", "of", "at", "in", "on", "for", "from", "with",
        "and", "or", "but", "you", "he", "she", "we", "they", "it", "my", "your", "this", "that", "what", "how", "why", "when", "where", "who",
        "please", "can", "will", "not", "now",
    ]

    private static func isLatin(_ s: Unicode.Scalar) -> Bool { s.properties.isAlphabetic && s.value < 0x250 || (0x1E00...0x1EFF).contains(s.value) }

    /// 去掉网址、邮箱、文件路径（它们不说明是哪种语言），全角字母数字按半角认。
    private static func normalized(_ text: String) -> String {
        // 各段限长：几千个连续字母（密钥、base64）也不会反复回溯
        let links = #"[A-Za-z][A-Za-z0-9+.\-]{1,15}://[!-~]+|[A-Za-z0-9._%+\-]{1,64}@[A-Za-z0-9\-]{1,63}\.[A-Za-z0-9.\-]+"#
            + #"|www\.[!-~]+|[A-Za-z0-9\-]{1,63}(\.[A-Za-z0-9\-]{1,63}){1,4}/[!-~]*|~?/[A-Za-z0-9._\-]{1,64}/[!-~]*"#
        let rest = text.contains { "@/.".contains($0) } ? text.replacingOccurrences(of: links, with: " ", options: .regularExpression) : text
        return String(String.UnicodeScalarView(rest.unicodeScalars.map {
            (0xFF01...0xFF5E).contains($0.value) ? Unicode.Scalar($0.value - 0xFEE0)! : $0
        }))
    }

    /// 连在一起的拉丁字母算一个词。
    private static func latinWords(_ text: String) -> [String] {
        text.unicodeScalars.split { !isLatin($0) }.map { String(String.UnicodeScalarView($0)) }
    }

    /// 拉丁字母的外文：译成中文，只需定是哪种语言。
    private static func latin(_ text: String, words: [String], isEnglish: (String) -> Bool) -> (source: String, target: String) {
        guard let top = recognize(text), !top.key.rawValue.hasPrefix("zh"), top.key != .japanese else { return ("en", "zh-Hans") }
        let letters = words.joined()
        if top.key != .english, letters.count <= shortLatinLimit {
            let ascii = letters.unicodeScalars.allSatisfy(\.isASCII), unsure = top.value < sure
            // 没把握：不带重音或英语词典里有，按英语；很有把握：不带重音且词典里有才推翻
            if (unsure && ascii) || ((unsure || ascii) && words.allSatisfy(isEnglish)) { return ("en", "zh-Hans") }
        }
        return (top.key.rawValue, "zh-Hans")
    }
}

/// Apple 翻译把每处换行都写成一个空行：译文段数和原文行数对得上时，照原文的换行还原；对不上就不动。
public enum LineBreaks {
    public static func restore(source: String, result: String) -> String {
        func lines(_ s: String) -> [String] { s.components(separatedBy: .newlines) }
        func blank(_ s: String) -> Bool { s.allSatisfy(\.isWhitespace) }
        // \r\n 先并成一个换行，免得多算一行
        let origin = lines(source.replacingOccurrences(of: "\r\n", with: "\n"))
        var parts = lines(result).filter { !blank($0) }[...]
        guard parts.count > 1, origin.filter({ !blank($0) }).count == parts.count else { return result }
        return origin.map { blank($0) ? "" : parts.removeFirst() }.joined(separator: "\n")
    }
}

/// 语言包变体：系统把「英语」分成美国、英国等几种，只下了其中一种时，`en` 仍报没装。
/// 按同一语言、同一文字（中文简体不会换成繁体）找已下载的那一对；都没下载返回 nil。
public enum LanguageVariants {
    /// 「语言-文字」：en-GB、en、en-US 都是 en-Latn；zh-Hans 是 zh-Hans，zh-Hant-TW 是 zh-Hant。
    public static func family(_ identifier: String) -> String {
        let parts = Locale.Language(identifier: identifier).maximalIdentifier.split(separator: "-")
        return parts.prefix(2).joined(separator: "-")
    }

    public static func pick(source: String, target: String, supported: [String],
                            installed: (String, String) async -> Bool) async -> (source: String, target: String)? {
        func variants(_ code: String) -> [String] {
            var out = [code]
            for s in supported where family(s) == family(code) && !out.contains(s) { out.append(s) }
            return out
        }
        for s in variants(source) {
            for t in variants(target) where await installed(s, t) { return (s, t) }
        }
        return nil
    }
}
