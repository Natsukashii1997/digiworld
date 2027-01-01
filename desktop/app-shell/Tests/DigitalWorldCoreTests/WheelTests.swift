// 工具轮盘（#232）：坐标换算、快捷键登记结果、滚轮键归谁、剪贴板给不给看、磁盘瘦身入口、网页发来的玻璃形状（#236）。
import CoreGraphics
import Foundation
import Testing
@testable import DigitalWorldCore

@Suite struct WheelTests {
    @Test func placeUsesTopLeftOrigin() {
        // 主屏 1920×1080，程序坞 65 点高、菜单栏 30 点高
        let main = WheelRules.place(mouse: CGPoint(x: 700, y: 600), screen: CGRect(x: 0, y: 0, width: 1920, height: 1080), visible: CGRect(x: 0, y: 65, width: 1920, height: 985))
        #expect(main.at == CGPoint(x: 700, y: 480))
        #expect(main.area.left == 0 && main.area.top == 30 && main.area.right == 1920 && main.area.bottom == 1015)
    }

    @Test func placeOnSecondScreenStartsFromThatScreen() {
        let side = WheelRules.place(mouse: CGPoint(x: -1000, y: -200), screen: CGRect(x: -1440, y: -300, width: 1440, height: 900), visible: CGRect(x: -1440, y: -300, width: 1440, height: 875))
        #expect(side.at == CGPoint(x: 440, y: 800))
        #expect(side.area.left == 0 && side.area.top == 25 && side.area.right == 1440 && side.area.bottom == 900)
    }

    @Test func hotKeyTakenIsNotJustFailed() {
        #expect(WheelRules.hotKey(status: 0) == .ready)
        #expect(WheelRules.hotKey(status: -9878) == .taken)
        #expect(WheelRules.hotKey(status: -50) == .failed(-50))
    }

    @Test func wheelButtonIsTakenWholeOrNotAtAll() {
        // 按下归了轮盘，拖动和松开也归它
        #expect(WheelRules.take(.down, button: 2, modified: false, held: false) == (.open, true))
        #expect(WheelRules.take(.drag, button: 2, modified: false, held: true) == (.move, true))
        #expect(WheelRules.take(.up, button: 2, modified: false, held: true) == (.swallow, false))
        // 按下之后才按住修饰键，松开照样归轮盘
        #expect(WheelRules.take(.up, button: 2, modified: true, held: true) == (.swallow, false))
    }

    @Test func modifiedWheelButtonGoesToTheApp() {
        #expect(WheelRules.take(.down, button: 2, modified: true, held: false) == (.pass, false))
        #expect(WheelRules.take(.drag, button: 2, modified: true, held: false) == (.pass, false))
        #expect(WheelRules.take(.up, button: 2, modified: false, held: false) == (.pass, false))
    }

    @Test func sideButtonsAreLeftAlone() {
        for press in [WheelRules.Press.down, .drag, .up] {
            #expect(WheelRules.take(press, button: 3, modified: false, held: false) == (.pass, false))
            #expect(WheelRules.take(press, button: 4, modified: false, held: true) == (.pass, true)) // 按着滚轮键时碰到侧键，不影响手上这一下
        }
    }

    @Test func secretsStayHiddenEvenWhenClicked() {
        #expect(WheelRules.withheld(secret: true, quiet: false, clicked: true) != nil)
        #expect(WheelRules.withheld(secret: true, quiet: true, clicked: false) != nil)
    }

    @Test func pausedReadsOnlyOnClick() {
        #expect(WheelRules.withheld(secret: false, quiet: true, clicked: false) != nil)
        #expect(WheelRules.withheld(secret: false, quiet: true, clicked: true) == nil)
        #expect(WheelRules.withheld(secret: false, quiet: false, clicked: false) == nil)
    }

    @Test func diskSlimUsesMainScreenTopLeft() {
        #expect(WheelRules.diskSlim(at: CGPoint(x: 700.25, y: 600), mainTop: 1080).absoluteString == "diskslim://panel/toggle?x=700.2&y=480.0&w=1&h=1")
        #expect(WheelRules.diskSlim(at: CGPoint(x: 700, y: 600), mainTop: 1080, clean: true).absoluteString == "diskslim://clean/picked?x=700.0&y=480.0&w=1&h=1")
    }

    @Test func captureUsesMainScreenTopLeft() {
        #expect(WheelRules.capture(at: CGPoint(x: 700.25, y: 600), mainTop: 1080, row: "none").absoluteString == "materialsnap://capture?x=700.2&y=480.0&row=none")
        #expect(WheelRules.capture(at: CGPoint(x: -300, y: 1200), mainTop: 1080, row: "1234567890123456789").absoluteString == "materialsnap://capture?x=-300.0&y=-120.0&row=1234567890123456789", "左边、上面的副屏是负数")
    }

    @Test func slipKeepsItsTopAndStaysOnScreen() {
        let area = CGRect(x: 0, y: 65, width: 1920, height: 985), size = CGSize(width: 368, height: 200)
        #expect(WheelRules.slip(top: CGPoint(x: 700, y: 600), size: size, area: area) == CGRect(x: 700, y: 400, width: 368, height: 200))
        #expect(WheelRules.slip(top: CGPoint(x: 700, y: 600), size: CGSize(width: 368, height: 300), area: area).maxY == 600, "写长了往下长")
        #expect(WheelRules.slip(top: CGPoint(x: 1900, y: 1070), size: size, area: area) == CGRect(x: 1552, y: 850, width: 368, height: 200), "右上角")
        #expect(WheelRules.slip(top: CGPoint(x: -20, y: 100), size: size, area: area) == CGRect(x: 0, y: 65, width: 368, height: 200), "左下角")
    }

    private func piece(_ change: [String: Any] = [:]) -> [String: Any] {
        ["id": "fan", "key": "2", "box": [10, 20, 100, 60], "corner": 12, "outline": [[0, 0, 100, 0, 100, 60, 0, 60], [40, 20, 60, 20, 50, 30]], "enter": ["turn": 9]].merging(change) { $1 }
    }

    @Test func glassKeepsTheShapeFromThePage() throws {
        let parts = try #require(WheelRules.glass([piece(), ["id": "card", "box": [1.5, 2, 300, 80], "corner": 400]]))
        #expect(parts.count == 2)
        #expect(parts[0].box == CGRect(x: 10, y: 20, width: 100, height: 60) && parts[0].key == "2" && parts[0].turn == 9 && parts[0].scale == 1)
        #expect(parts[0].outline.map(\.count) == [4, 3])
        #expect(parts[1].outline.isEmpty && parts[1].key == "" && parts[1].corner == 40) // 圆角最多到半边
        #expect(WheelRules.glass([[String: Any]]()) == [])
    }

    @Test func glassPathIsFlippedAndHollow() throws {
        let path = WheelRules.path(of: try #require(WheelRules.glass([piece()])).first!)
        #expect(path.boundingBox == CGRect(x: 0, y: 0, width: 100, height: 60))
        #expect(path.contains(CGPoint(x: 5, y: 5), using: .evenOdd))
        #expect(!path.contains(CGPoint(x: 50, y: 36), using: .evenOdd)) // 网页里离上边 24，翻过来离下边 36
        #expect(path.contains(CGPoint(x: 50, y: 24), using: .evenOdd))
    }

    @Test func brokenGlassIsRefusedWhole() {
        let bad: [[String: Any]] = [["box": [0, 0, 100]], ["box": [0, 0, 0, 10]], ["box": [0, 0, 90000, 10]], ["box": [0, Double.nan, 10, 10]], ["box": ["0", 0, 10, 10]], ["outline": [[0, 0, 1]]], ["outline": [[0, 0, 1, 1, 2]]],
                                    ["outline": [Any]()], ["outline": "M0 0"], ["outline": [[Double](repeating: 1, count: 4002)]], ["id": 3]]
        for change in bad { #expect(WheelRules.glass([piece(), piece(["id": "x"]).merging(change) { $1 }]) == nil, "\(change)") }
        #expect(WheelRules.glass([piece(), piece()]) == nil) // 同一块说两遍
        #expect(WheelRules.glass((0..<7).map { piece(["id": "\($0)"]) }) == nil)
        #expect(WheelRules.glass(nil) == nil && WheelRules.glass("x") == nil)
        let wild = WheelRules.glass([piece(["enter": ["turn": 9000, "scale": -3]])])?.first
        #expect(wild?.turn == 45 && wild?.scale == 0.5)
    }

    @Test func zoomKeepsTheCenterStill() {
        let center = CGPoint(x: 700, y: 300)
        for anchor in [CGPoint.zero, CGPoint(x: 960, y: 540)] { // 图层变换以锚点为原点
            let move = WheelRules.zoom(0.95, about: center, anchor: anchor), at = CGPoint(x: center.x - anchor.x, y: center.y - anchor.y).applying(move)
            #expect(abs(at.x + anchor.x - center.x) < 0.001 && abs(at.y + anchor.y - center.y) < 0.001)
        }
    }

    @Test func tipNeverSitsUnderThePointer() {
        let visible = CGRect(x: 0, y: 80, width: 1440, height: 790), size = CGSize(width: 450, height: 24)
        for y in stride(from: 80.0, through: 900, by: 3) {
            for x in [0.0, 200, 720, 1439] {
                let mouse = CGPoint(x: x, y: y), at = WheelRules.tip(mouse: mouse, size: size, visible: visible), box = CGRect(origin: at, size: size)
                #expect(!box.insetBy(dx: 0, dy: -8).contains(mouse), "鼠标在 \(mouse)")
                #expect(box.minX >= 12 && box.maxX <= 1428 && box.maxY <= visible.maxY - 4 && box.minY > 0)
            }
        }
        #expect(WheelRules.tip(mouse: CGPoint(x: 720, y: 400), size: size, visible: visible) == CGPoint(x: 495, y: 412))
    }

    @Test func clickableTipWaitsForThePersonToComeBack() {
        let away = (0..<600).reduce(0) { sum, second in WheelRules.seen(sum, idle: Double(second) + 3) }
        #expect(away == 0) // 走开十分钟，提示还在
        #expect((0..<WheelRules.tipStays).reduce(away) { sum, _ in WheelRules.seen(sum, idle: 0.4) } == WheelRules.tipStays)
    }
}
