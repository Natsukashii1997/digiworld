// 工具轮盘网页下面的系统玻璃（#236）。网页的 backdrop-filter 糊不到别的应用的窗口，后面的画面要靠这一层糊开。
// 形状由网页给（src/wheel-glass.js），这里只照着铺：以后改轮盘的样子只发网页，不用重装桌面应用。
// macOS 26 起用系统玻璃，边缘带折射；更早的系统用普通的模糊层。
import AppKit
import DigitalWorldCore

final class WheelGlass: NSView {
    private final class Piece {
        let box = NSView(), glass: NSView, mask = CAShapeLayer()
        var part: WheelRules.Glass?
        init() {
            if #available(macOS 26.0, *) {
                let made = NSGlassEffectView()
                made.style = .regular
                made.contentView = NSView()
                glass = made
            } else {
                let made = NSVisualEffectView()
                made.material = .popover
                made.blendingMode = .behindWindow
                made.state = .active // 浮窗不激活数码世界，不写这句就是失焦的灰底
                glass = made
            }
            glass.appearance = NSAppearance(named: .aqua) // 轮盘只有浅色一套
            glass.autoresizingMask = [.width, .height]
            box.wantsLayer = true
            box.addSubview(glass)
        }
    }
    private var pieces: [String: Piece] = [:]

    /// 系统玻璃的外形是图层蒙版，能跟着转和缩放。旧系统的模糊层用蒙版图，不保证跟得上，网页和这里都只淡入。
    static var slides: Bool { if #available(macOS 26.0, *) { return true } else { return false } }

    var isEmpty: Bool { pieces.isEmpty }
    /// 圆心：第一块是表盘。
    private(set) var center = CGPoint.zero

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    func clear() {
        pieces.values.forEach { $0.box.removeFromSuperview() }
        pieces = [:]
    }

    func lay(_ parts: [WheelRules.Glass]) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        defer { CATransaction.commit() }
        for id in pieces.keys where !parts.contains(where: { $0.id == id }) {
            pieces.removeValue(forKey: id)?.box.removeFromSuperview()
        }
        for part in parts {
            let piece = pieces[part.id] ?? Piece(), old = piece.part
            guard old != part else { continue }
            piece.part = part
            pieces[part.id] = piece
            let frame = CGRect(x: part.box.minX, y: bounds.height - part.box.maxY, width: part.box.width, height: part.box.height)
            if part.id == parts.first?.id { center = CGPoint(x: frame.midX, y: frame.midY) }
            piece.box.frame = frame
            piece.glass.frame = piece.box.bounds
            shape(piece, part)
            if piece.box.superview == nil { addSubview(piece.box) }
            if old?.key != part.key { enter(piece, part) }
        }
    }

    private func shape(_ piece: Piece, _ part: WheelRules.Glass) {
        let path = WheelRules.path(of: part), size = piece.box.bounds.size
        if #available(macOS 26.0, *), let glass = piece.glass as? NSGlassEffectView {
            glass.cornerRadius = part.corner
            piece.mask.frame = piece.box.bounds
            piece.mask.fillRule = .evenOdd
            piece.mask.path = path
            piece.box.layer?.mask = part.outline.isEmpty ? nil : piece.mask
        } else if let glass = piece.glass as? NSVisualEffectView {
            // 模糊层认蒙版图，不认图层蒙版
            glass.maskImage = NSImage(size: size, flipped: false) { rect in
                guard let context = NSGraphicsContext.current?.cgContext else { return false }
                context.addPath(part.outline.isEmpty ? CGPath(roundedRect: rect, cornerWidth: part.corner, cornerHeight: part.corner, transform: nil) : path)
                context.fillPath(using: .evenOdd)
                return true
            }
        }
    }

    /// 出场和网页那一层同时、同样地动（时长和曲线照 tool-wheel.css）；开了「减弱动态效果」就只淡入。key 是空的不动，随窗口一起露出来。
    private func enter(_ piece: Piece, _ part: WheelRules.Glass) {
        guard !part.key.isEmpty else { return }
        piece.box.layer?.add(Self.motion("opacity", from: 0, over: 0.16, curve: CAMediaTimingFunction(name: .easeOut)), forKey: "fade")
        guard !part.outline.isEmpty, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else { return }
        if part.turn != 0 { piece.mask.add(Self.motion("transform.rotation.z", from: -part.turn * .pi / 180, over: 0.24), forKey: "enter") } // 图层向上为正，角度反过来
        else if part.scale != 1 { piece.mask.add(Self.motion("transform.scale", from: part.scale, over: 0.24), forKey: "enter") }
    }

    /// 从 from 动到现在的样子。默认曲线就是网页的 --ease。
    static func motion(_ key: String, from: Any, over seconds: Double, curve: CAMediaTimingFunction = CAMediaTimingFunction(controlPoints: 0.2, 0.8, 0.2, 1)) -> CABasicAnimation {
        let move = CABasicAnimation(keyPath: key)
        move.fromValue = from
        move.duration = seconds
        move.timingFunction = curve
        return move
    }
}
