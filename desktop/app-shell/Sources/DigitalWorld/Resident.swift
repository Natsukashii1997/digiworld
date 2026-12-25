// 常驻：关掉窗口不退出，菜单栏留一个图标（打开数码世界、工具轮盘、划词翻译开关、开机自启、退出）；第一次启动登记开机自启。
// #selection 页经 dwNative 消息读划词状态、请求辅助功能授权。PRD v2 第 4 节第 2 条（常浩 12-18「都按推荐」）。
import AppKit
import ApplicationServices
import DigitalWorldCore
import ServiceManagement
import WebKit

final class Resident: NSObject, WKScriptMessageHandlerWithReply, NSMenuDelegate {
    let selection: SelectionController
    let clipboard: ClipboardHistoryController
    let overlay: OverlayController
    let wheel: WheelController
    let slip: SlipPanel
    let openWindow: () -> Void
    private var status: NSStatusItem?
    /// 这次运行里有过没授权的时候：之后再授权，这个进程仍读不到别的应用（#214 实测），要重启才生效。
    private var ranUntrusted = false
    private var trustTimer: Timer?
    /// 正在为授权生效而重启：退出后由 main.swift 重新打开。
    private(set) var relaunching = false

    static let loginOffKey = "loginItemUserOff"
    /// 只有装在「应用程序」或「个人应用程序」里的正式版才登记开机自启、弹授权：试装副本（work/app-shell）不碰这两项，拷进「应用程序」也不算
    let installed = !AppCopy.trial(Bundle.main.bundleIdentifier) && ["/Applications/", NSHomeDirectory() + "/Applications/"].contains { Bundle.main.bundlePath.hasPrefix($0) }

    init(selection: SelectionController, clipboard: ClipboardHistoryController, overlay: OverlayController, wheel: WheelController, slip: SlipPanel, openWindow: @escaping () -> Void) {
        self.selection = selection
        self.clipboard = clipboard
        self.overlay = overlay
        self.wheel = wheel
        self.slip = slip
        self.openWindow = openWindow
    }

    func start() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.image = NSImage(systemSymbolName: "character.bubble", accessibilityDescription: "数码世界")
        let menu = NSMenu()
        menu.delegate = self
        item.menu = menu
        status = item
        // 开机自启：没登记过、常浩也没在菜单里关掉，才登记；登记失败下次启动再试（不写成功标记）
        if installed, !UserDefaults.standard.bool(forKey: Self.loginOffKey), [.notRegistered, .notFound].contains(SMAppService.mainApp.status) { // 没登记过的应用有时报 notFound（#193 实机：系统登录项里没有记录）
            setLogin(true)
        }
        if installed, !UserDefaults.standard.bool(forKey: "axPrompted"), !AXIsProcessTrusted() {
            UserDefaults.standard.set(true, forKey: "axPrompted")
            requestAccessibility()
        }
        selection.start()
        clipboard.start()
        wheel.answer("dwNative", with: self)
        wheel.answer("dwOverlay", with: overlay)
        wheel.askAccess = { [weak self] in self?.requestAccessibility() }
        // 对眼前那个应用做的几件事（#240）
        wheel.grab = { [weak self] pid, done in self?.selection.grab(pid: pid, done: done) }
        wheel.translate = { [weak self] pid, mouse, replace in self?.selection.translate(pid: pid, near: mouse, replace: replace) }
        wheel.pin = { [weak self] pid in self?.overlay.pin(pid: pid) }
        wheel.slip = { [weak self] mouse in self?.slip.open(near: mouse) }
        wheel.start()
        watchTrust()
    }

    /// 授权状态变了系统会发这条通知；启动时就没授权的再每 2 秒看一次，授权后停。
    private func watchTrust() {
        DistributedNotificationCenter.default().addObserver(forName: Notification.Name("com.apple.accessibility.api"), object: nil, queue: .main) { [weak self] _ in
            // 通知先到，状态稍后才更新。用定时器不用主队列：重启要等离开确认，从主队列的任务里发起会和确认结果互相等死（实测）
            Timer.scheduledTimer(withTimeInterval: 0.5, repeats: false) { _ in self?.trustChanged() }
        }
        trustChanged()
    }

    private func trustChanged() {
        wheel.trustChanged() // 滚轮键呼出靠这项授权（#232）
        guard AXIsProcessTrusted() else {
            ranUntrusted = true
            if trustTimer == nil { trustTimer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in self?.trustChanged() } }
            return
        }
        trustTimer?.invalidate(); trustTimer = nil
        if ranUntrusted, installed, !relaunching { relaunch() }
    }

    /// 走正常退出：页面有没保存的内容、剪贴板还没还原时照旧先问；选了留下就不重启，菜单里留着入口。
    @objc func relaunch() {
        relaunching = true
        NSApp.terminate(nil)
        relaunching = false // 走到这里说明没退出
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        func add(_ title: String, _ action: Selector, on: Bool? = nil) {
            let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
            item.target = self
            if let on { item.state = on ? .on : .off }
            menu.addItem(item)
        }
        add("打开数码世界", #selector(open))
        wheel.menuItems().forEach(menu.addItem) // 工具轮盘（#232）
        menu.addItem(.separator())
        add("剪贴板历史…", #selector(openClipboard)) // 菜单栏太挤、剪贴板图标被挡住时从这里开（#195）
        menu.addItem(overlay.menuItem()) // 万物悬浮窗（#199）
        menu.addItem(.separator())
        add("划词翻译", #selector(toggleSelection), on: selection.enabled)
        if !AXIsProcessTrusted() { add("授权辅助功能（划词要用）…", #selector(requestAccessibilityAction)) }
        else if ranUntrusted { add("重启数码世界，让授权生效", #selector(relaunch)) }
        if installed { add("开机自动打开", #selector(toggleLogin), on: SMAppService.mainApp.status == .enabled) }
        // 替换借了剪贴板、还没确认输入框收下：让用户自己选还原或保留（不按时间自动还原）
        if selection.result.hasPendingClipboard {
            menu.addItem(.separator())
            let failed = selection.result.pendingRestoreFailed
            add(failed ? "重试还原替换前的剪贴板" : "还原替换前的剪贴板", #selector(restoreClipboard))
            add(failed ? "放弃替换前的剪贴板内容" : "保留译文在剪贴板", #selector(keepTranslation))
            if !failed { menu.items.last(where: { $0.action == #selector(restoreClipboard) })?.toolTip = "输入框还没确认收下译文；如果它之后才处理粘贴，粘进去的会是原来的内容。" }
        }
        menu.addItem(.separator())
        let quit = NSMenuItem(title: "退出数码世界", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        menu.addItem(quit)
    }

    @objc func open() { openWindow() }
    @objc func openClipboard() { clipboard.openPanel() }
    @objc func toggleSelection() { selection.enabled.toggle() }
    @objc func requestAccessibilityAction() { requestAccessibility() }
    @objc func restoreClipboard() {
        guard selection.result.restorePendingClipboard() == .restoreFailed else { return }
        let alert = NSAlert()
        alert.messageText = "还是没能还原剪贴板"
        alert.informativeText = "原来的内容还暂存在数码世界里，可以稍后在菜单栏再试，或者选择放弃。"
        alert.runModal()
    }
    @objc func keepTranslation() { selection.result.keepPendingTranslation() }
    @objc func toggleLogin() { setLogin(SMAppService.mainApp.status != .enabled) }

    /// 登记或取消开机自启；常浩主动关掉的记下来，以后启动不再自动登记。失败写进系统日志，不假装成功。
    func setLogin(_ on: Bool) {
        guard installed else { return }
        do {
            if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
            UserDefaults.standard.set(!on, forKey: Self.loginOffKey)
        } catch {
            NSLog("数码世界：开机自启%@失败：%@", on ? "登记" : "取消", error.localizedDescription)
        }
    }

    func requestAccessibility() {
        let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
        _ = AXIsProcessTrustedWithOptions(options)
    }

    func statusPayload() async -> [String: Any] {
        let login: String
        switch SMAppService.mainApp.status {
        case .enabled: login = "enabled"
        case .requiresApproval: login = "requiresApproval"
        default: login = installed ? "off" : "notInstalled"
        }
        return ["shell": true, "enabled": selection.enabled, "accessibility": AXIsProcessTrusted(),
                "languagePacks": await Translator.packStatus(), "loginItem": login,
                "build": Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? ""]
    }

    // 页面调用：window.webkit.messageHandlers.dwNative.postMessage({action}) → 返回划词状态
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let action = (message.body as? [String: Any])?["action"] as? String ?? "status"
        Task { @MainActor in
            switch action {
            case "requestAccessibility": self.requestAccessibility()
            case "openAccessibilitySettings":
                NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")!)
            case "enable": self.selection.enabled = true
            case "disable": self.selection.enabled = false
            case "loginOn": self.setLogin(true)
            default: break
            }
            replyHandler(await self.statusPayload(), nil)
        }
    }
}
