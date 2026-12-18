// 划词翻译：只用 macOS 自带的 Apple 翻译（Translation 框架，本机完成，文字不出电脑）。
// 方向见 DigitalWorldCore/LanguageDirection：中文译成英文，其余语言译成简体中文。PRD v2（docs/product/2026-12-18-AI划词助手-PRD-v2.md）。
import DigitalWorldCore
import Foundation
import Translation

enum TranslateOutcome {
    case done(text: String, from: String, to: String)
    case failed(String)
}

enum Translator {
    static let zh = Locale.Language(identifier: "zh-Hans")
    static let en = Locale.Language(identifier: "en")

    /// 对话里用的语言名，和系统设置「翻译语言」列表的叫法一致。
    static func name(_ language: Locale.Language) -> String {
        let id = language.minimalIdentifier
        if id == "zh" || id.hasPrefix("zh-Hans") || id == "zh-CN" { return "中文（简体）" }
        if id.hasPrefix("zh") { return "中文（繁体）" }
        if id.hasPrefix("en") { return "英语" }
        return Locale(identifier: "zh-Hans").localizedString(forLanguageCode: language.languageCode?.identifier ?? id) ?? id
    }

    static func packHint(_ source: Locale.Language, _ target: Locale.Language) -> String {
        "没下载语言包：打开「系统设置 → 通用 → 语言与地区 → 翻译语言」，下载「\(name(source))」和「\(name(target))」后再试。"
    }

    static func translate(_ text: String) async -> TranslateOutcome {
        let direction = LanguageDirection.decide(text)
        let source = Locale.Language(identifier: direction.source), target = Locale.Language(identifier: direction.target)
        guard #available(macOS 26.0, *) else { return .failed("划词翻译要 macOS 26 或更新的系统。") }
        do {
            let session = TranslationSession(installedSource: source, target: target)
            let response = try await session.translate(text)
            return .done(text: response.targetText, from: name(source), to: name(target))
        } catch where TranslationError.notInstalled ~= error {
            return .failed(packHint(source, target))
        } catch where TranslationError.unsupportedSourceLanguage ~= error || TranslationError.unsupportedTargetLanguage ~= error
                    || TranslationError.unsupportedLanguagePairing ~= error {
            return .failed("Apple 翻译不支持\(name(source))译成\(name(target))。")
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
