// swift-tools-version:5.9
// 数码世界桌面外壳。划词取字与译文替换直接用系统辅助功能（AX）读写，不经剪贴板取字；
// 判定逻辑放在 DigitalWorldCore（不碰 AppKit），由 Tests/DigitalWorldCoreTests 覆盖。见 docs/product/2026-12-18-AI划词助手-PRD-v2.md。
import PackageDescription

let package = Package(
    name: "DigitalWorld",
    platforms: [.macOS(.v14)],
    targets: [
        .target(name: "DigitalWorldCore", path: "Sources/DigitalWorldCore"),
        .executableTarget(name: "DigitalWorld", dependencies: ["DigitalWorldCore"], path: "Sources/DigitalWorld"),
        .testTarget(name: "DigitalWorldCoreTests", dependencies: ["DigitalWorldCore"], path: "Tests/DigitalWorldCoreTests"),
    ],
    swiftLanguageVersions: [.v5]
)
