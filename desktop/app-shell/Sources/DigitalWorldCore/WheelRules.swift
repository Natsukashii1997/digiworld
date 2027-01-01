// 工具轮盘（#232）里不碰 AppKit 的判断：屏幕坐标换算、快捷键登记结果、滚轮键归谁、剪贴板给不给看、磁盘瘦身的入口、网页发来的玻璃形状。便于单测。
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
    /// clean：打开面板后直接清，不出确认页（disk-slim#56，旧版不认，由网页看状态文件决定给不给这一格）。
    public static func diskSlim(at point: CGPoint, mainTop: CGFloat, clean: Bool = false) -> URL {
        URL(string: String(format: "diskslim://%@?x=%.1f&y=%.1f&w=1&h=1", clean ? "clean/picked" : "panel/toggle", point.x, mainTop - point.y))!
    }

    /// 一键收录按呼出轮盘时鼠标所在的位置去收（#265）：主屏左上为原点，单位是点。点那一格时鼠标已经挪开，不能让它看现在的位置。
    /// row 是呼出那一刻指着的消息编号，没指着消息是 none：来了新消息列表会上滚，同一个位置换成别的消息，它对不上就不收。
    public static func capture(at point: CGPoint, mainTop: CGFloat, row: String) -> URL {
        URL(string: String(format: "materialsnap://capture?x=%.1f&y=%.1f&row=%@", point.x, mainTop - point.y, row))!
    }

    /// 便签条放哪（#240）：左上角对着 top，四边都留在屏幕可用区里；变高变矮时顶边不动，放不下才往上挪。
    public static func slip(top: CGPoint, size: CGSize, area: CGRect) -> CGRect {
        let x = max(area.minX, min(top.x, area.maxX - size.width)), y = max(area.minY, min(top.y, area.maxY) - size.height)
        return CGRect(x: x, y: y, width: size.width, height: size.height)
    }

    /// 网页要外壳垫的一块玻璃（#236）。box 是网页坐标（左上为原点、向下为正），outline 是相对 box 左上角的一圈圈点，几圈之间镂空；没有 outline 就是整块圆角矩形。
    /// key 变了才放一次出场动画：从 scale 倍张开，或者从 turn 度顺着环滑过来（顺时针为正）。
    public struct Glass: Equatable {
        public let id: String, key: String, box: CGRect, corner: CGFloat, outline: [[CGPoint]], scale: CGFloat, turn: CGFloat
    }
    /// 网页发来的形状。有一处不对就整个不要：宁可没有玻璃，也不画出错的形状。
    public static func glass(_ raw: Any?) -> [Glass]? {
        guard let list = raw as? [[String: Any]], list.count <= 6 else { return nil }
        var parts: [Glass] = []
        for one in list {
            guard let id = one["id"] as? String, !parts.contains(where: { $0.id == id }), let box = numbers(one["box"], most: 4), box.count == 4, box[2] >= 1, box[3] >= 1, box[2] <= 4000, box[3] <= 4000 else { return nil }
            var outline: [[CGPoint]] = []
            if let loops = one["outline"] {
                guard let loops = loops as? [Any], !loops.isEmpty, loops.count <= 8 else { return nil }
                for loop in loops {
                    guard let flat = numbers(loop, most: 4000), flat.count >= 6, flat.count % 2 == 0 else { return nil }
                    outline.append(stride(from: 0, to: flat.count, by: 2).map { CGPoint(x: flat[$0], y: flat[$0 + 1]) })
                }
            }
            let enter = one["enter"] as? [String: Any], corner = number(one["corner"]) ?? 0, half = min(box[2], box[3]) / 2
            parts.append(Glass(id: id, key: one["key"] as? String ?? "", box: CGRect(x: box[0], y: box[1], width: box[2], height: box[3]), corner: max(0, min(corner, half)), outline: outline,
                               scale: max(0.5, min(number(enter?["scale"]) ?? 1, 1.5)), turn: max(-45, min(number(enter?["turn"]) ?? 0, 45))))
        }
        return parts
    }
    private static func number(_ raw: Any?) -> Double? {
        guard let value = (raw as? NSNumber)?.doubleValue, value.isFinite, abs(value) < 100_000 else { return nil }
        return value
    }
    private static func numbers(_ raw: Any?, most: Int) -> [Double]? {
        guard let list = raw as? [Any], list.count <= most else { return nil }
        let values = list.compactMap(number)
        return values.count == list.count ? values : nil
    }
    /// 玻璃的外形：网页向下为正，图层向上为正，翻过来。
    public static func path(of part: Glass) -> CGPath {
        let path = CGMutablePath()
        for loop in part.outline {
            path.addLines(between: loop.map { CGPoint(x: $0.x, y: part.box.height - $0.y) })
            path.closeSubpath()
        }
        return path
    }
    /// 以 center 为定点缩放 scale 倍，图层要用的变换；anchor 是图层锚点所在的位置。
    public static func zoom(_ scale: CGFloat, about center: CGPoint, anchor: CGPoint) -> CGAffineTransform {
        CGAffineTransform(a: scale, b: 0, c: 0, d: scale, tx: (center.x - anchor.x) * (1 - scale), ty: (center.y - anchor.y) * (1 - scale))
    }
    /// 提示放哪：鼠标上方；上面放不下就放到指针下面，不压在鼠标上，不然能点的提示会抢走这一下点击（#258）。
    public static func tip(mouse: CGPoint, size: CGSize, visible: CGRect) -> CGPoint {
        let above = mouse.y + 12, fits = above + size.height <= visible.maxY - 4
        return CGPoint(x: max(visible.minX + 12, min(mouse.x - size.width / 2, visible.maxX - size.width - 12)), y: fits ? above : min(mouse.y - 24, visible.maxY - 4) - size.height)
    }
    /// 留着等人的提示留多久：只数人在用电脑的秒数（最近 3 秒内动过鼠标或键盘），走开了不数，回来还看得到（#258）。
    public static let tipStays = 10
    public static func seen(_ seconds: Int, idle: Double) -> Int { idle < 3 ? seconds + 1 : seconds }
}
