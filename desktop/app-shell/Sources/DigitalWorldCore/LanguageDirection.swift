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
