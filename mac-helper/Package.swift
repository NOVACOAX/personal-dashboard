// swift-tools-version:5.10
import PackageDescription

let package = Package(
    name: "ScreenTimeHelper",
    platforms: [.macOS(.v14)],
    products: [
        .executable(name: "screentime-helper", targets: ["screentime-helper"]),
    ],
    targets: [
        .target(
            name: "ScreenTimeCore",
            linkerSettings: [.linkedLibrary("sqlite3"), .linkedLibrary("z")]
        ),
        .executableTarget(name: "screentime-helper", dependencies: ["ScreenTimeCore"]),
        .testTarget(name: "ScreenTimeCoreTests", dependencies: ["ScreenTimeCore"]),
    ]
)
