// 万物悬浮窗的判定（#199）。
import CoreGraphics
import Testing
@testable import DigitalWorldCore

@Suite struct OverlayTests {
    let area = CGSize(width: 1440, height: 860)

    @Test func firstSizeKeepsRatioAndFitsScreen() {
        let wide = OverlayRules.firstSize(source: CGSize(width: 1600, height: 1000), area: area)
        #expect(wide == CGSize(width: 520, height: 325))
        let small = OverlayRules.firstSize(source: CGSize(width: 300, height: 200), area: area)
        #expect(small == CGSize(width: 300, height: 200), "小的不放大")
        let strip = OverlayRules.firstSize(source: CGSize(width: 3000, height: 40), area: area)
        #expect(strip.width <= area.width * 0.9 + 1, "长条不撑出屏幕")
        #expect(OverlayRules.firstSize(source: .zero, area: area).width > 0)
    }

    @Test func refitOnlyWhenSourceChanged() {
        let old = CGSize(width: 800, height: 600)
        #expect(OverlayRules.refit(panel: CGSize(width: 400, height: 300), source: old, previous: old) == nil)
        #expect(OverlayRules.refit(panel: CGSize(width: 400, height: 300), source: CGSize(width: 800, height: 400), previous: old) == CGSize(width: 400, height: 200))
        #expect(OverlayRules.refit(panel: CGSize(width: 400, height: 300), source: .zero, previous: old) == nil)
    }

    @Test func opacityStaysVisible() {
        #expect(OverlayRules.opacity(0) == 0.2)
        #expect(OverlayRules.opacity(5) == 1)
        #expect(OverlayRules.opacity(.nan) == 1)
        #expect(OverlayRules.opacity(0.5) == 0.5)
    }

    @Test func clickOrDrag() {
        #expect(OverlayRules.isClick(from: CGPoint(x: 10, y: 10), to: CGPoint(x: 12, y: 11)))
        #expect(!OverlayRules.isClick(from: CGPoint(x: 10, y: 10), to: CGPoint(x: 20, y: 10)))
    }

    @Test func pixelsAreCappedAndEven() {
        let big = OverlayRules.pixels(source: CGSize(width: 1728, height: 1117), scale: 2)
        #expect(big.width == 1920 && big.height % 2 == 0 && big.height < 1920)
        let tiny = OverlayRules.pixels(source: CGSize(width: 101, height: 33), scale: 1)
        #expect(tiny.width % 2 == 0 && tiny.height % 2 == 0)
        let none = OverlayRules.pixels(source: .zero, scale: 2)
        #expect(none.width >= 2 && none.height >= 2)
    }

    @Test func regionBecomesDisplayLocalTopLeft() {
        // 副屏在主屏右侧、底边高 100
        let screen = CGRect(x: 1440, y: 100, width: 1920, height: 1080)
        #expect(OverlayRules.displayRect(region: CGRect(x: 1540, y: 980, width: 300, height: 200), screen: screen) == CGRect(x: 100, y: 0, width: 300, height: 200))
        #expect(OverlayRules.displayRect(region: CGRect(x: 1400, y: 200, width: 100, height: 100), screen: screen).width == 60, "超出屏幕的部分裁掉")
        #expect(OverlayRules.displayRect(region: CGRect(x: 0, y: 0, width: 100, height: 50), screen: screen) == .zero)
    }

    @Test func regionFromAnyCorner() {
        let r = OverlayRules.region(from: CGPoint(x: 200, y: 200), to: CGPoint(x: 100, y: 50))
        #expect(r == CGRect(x: 100, y: 50, width: 100, height: 150))
        #expect(OverlayRules.region(from: .zero, to: CGPoint(x: 5, y: 300)) == nil, "误点不算框选")
    }

    @Test func pinTakesTheFrontWindowOfThatApp() {
        let box = CGRect(x: 0, y: 0, width: 800, height: 600)
        let list: [(id: UInt32, pid: Int32, layer: Int, bounds: CGRect)] = [(1, 9, 0, box), (2, 3, 25, box), (3, 3, 0, CGRect(x: 0, y: 0, width: 300, height: 40)), (4, 3, 0, box), (5, 3, 0, box)]
        #expect(OverlayRules.front(of: 3, in: list) == 4, "菜单和细条不算，取最前面的普通窗口")
        #expect(OverlayRules.front(of: 7, in: list) == nil)
    }

    @Test func ownerIsTopmostNormalWindow() {
        let box = CGRect(x: 0, y: 0, width: 100, height: 100), p = CGPoint(x: 50, y: 50)
        let list: [(pid: Int32, layer: Int, bounds: CGRect)] = [(9, 0, box), (1, 25, box), (2, 0, CGRect(x: 200, y: 0, width: 10, height: 10)), (3, 0, box), (4, 0, box)]
        #expect(OverlayRules.owner(at: p, windows: list, excluding: 9) == 3)
        #expect(OverlayRules.owner(at: CGPoint(x: 999, y: 999), windows: list, excluding: 9) == nil)
    }

    @Test func windowIsMatchedOnlyWhenUnmistakable() {
        let box = CGRect(x: 10, y: 20, width: 300, height: 200)
        let list: [(id: UInt32, pid: Int32, layer: Int, bounds: CGRect)] = [(1, 9, 0, box), (2, 5, 25, box), (3, 6, 0, box.offsetBy(dx: 0.4, dy: 0)), (4, 7, 0, box.offsetBy(dx: 40, dy: 0))]
        #expect(OverlayRules.window(matching: box, in: list, excluding: 9)?.id == 3)
        #expect(OverlayRules.window(matching: box, in: list + [(5, 8, 0, box)], excluding: 9) == nil, "两个对得上就不猜")
        #expect(OverlayRules.window(matching: .zero, in: list, excluding: 9) == nil)
    }
}
