// 工具轮盘（#232）：坐标换算、快捷键登记结果、滚轮键归谁、剪贴板给不给看、磁盘瘦身入口。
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
    }
}
