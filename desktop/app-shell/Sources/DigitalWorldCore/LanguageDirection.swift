// 翻译方向（PRD v2）：中文译成英文，其他语言译成简体中文。
// 先看文字特征：有假名是日文、有谚文是韩文；再看语言识别；汉字比例只用来兜底短中文（识别器常把短中文认错）。
import Foundation
import NaturalLanguage

public enum LanguageDirection {
    public static func decide(_ text: String) -> (source: String, target: String) {
        let scalars = text.unicodeScalars.filter { !CharacterSet.whitespacesAndNewlines.contains($0) }
        func has(_ ranges: [ClosedRange<UInt32>]) -> Bool { scalars.contains { s in ranges.contains { $0.contains(s.value) } } }
        if has([0x3040...0x30FF, 0x31F0...0x31FF, 0xFF66...0xFF9D]) { return ("ja", "zh-Hans") }
        if has([0xAC00...0xD7AF, 0x1100...0x11FF, 0x3130...0x318F]) { return ("ko", "zh-Hans") }
        let recognizer = NLLanguageRecognizer()
        recognizer.processString(text)
        let code = recognizer.dominantLanguage?.rawValue
        if let code, code.hasPrefix("zh") { return (code == "zh-Hant" ? "zh-Hant" : "zh-Hans", "en") }
        let han = scalars.filter { (0x4E00...0x9FFF).contains($0.value) || (0x3400...0x4DBF).contains($0.value) }.count
        if !scalars.isEmpty, Double(han) / Double(scalars.count) >= 0.3 { return ("zh-Hans", "en") }
        return (code ?? "en", "zh-Hans")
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
