// 工具轮盘（#232）里不碰 AppKit 的判断：屏幕坐标换算、快捷键登记结果、滚轮键归谁、剪贴板给不给看、磁盘瘦身的入口。便于单测。
import CoreGraphics
import Foundation

public enum WheelRules {
    /// 鼠标和能用的范围，换成网页坐标：系统左下为原点、向上为正，网页左上为原点、向下为正。
    /// visible 是去掉菜单栏和程序坞之后的那块。
    public static func place(mouse: CGPoint, screen: CGRect, visible: CGRect) -> (at: CGPoint, area: (left: Double, top: Double, right: Double, bottom: Double)) {
        (CGPoint(x: mouse.x - screen.minX, y: screen.maxY - mouse.y),
         (visible.minX - screen.minX, screen.maxY - visible.maxY, visible.maxX - screen.minX, screen.maxY - visible.minY))
    }

    public enum HotKey: Equatable { case off, ready, taken, failed(Int32) }
    /// 独占登记时，别的应用已经占着同一组，系统回 eventHotKeyExistsErr（-9878）。
    public static func hotKey(status: Int32) -> HotKey {
        switch status {
        case 0: return .ready
        case -9878: return .taken
        default: return .failed(status)
        }
    }

    public enum Button: Equatable { case off, ready, untrusted, failed }
    public enum Press { case down, drag, up }
    public enum Take: Equatable { case pass, open, swallow, move }
    /// 鼠标上按了左右键以外的键，这一下归谁。只认滚轮键（2 号），侧键照旧；按住 ⌘⌥⌃⇧ 再按的交给原应用。
    /// 按下归了轮盘，拖动和松开也得归它，不然原应用会收到半个点击；拖动改成普通移动，按着滚轮键滑，圆盘照样跟着指。
    public static func take(_ press: Press, button: Int64, modified: Bool, held: Bool) -> (take: Take, held: Bool) {
        guard button == 2 else { return (.pass, held) }
        switch press {
        case .down: return modified ? (.pass, false) : (.open, true)
        case .drag: return (held ? .move : .pass, held)
        case .up: return (held ? .swallow : .pass, false)
        }
    }

    /// 轮盘要看「刚复制的文字」时，不给看的原因；能看返回 nil。
    /// - secret: 来源应用打了密码类标记，或者是从不记的应用里复制的：点了也不给。
    /// - quiet: 暂停记录，或者系统每次读都要问：鼠标只是指到时不读，点了才读。
    public static func withheld(secret: Bool, quiet: Bool, clicked: Bool) -> String? {
        if secret { return "刚复制的是密码类内容，或来自不记录的应用，这里不读。" }
        if quiet, !clicked { return "点一下才读刚复制的内容。" }
        return nil
    }

    /// 磁盘瘦身把面板开在给它的位置旁边（约定见 disk-slim docs/PRD.md 3.5）：主屏左上为原点，单位是点。
    public static func diskSlim(at point: CGPoint, mainTop: CGFloat) -> URL {
        URL(string: String(format: "diskslim://panel/toggle?x=%.1f&y=%.1f&w=1&h=1", point.x, mainTop - point.y))!
    }
}
