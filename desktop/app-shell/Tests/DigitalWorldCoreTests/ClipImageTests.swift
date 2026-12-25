// 剪贴板图片缩小（#195、#247）。
import CoreGraphics
import Foundation
import ImageIO
import Testing
import UniformTypeIdentifiers
@testable import DigitalWorldCore

private func picture(_ width: Int, _ height: Int, as type: UTType = .png) -> Data {
    let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    context.setFillColor(CGColor(red: 0.2, green: 0.4, blue: 0.9, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: width / 2, height: height))
    let out = NSMutableData(), target = CGImageDestinationCreateWithData(out, type.identifier as CFString, 1, nil)!
    CGImageDestinationAddImage(target, context.makeImage()!, nil)
    CGImageDestinationFinalize(target)
    return out as Data
}
private func size(_ data: Data?) -> [Int]? {
    guard let data, let source = CGImageSourceCreateWithData(data as CFData, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { return nil }
    return [image.width, image.height]
}

@Suite struct ClipImageTests {
    @Test func longSideIsCapped() {
        #expect(size(ClipImage.shrink(picture(1600, 400), most: ClipImage.thumb)) == [240, 60])
        #expect(size(ClipImage.shrink(picture(1600, 400), most: 384)) == [384, 96])
        #expect(size(ClipImage.shrink(picture(500, 2000), most: 800)) == [200, 800])
    }
    @Test func wantedStaysInRange() {
        #expect(ClipImage.wanted(NSNumber(value: 384)) == 384)
        #expect(ClipImage.wanted(nil) == 800 && ClipImage.wanted("x") == 800)
        #expect(ClipImage.wanted(NSNumber(value: -5)) == 240 && ClipImage.wanted(NSNumber(value: 99_999)) == 1600)
        #expect(ClipImage.wanted(NSNumber(value: Double.nan)) >= 240 && ClipImage.wanted(NSNumber(value: Double.infinity)) <= 1600)
    }
    @Test func smallOnesKeepTheirSize() {
        #expect(size(ClipImage.shrink(picture(64, 40), most: ClipImage.thumb)) == [64, 40])
        #expect(size(ClipImage.shrink(picture(500, 300), most: 800)) == [500, 300])
    }
    @Test func alwaysPNG() {
        // 网页直接从 PNG 头里读尺寸：开头 8 字节是标记，第 16 字节起是宽和高
        let out = ClipImage.shrink(picture(1600, 400, as: .tiff), most: ClipImage.thumb)!
        #expect(Array(out.prefix(8)) == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
        #expect(Array(out[16..<24]) == [0, 0, 0, 240, 0, 0, 0, 60])
    }
    @Test func brokenDataIsRefused() {
        #expect(ClipImage.shrink(Data([1, 2, 3]), most: ClipImage.thumb) == nil)
        #expect(ClipImage.shrink(Data(), most: 800) == nil)
    }
    @Test func pictureIsPickedFromContents() {
        let text = ClipContent(type: ClipType.string, value: Data("https://example.com/a.png".utf8)), tiff = ClipContent(type: ClipType.tiff, value: Data([2]))
        #expect(ClipRules.image([text, tiff]) == Data([2]))
        #expect(ClipRules.image([text]) == nil)
    }
}
