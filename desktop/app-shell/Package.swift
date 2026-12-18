// swift-tools-version:5.9
// 数码世界桌面外壳。划词取字与译文替换用 SelectedTextKit（MIT，Easydict 作者拆出的取词库），见 docs/product/2026-12-18-AI划词助手-PRD-v2.md。
import PackageDescription

let package = Package(
    name: "DigitalWorld",
    platforms: [.macOS(.v14)],
    dependencies: [
        .package(url: "https://github.com/tisfeng/SelectedTextKit.git", exact: "2.6.7"),
    ],
    targets: [
        .executableTarget(
            name: "DigitalWorld",
            dependencies: ["SelectedTextKit"],
            path: "Sources/DigitalWorld"
        ),
    ],
    swiftLanguageVersions: [.v5]
)
