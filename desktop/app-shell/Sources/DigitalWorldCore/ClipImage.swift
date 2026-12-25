// 剪贴板图片缩小（#195、#247）：列表用小图，存进历史库；轮盘详情卡要看清时从原图现缩，不另存。不碰 AppKit，便于单测。
import Foundation
import ImageIO
import UniformTypeIdentifiers

public enum ClipImage {
    public static let thumb = 240 // 长边像素：列表和格子里的小图

    /// 详情卡要的长边像素，由网页按显示大小和屏幕倍率算好：一次缩到位，网页再缩一道字就发毛。没给或离谱的收回到范围里。
    public static func wanted(_ raw: Any?) -> Int { max(thumb, min((raw as? NSNumber)?.intValue ?? 800, 1600)) }

    /// 缩到长边不超过 most，出 PNG；本来就小的不放大。读不出来返回 nil。
    public static func shrink(_ data: Data, most: Int) -> Data? {
        let options = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: most,
                       kCGImageSourceCreateThumbnailWithTransform: true] as CFDictionary
        let out = NSMutableData()
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options),
              let target = CGImageDestinationCreateWithData(out, UTType.png.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(target, image, nil)
        return CGImageDestinationFinalize(target) ? out as Data : nil
    }
}
