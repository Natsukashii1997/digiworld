import AppKit

struct BallPosition: Codable { var edge: String; var fraction: Double }
// 用户 2026-12-14：便签栏拖到哪就停在哪；记的是左上角，换屏或屏幕变小时收回屏内。
struct PanelPosition: Codable { var display: String; var left: Double; var top: Double }
enum Geometry {
    // 用户 2026-10-28：悬浮球太小，32 → 48。
    static let hit: CGFloat = 48
    static func clamp(_ value: CGFloat, _ lo: CGFloat, _ hi: CGFloat) -> CGFloat { min(max(value, lo), max(lo, hi)) }
    static func ball(_ position: BallPosition, in screen: CGRect) -> CGRect {
        let x = position.edge == "left" ? screen.minX + 8 : screen.maxX - 8 - hit
        let fraction = min(max(position.fraction, 0), 1)
        return CGRect(x: clamp(x,screen.minX,screen.maxX-hit), y: screen.minY + 8 + max(0,screen.height-16-hit)*fraction, width:hit,height:hit)
    }
    static func position(_ frame: CGRect, in screen: CGRect) -> BallPosition {
        BallPosition(edge:frame.midX < screen.midX ? "left":"right",fraction:Double(clamp((frame.minY-screen.minY-8)/max(1,screen.height-16-hit),0,1)))
    }
    static func panel(ball: CGRect, screen: CGRect) -> CGRect {
        let width: CGFloat = min(368, screen.width-24), height: CGFloat = min(600,screen.height-24)
        let x = ball.midX < screen.midX ? ball.maxX+8 : ball.minX-8-width
        return CGRect(x:clamp(x,screen.minX+12,screen.maxX-width-12),y:clamp(ball.maxY-height,screen.minY+12,screen.maxY-height-12),width:width,height:height)
    }
    static func panel(saved: PanelPosition, screen: CGRect) -> CGRect {
        let width: CGFloat = min(368, screen.width-24), height: CGFloat = min(600,screen.height-24)
        return CGRect(x:clamp(CGFloat(saved.left),screen.minX+12,screen.maxX-width-12),y:clamp(CGFloat(saved.top)-height,screen.minY+12,screen.maxY-height-12),width:width,height:height)
    }
    static func check() {
        for screen in [CGRect(x:0,y:25,width:1440,height:850),CGRect(x:-1920,y:0,width:1920,height:1080),CGRect(x:0,y:0,width:800,height:420)] {
            for edge in ["left","right"] { for fraction in [-1.0,0,0.5,1,2] {
                let ball = ball(BallPosition(edge:edge,fraction:fraction),in:screen), panel = panel(ball:ball,screen:screen)
                precondition(screen.contains(ball));precondition(screen.contains(panel));precondition(panel.width==368);precondition(panel.height==min(600,screen.height-24))
            }}
            for (left,top) in [(screen.midX-100,screen.midY+200),(screen.minX-5000,screen.maxY+5000),(screen.maxX+5000,screen.minY-5000)] {
                let placed = panel(saved:PanelPosition(display:"x",left:Double(left),top:Double(top)),screen:screen)
                precondition(screen.contains(placed));precondition(placed.width==368);precondition(placed.height==min(600,screen.height-24))
            }
        }
        let kept = panel(saved:PanelPosition(display:"x",left:400,top:700),screen:CGRect(x:0,y:25,width:1440,height:850))
        precondition(kept.minX==400 && kept.maxY==700)
    }
}
