// 划词翻译：只用 macOS 自带的 Apple 翻译（Translation 框架，本机完成，文字不出电脑）。
// 方向见 DigitalWorldCore/LanguageDirection：中文译成英文，其余语言译成简体中文。PRD v2（docs/product/2026-12-18-AI划词助手-PRD-v2.md）。
import AppKit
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
    static let coldStartTries = 6

    /// 小窗里显示的语言名。
    static func name(_ language: Locale.Language) -> String {
        let family = LanguageVariants.family(language.maximalIdentifier)
        if family == "zh-Hans" { return "中文" }
        if family == "zh-Hant" { return "繁体中文" }
        if family == "en-Latn" { return "英语" }
        return Locale(identifier: "zh-Hans").localizedString(forLanguageCode: language.languageCode?.identifier ?? language.minimalIdentifier) ?? language.minimalIdentifier
    }

    /// 下载提示里的叫法，和系统设置「翻译语言」列表一致。
    static func packName(_ language: Locale.Language) -> String {
        switch LanguageVariants.family(language.maximalIdentifier) {
        case "zh-Hans": return "中文（普通话，简体）"
        case "zh-Hant": return "中文（普通话，繁体）"
        case "en-Latn": return "英语（美国或英国都行）"
        default: return name(language)
        }
    }

    static func packHint(_ source: Locale.Language, _ target: Locale.Language) -> String {
        "没下载语言包：打开「系统设置 → 通用 → 语言与地区 → 翻译语言」，下载「\(packName(source))」和「\(packName(target))」后再试。"
    }

    /// 用已下载的那种变体（比如只下了英国英语）；都没下载就原样返回，由翻译报没下载。
    @available(macOS 26.0, *)
    static func resolve(_ source: Locale.Language, _ target: Locale.Language) async -> (Locale.Language, Locale.Language)? {
        let availability = LanguageAvailability()
        let supported = await availability.supportedLanguages.map(\.maximalIdentifier)
        guard let pair = await LanguageVariants.pick(source: source.maximalIdentifier, target: target.maximalIdentifier, supported: supported,
                                                     installed: { s, t in
            await availability.status(from: Locale.Language(identifier: s), to: Locale.Language(identifier: t)) == .installed
        }) else { return nil }
        return (Locale.Language(identifier: pair.source), Locale.Language(identifier: pair.target))
    }

    /// 系统自带的英语拼写词典里有没有这个词（本机，不联网）。
    @MainActor static func isEnglishWord(_ word: String) -> Bool {
        NSSpellChecker.shared.checkSpelling(of: word, startingAt: 0, language: "en", wrap: false, inSpellDocumentWithTag: 0, wordCount: nil).location == NSNotFound
    }

    static func translate(_ text: String) async -> TranslateOutcome {
        let words = LanguageDirection.wordsToLookUp(text)
        let known = words.isEmpty ? [] : await MainActor.run { Set(words.filter(isEnglishWord)) }
        let direction = LanguageDirection.decide(text, isEnglish: known.contains)
        let source = Locale.Language(identifier: direction.source), target = Locale.Language(identifier: direction.target)
        guard #available(macOS 26.0, *) else { return .failed("划词翻译要 macOS 26 或更新的系统。") }
        // 系统翻译服务闲置会退出，刚被重新拉起的头半秒多，已下载的语言包也会报「没装」：隔 0.4 秒再试，约 2 秒后仍没有才算真没下载
        for attempt in 0..<coldStartTries {
            if attempt > 0 { try? await Task.sleep(for: .milliseconds(400)) }
            let (installedSource, installedTarget) = await resolve(source, target) ?? (source, target)
            do {
                let session = TranslationSession(installedSource: installedSource, target: installedTarget)
                let response = try await session.translate(text)
                return .done(text: LineBreaks.restore(source: text, result: response.targetText), from: name(source), to: name(target))
            } catch where TranslationError.notInstalled ~= error {
                continue
            } catch where TranslationError.unsupportedSourceLanguage ~= error || TranslationError.unsupportedTargetLanguage ~= error
                        || TranslationError.unsupportedLanguagePairing ~= error {
                return .failed("Apple 翻译不支持\(name(source))译成\(name(target))。")
            } catch {
                return .failed("翻译没成功：\(error.localizedDescription)")
            }
        }
        return .failed(packHint(source, target))
    }

    /// 给 #selection 页看的语言包状态：installed / supported（没下载）/ unsupported。
    static func packStatus() async -> [String: String] {
        guard #available(macOS 26.0, *) else { return ["zh-en": "unsupported", "en-zh": "unsupported"] }
        let availability = LanguageAvailability()
        func label(_ from: Locale.Language, _ to: Locale.Language) async -> String {
            if await resolve(from, to) != nil { return "installed" }
            switch await availability.status(from: from, to: to) { case .unsupported: return "unsupported"; default: return "supported" }
        }
        return ["zh-en": await label(zh, en), "en-zh": await label(en, zh)]
    }
}
