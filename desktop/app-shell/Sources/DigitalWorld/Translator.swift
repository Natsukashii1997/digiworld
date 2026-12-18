// 划词翻译：只用 macOS 自带的 Apple 翻译（Translation 框架，本机完成，文字不出电脑）。
// 方向：选中的是中文就译成英文，其余语言译成简体中文。PRD v2（docs/product/2026-12-18-AI划词助手-PRD-v2.md）。
import Foundation
import NaturalLanguage
import Translation

enum TranslateOutcome {
    case done(text: String, from: String, to: String)
    case failed(String)
}

enum Translator {
    static let zh = Locale.Language(identifier: "zh-Hans")
    static let en = Locale.Language(identifier: "en")
    static let languagePackHint = "没下载语言包：打开「系统设置 → 通用 → 语言与地区 → 翻译语言」，下载「中文（简体）」和「英语」后再试。"

    /// 中文（汉字占非空白字符三成以上）→ 英文；其余 → 简体中文。
    static func direction(for text: String) -> (source: Locale.Language, target: Locale.Language) {
        let chars = text.unicodeScalars.filter { !CharacterSet.whitespacesAndNewlines.contains($0) }
        let han = chars.filter { (0x4E00...0x9FFF).contains($0.value) || (0x3400...0x4DBF).contains($0.value) }.count
        if !chars.isEmpty, Double(han) / Double(chars.count) >= 0.3 { return (zh, en) }
        let recognizer = NLLanguageRecognizer()
        recognizer.processString(text)
        let code = recognizer.dominantLanguage?.rawValue ?? "en"
        return (code.hasPrefix("zh") ? zh : Locale.Language(identifier: code), code.hasPrefix("zh") ? en : zh)
    }

    static func name(_ language: Locale.Language) -> String {
        let id = language.minimalIdentifier
        if id.hasPrefix("zh") { return "中文" }
        if id.hasPrefix("en") { return "英文" }
        return Locale(identifier: "zh-Hans").localizedString(forLanguageCode: language.languageCode?.identifier ?? id) ?? id
    }

    static func translate(_ text: String) async -> TranslateOutcome {
        let (source, target) = direction(for: text)
        guard #available(macOS 26.0, *) else { return .failed("划词翻译要 macOS 26 或更新的系统。") }
        do {
            let session = TranslationSession(installedSource: source, target: target)
            let response = try await session.translate(text)
            return .done(text: response.targetText, from: name(source), to: name(target))
        } catch let error as TranslationError {
            let cause = String(describing: error)
            if cause.contains("notInstalled") { return .failed(languagePackHint) }
            if cause.contains("unsupported") { return .failed("Apple 翻译不支持\(name(source))译成\(name(target))。") }
            return .failed("翻译没成功：\(error.localizedDescription)")
        } catch {
            return .failed("翻译没成功：\(error.localizedDescription)")
        }
    }

    /// 给 #selection 页看的语言包状态：installed / supported（没下载）/ unsupported。
    static func packStatus() async -> [String: String] {
        guard #available(macOS 26.0, *) else { return ["zh-en": "unsupported", "en-zh": "unsupported"] }
        let availability = LanguageAvailability()
        func label(_ status: LanguageAvailability.Status) -> String {
            switch status { case .installed: return "installed"; case .supported: return "supported"; default: return "unsupported" }
        }
        return ["zh-en": label(await availability.status(from: zh, to: en)),
                "en-zh": label(await availability.status(from: en, to: zh))]
    }
}
