// 一个悬浮窗（#199）：不抢焦点的置顶小窗，画面来自系统屏幕采集（窗口、区域）或一张图片。
// 拖动挪位置、拖边缩放、点一下回原应用；鼠标移上去出工具条（回原应用、透明度、关闭）。画面只在内存里显示，不保存。
import AppKit
import ApplicationServices
import DigitalWorldCore
import ScreenCaptureKit

final class OverlayItem: NSObject, SCStreamOutput, SCStreamDelegate, NSWindowDelegate {
    enum Kind: String { case window, region, image }
    let id: Int
    let kind: Kind
    let title: String
    let appName: String?
    private(set) var problem: String?
    /// 关掉、停住、改透明度后通知控制器
    var changed: () -> Void = {}
    var closed: (OverlayItem) -> Void = { _ in }

    private let panel: NSPanel
    private let view: OverlayView
    private let queue = DispatchQueue(label: "cn.personal-ai-workbench.overlay")
    private let sourcePid: Int32?
    private let windowID: CGWindowID?
    private var sourceSize: CGSize
    private var scale: CGFloat
    private var stream: SCStream?
    private var timer: Timer?
    private var done = false

    init(id: Int, kind: Kind, title: String, appName: String?, sourceSize: CGSize, scale: CGFloat, pid: Int32?, windowID: CGWindowID?, image: NSImage? = nil) {
        self.id = id
        self.kind = kind
        self.title = title
        self.appName = appName
        self.sourceSize = sourceSize
        self.scale = scale
        sourcePid = pid
        self.windowID = windowID
        let area = (NSScreen.main ?? NSScreen.screens[0]).visibleFrame
        let size = OverlayRules.firstSize(source: sourceSize, area: area.size)
        let offset = CGFloat((id % OverlayRules.maxItems) * 28)
        let frame = NSRect(x: area.maxX - size.width - 24 - offset, y: area.maxY - size.height - 24 - offset, width: size.width, height: size.height)
        view = OverlayView(frame: NSRect(origin: .zero, size: size), canReturn: pid != nil)
        panel = NSPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel, .resizable], backing: .buffered, defer: false)
        super.init()
        panel.isFloatingPanel = true
        panel.level = .floating
        panel.hidesOnDeactivate = false
        panel.isReleasedWhenClosed = false
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.contentAspectRatio = size
        panel.contentMinSize = NSSize(width: min(size.width, OverlayRules.minSide), height: min(size.height, OverlayRules.minSide * size.height / size.width))
        panel.title = "悬浮窗：\(title)"
        panel.delegate = self
        panel.contentView = view
        view.onClick = { [weak self] in self?.returnToSource() }
        view.onClose = { [weak self] in self?.close() }
        view.onOpacity = { [weak self] value in self?.setOpacity(value) }
        if let image { view.show(image: image) }
        panel.orderFrontRegardless()
    }

    var opacity: Double { Double(panel.alphaValue) }
    func setOpacity(_ value: Double) {
        panel.alphaValue = CGFloat(OverlayRules.opacity(value))
        view.sync(opacity: opacity)
        changed()
    }

    // MARK: 画面

    func start(filter: SCContentFilter, sourceRect: CGRect?) {
        let stream = SCStream(filter: filter, configuration: configuration(sourceRect), delegate: self)
        self.stream = stream
        self.sourceRect = sourceRect
        do { try stream.addStreamOutput(self, type: .screen, sampleHandlerQueue: queue) } catch { return stop("采集不了画面：\(overlayReason(error))") }
        stream.startCapture { [weak self] error in
            DispatchQueue.main.async {
                guard let self else { return }
                if self.done { stream.stopCapture { _ in } ; return } // 还没开始就被关掉：别留着一路采集
                if let error { self.stop("采集不了画面：\(overlayReason(error))") }
            }
        }
        if kind == .window {
            let timer = Timer(timeInterval: 1, repeats: true) { [weak self] _ in self?.follow() }
            timer.tolerance = 0.3
            RunLoop.main.add(timer, forMode: .common)
            self.timer = timer
        }
    }
    private var sourceRect: CGRect?

    private func configuration(_ rect: CGRect?) -> SCStreamConfiguration {
        let config = SCStreamConfiguration(), size = OverlayRules.pixels(source: sourceSize, scale: scale)
        config.width = size.width
        config.height = size.height
        config.scalesToFit = true
        config.showsCursor = false
        config.capturesAudio = false
        config.ignoreShadowsSingleWindow = true
        config.minimumFrameInterval = CMTime(value: 1, timescale: 30)
        config.queueDepth = 4
        if let rect { config.sourceRect = rect }
        return config
    }

    /// 原窗口现在不在屏幕上（最小化、隐藏或在别的桌面）：画面可能停住，在页面上说明，还原后自动消失
    private var away = false
    /// 原窗口改了大小：采集分辨率和悬浮窗比例跟着变。
    private func follow() {
        guard let windowID, problem == nil else { return }
        let gone = !Self.onScreen(windowID)
        if gone != away { away = gone; changed() }
        guard let bounds = Self.bounds(of: windowID),
              let size = OverlayRules.refit(panel: panel.frame.size, source: bounds.size, previous: sourceSize) else { return }
        sourceSize = bounds.size
        panel.contentAspectRatio = bounds.size
        panel.setFrame(NSRect(x: panel.frame.minX, y: panel.frame.maxY - size.height, width: size.width, height: size.height), display: true)
        stream?.updateConfiguration(configuration(nil)) { error in
            if let error { NSLog("数码世界：悬浮窗换分辨率失败：%@", error.localizedDescription) }
        }
    }

    private static func onScreen(_ id: CGWindowID) -> Bool {
        let info = (CGWindowListCopyWindowInfo([.optionIncludingWindow], id) as? [[String: Any]])?.first
        return info?[kCGWindowIsOnscreen as String] as? Bool ?? false
    }
    static func bounds(of id: CGWindowID) -> CGRect? {
        guard let info = (CGWindowListCopyWindowInfo([.optionIncludingWindow], id) as? [[String: Any]])?.first,
              let dict = info[kCGWindowBounds as String] as? NSDictionary else { return nil }
        return CGRect(dictionaryRepresentation: dict)
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, sample.isValid, let buffer = sample.imageBuffer,
              let info = (CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]])?.first,
              let raw = info[.status] as? Int, SCFrameStatus(rawValue: raw) == .complete,
              let surface = CVPixelBufferGetIOSurface(buffer)?.takeUnretainedValue() else { return }
        DispatchQueue.main.async { [weak self] in
            guard let self, self.problem == nil, !self.done else { return }
            self.view.show(surface: surface)
        }
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        let ended = (error as NSError).code == SCStreamError.Code.userStopped.rawValue
        DispatchQueue.main.async { [weak self] in
            self?.stop(ended ? "已在系统里停止共享这个画面。" : self?.kind == .window ? "原窗口已经关掉，画面停住了。" : "画面停住了：\(overlayReason(error))")
        }
    }

    /// 停住但不消失：盖一句原因，由用户自己关。
    private func stop(_ reason: String) {
        guard !done, problem == nil else { return }
        problem = reason
        timer?.invalidate()
        stream = nil
        view.show(problem: reason)
        changed()
    }

    func close() {
        guard !done else { return }
        done = true
        timer?.invalidate()
        stream?.stopCapture { _ in }
        stream = nil
        panel.orderOut(nil)
        panel.contentView = nil
        closed(self)
    }

    // MARK: 回原应用

    var canReturn: Bool { sourcePid != nil }

    /// 激活原应用；有辅助功能权限时再把那一个窗口抬到最前（一个应用开着好几个窗口时才认得准）。
    @discardableResult func returnToSource() -> Bool {
        guard let sourcePid, let app = NSRunningApplication(processIdentifier: sourcePid), !app.isTerminated else { return false }
        if let windowID, AXIsProcessTrusted(), let bounds = Self.bounds(of: windowID) { AXText.raiseWindow(pid: sourcePid, frame: bounds) }
        app.activate(options: [])
        // 数码世界自己不在最前时，系统可能不理这次激活；过一会儿还没到前面，就照「再打开一次」的办法叫它出来
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
            guard !app.isActive, !app.isTerminated, let url = app.bundleURL else { return }
            let config = NSWorkspace.OpenConfiguration()
            config.addsToRecentItems = false
            NSWorkspace.shared.openApplication(at: url, configuration: config)
        }
        return true
    }

    var payload: [String: Any] {
        var out: [String: Any] = ["id": id, "kind": kind.rawValue, "title": title, "opacity": opacity, "canReturn": canReturn]
        if let appName { out["app"] = appName }
        if let problem { out["problem"] = problem } else if away { out["away"] = true }
        return out
    }
}

/// 系统的录屏错误换成看得懂的话。
func overlayReason(_ error: Error?) -> String {
    guard let error else { return "没找到这块屏幕" }
    return (error as? SCStreamError)?.code == .userDeclined ? "还没有「屏幕录制」权限。在系统设置里打开后，退出数码世界再打开一次。" : error.localizedDescription
}

/// 画面 + 移上去才出现的工具条。
final class OverlayView: NSView {
    var onClick: () -> Void = {}
    var onClose: () -> Void = {}
    var onOpacity: (Double) -> Void = { _ in }
    private let picture = NSView()
    private let bar = NSVisualEffectView()
    private let slider = NSSlider(value: 1, minValue: OverlayRules.opacityRange.lowerBound, maxValue: 1, target: nil, action: nil)
    private let notice = NSTextField(wrappingLabelWithString: "")
    private let canReturn: Bool
    private var grab: (mouse: NSPoint, origin: NSPoint)?

    init(frame: NSRect, canReturn: Bool) {
        self.canReturn = canReturn
        super.init(frame: frame)
        wantsLayer = true
        layer?.cornerRadius = 8
        layer?.masksToBounds = true
        layer?.backgroundColor = NSColor.black.cgColor
        picture.frame = bounds
        picture.autoresizingMask = [.width, .height]
        picture.wantsLayer = true
        picture.layer?.contentsGravity = .resizeAspect
        addSubview(picture)
        notice.alignment = .center
        notice.textColor = .white
        notice.backgroundColor = NSColor.black.withAlphaComponent(0.75)
        notice.drawsBackground = true
        notice.isHidden = true
        addSubview(notice)
        buildBar()
    }
    required init?(coder: NSCoder) { fatalError("不从 nib 加载") }

    private func buildBar() {
        bar.material = .hudWindow
        bar.state = .active
        bar.wantsLayer = true
        bar.layer?.cornerRadius = 6
        bar.isHidden = true
        func button(_ symbol: String, _ label: String, _ action: Selector) -> NSButton {
            let b = NSButton(image: NSImage(systemSymbolName: symbol, accessibilityDescription: label) ?? NSImage(), target: self, action: action)
            b.isBordered = false
            b.toolTip = label
            b.setAccessibilityLabel(label)
            b.widthAnchor.constraint(equalToConstant: 26).isActive = true
            b.heightAnchor.constraint(equalToConstant: 26).isActive = true
            return b
        }
        slider.target = self
        slider.action = #selector(slide)
        slider.toolTip = "透明度"
        slider.setAccessibilityLabel("透明度")
        slider.controlSize = .small
        slider.widthAnchor.constraint(greaterThanOrEqualToConstant: 24).isActive = true
        slider.widthAnchor.constraint(lessThanOrEqualToConstant: 90).isActive = true
        var views: [NSView] = [button("xmark", "关掉悬浮窗", #selector(closeTapped)), slider]
        if canReturn { views.append(button("arrow.up.forward.app", "回原应用", #selector(returnTapped))) }
        let stack = NSStackView(views: views)
        stack.spacing = 4
        stack.edgeInsets = NSEdgeInsets(top: 2, left: 4, bottom: 2, right: 4)
        stack.translatesAutoresizingMaskIntoConstraints = false
        bar.addSubview(stack)
        bar.translatesAutoresizingMaskIntoConstraints = false
        addSubview(bar)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: bar.topAnchor), stack.bottomAnchor.constraint(equalTo: bar.bottomAnchor),
            stack.leadingAnchor.constraint(equalTo: bar.leadingAnchor), stack.trailingAnchor.constraint(equalTo: bar.trailingAnchor),
            bar.topAnchor.constraint(equalTo: topAnchor, constant: 6), bar.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 6),
            bar.trailingAnchor.constraint(lessThanOrEqualTo: trailingAnchor, constant: -6),
        ])
    }

    override func layout() {
        super.layout()
        let height = min(ceil(notice.sizeThatFits(NSSize(width: bounds.width, height: 200)).height) + 4, bounds.height)
        notice.frame = NSRect(x: 0, y: (bounds.height - height) / 2, width: bounds.width, height: height)
    }

    func show(surface: IOSurfaceRef) { setContents(surface) }
    func show(image: NSImage) { setContents(image) }
    private func setContents(_ value: Any) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        picture.layer?.contents = value
        CATransaction.commit()
    }
    func show(problem: String) {
        notice.stringValue = problem
        notice.isHidden = false
    }
    func sync(opacity: Double) { slider.doubleValue = opacity }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self))
    }
    override func mouseEntered(with event: NSEvent) { bar.isHidden = false }
    override func mouseExited(with event: NSEvent) { bar.isHidden = true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    // 自己处理拖动：点一下和拖动要分得开
    override func mouseDown(with event: NSEvent) { grab = window.map { (Self.point(of: event), $0.frame.origin) } }
    /// 事件发生时的屏幕坐标（左下为原点）。窗口跟着手走，不能用窗口内坐标算。
    private static func point(of event: NSEvent) -> NSPoint {
        guard let at = event.cgEvent?.location, let top = NSScreen.screens.first?.frame.maxY else { return NSEvent.mouseLocation }
        return NSPoint(x: at.x, y: top - at.y)
    }
    override func mouseDragged(with event: NSEvent) {
        guard let grab else { return }
        let now = Self.point(of: event)
        guard !OverlayRules.isClick(from: grab.mouse, to: now) || window?.frame.origin != grab.origin else { return }
        window?.setFrameOrigin(NSPoint(x: grab.origin.x + now.x - grab.mouse.x, y: grab.origin.y + now.y - grab.mouse.y))
    }
    override func mouseUp(with event: NSEvent) {
        defer { grab = nil }
        guard let grab, window?.frame.origin == grab.origin, OverlayRules.isClick(from: grab.mouse, to: Self.point(of: event)) else { return }
        onClick()
    }

    override func menu(for event: NSEvent) -> NSMenu? {
        let menu = NSMenu()
        func add(_ title: String, _ action: Selector, tag: Int = 0) {
            let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
            item.target = self
            item.tag = tag
            menu.addItem(item)
        }
        if canReturn { add("回原应用", #selector(returnTapped)); menu.addItem(.separator()) }
        for percent in [100, 75, 50, 25] { add("不透明度 \(percent)%", #selector(preset), tag: percent) }
        menu.addItem(.separator())
        add("关掉悬浮窗", #selector(closeTapped))
        return menu
    }
    @objc private func slide() { onOpacity(slider.doubleValue) }
    @objc private func preset(_ item: NSMenuItem) { onOpacity(Double(item.tag) / 100) }
    @objc private func closeTapped() { onClose() }
    @objc private func returnTapped() { onClick() }
}
