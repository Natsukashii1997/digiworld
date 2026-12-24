// 万物悬浮窗（#199）的判定：初始大小、透明度、点击还是拖动、坐标换算、采集分辨率。纯逻辑，便于单测。
import CoreGraphics
import Foundation

public enum OverlayRules {
    /// 同时最多几个：每个窗口、区域各占一路屏幕采集。
    public static let maxItems = 6
    public static let opacityRange = 0.2...1.0
    public static let minSide: CGFloat = 120
    static let firstLongSide: CGFloat = 520
    /// 采集画面最长边的像素数：悬浮窗通常比原窗口小，不按原尺寸采，省电。
    static let maxPixels: CGFloat = 1920

    public static func opacity(_ value: Double) -> Double {
        value.isFinite ? min(max(value, opacityRange.lowerBound), opacityRange.upperBound) : 1
    }

    /// 刚浮出来的大小：按原比例缩到长边 520，不放大，也不超过屏幕可用区的六成；再窄也留够放按钮的宽度。
    public static func firstSize(source: CGSize, area: CGSize) -> CGSize {
        guard source.width > 0, source.height > 0 else { return CGSize(width: 320, height: 200) }
        let scale = min(1, firstLongSide / max(source.width, source.height), area.width * 0.6 / source.width, area.height * 0.6 / source.height)
        let size = CGSize(width: source.width * scale, height: source.height * scale)
        let grow = max(1, minSide / min(size.width, size.height))
        let grown = CGSize(width: size.width * grow, height: size.height * grow)
        // 特别长的条：放大到最短边够用会撑出屏幕，这时以不出屏幕为准
        let fit = min(1, area.width * 0.9 / grown.width, area.height * 0.9 / grown.height)
        return CGSize(width: (grown.width * fit).rounded(), height: (grown.height * fit).rounded())
    }

    /// 原窗口大小变了：宽度不动，高度跟着新比例走。没变返回 nil。
    public static func refit(panel: CGSize, source: CGSize, previous: CGSize) -> CGSize? {
        guard source.width > 0, source.height > 0, abs(source.width - previous.width) >= 1 || abs(source.height - previous.height) >= 1 else { return nil }
        return CGSize(width: panel.width, height: (panel.width * source.height / source.width).rounded())
    }

    /// 按下到抬起没挪开：算点一下（回原应用）；挪开了算拖动。
    public static func isClick(from: CGPoint, to: CGPoint) -> Bool { hypot(to.x - from.x, to.y - from.y) < 4 }

    /// 采集画面的像素大小：长边封顶，取偶数。
    public static func pixels(source: CGSize, scale: CGFloat) -> (width: Int, height: Int) {
        let w = max(source.width * scale, 2), h = max(source.height * scale, 2), k = min(1, maxPixels / max(w, h))
        func even(_ v: CGFloat) -> Int { max(2, Int((v * k / 2).rounded()) * 2) }
        return (even(w), even(h))
    }

    /// 屏幕上框出来的区域（原点在左下）换成这块屏幕自己的坐标（原点在左上），给采集用。
    public static func displayRect(region: CGRect, screen: CGRect) -> CGRect {
        let inside = region.intersection(screen)
        guard !inside.isNull else { return .zero }
        return CGRect(x: inside.minX - screen.minX, y: screen.maxY - inside.maxY, width: inside.width, height: inside.height)
    }

    /// 两个角拉出来的框；太小当成没框。
    public static func region(from a: CGPoint, to b: CGPoint) -> CGRect? {
        let rect = CGRect(x: min(a.x, b.x), y: min(a.y, b.y), width: abs(a.x - b.x), height: abs(a.y - b.y))
        return rect.width >= 24 && rect.height >= 24 ? rect : nil
    }

    /// 15.2 之前系统不说选中的是哪个窗口：按画面的位置和大小去认，正好只有一个对得上才算，认不准就当不知道。
    public static func window(matching rect: CGRect, in windows: [(id: UInt32, pid: Int32, layer: Int, bounds: CGRect)], excluding own: Int32) -> (id: UInt32, pid: Int32)? {
        let near = { (a: CGFloat, b: CGFloat) in abs(a - b) < 1 }
        let found = windows.filter { $0.layer == 0 && $0.pid != own && near($0.bounds.minX, rect.minX) && near($0.bounds.minY, rect.minY) && near($0.bounds.width, rect.width) && near($0.bounds.height, rect.height) }
        return found.count == 1 ? (found[0].id, found[0].pid) : nil
    }

    /// 某个应用最前面的普通窗口（#240「钉住当前窗口」）：windows 从前到后。太小的不算，多半是提示条一类。
    public static func front(of pid: Int32, in windows: [(id: UInt32, pid: Int32, layer: Int, bounds: CGRect)]) -> UInt32? {
        windows.first { $0.pid == pid && $0.layer == 0 && min($0.bounds.width, $0.bounds.height) >= minSide }?.id
    }

    /// 框选区域「回原应用」回到哪：区域中心点上最靠前的普通窗口（层级 0），数码世界自己的不算。
    public static func owner(at point: CGPoint, windows: [(pid: Int32, layer: Int, bounds: CGRect)], excluding own: Int32) -> Int32? {
        windows.first { $0.layer == 0 && $0.pid != own && $0.bounds.contains(point) }?.pid
    }
}
