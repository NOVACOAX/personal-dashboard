import AppKit
import XCTest
@testable import ScreenTimeCore

final class IconsTests: XCTestCase {
    func testAppIconPNGIs128PixelPNGForFinderAndNilForUnknown() throws {
        let data = try XCTUnwrap(appIconPNG(bundleId: "com.apple.finder"))
        XCTAssertEqual(Array(data.prefix(8)), [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
        let rep = try XCTUnwrap(NSBitmapImageRep(data: data))
        XCTAssertEqual(rep.pixelsWide, 128)
        XCTAssertEqual(rep.pixelsHigh, 128)
        XCTAssertNil(appIconPNG(bundleId: "com.example.not-installed-\(UUID().uuidString)"))
    }

    func testIconsAreSentOncePerAppAtMostTwentyPerUpload() async throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("st-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let ids = (1...25).map { String(format: "app.%02d", $0) }
        let mac = DeviceSessions(id: "M", name: "Mac", platform: "macos", osBuild: nil, source: "knowledgeC:/app/usage",
                                 sessions: ids.map { Session(bundleId: $0, start: 500_000, end: 500_060) })
        let phone = DeviceSessions(id: "P", name: "iPhone", platform: "ios", osBuild: nil, source: "biome:App.InFocus",
                                   sessions: [Session(bundleId: "com.burbn.instagram", start: 500_000, end: 500_060)])
        let runner = Runner(collect: { [mac, phone] }, statePath: dir.appendingPathComponent("state.json"), now: { 600_000 },
                            icon: { id in id == "app.03" ? nil : Data(id.utf8) })

        var first: Payload?
        _ = try await runner.run { p in first = p; return IngestResult(ok: true, stored: 0) }
        XCTAssertEqual(first?.icons.count, 19) // 20 asked for, app.03 isn't installed
        XCTAssertEqual(first?.icons["app.01"], Data("app.01".utf8).base64EncodedString())
        XCTAssertNil(first?.icons["com.burbn.instagram"]) // iPhone apps get their icon from the App Store instead

        var second: Payload?
        _ = try await runner.run { p in second = p; return IngestResult(ok: true, stored: 0) }
        XCTAssertEqual(Set(second?.icons.keys ?? [:].keys), Set(["app.21", "app.22", "app.23", "app.24", "app.25"]))

        // A failed upload doesn't mark its icons as sent.
        let failing = Runner(collect: { [mac] }, statePath: dir.appendingPathComponent("other.json"), now: { 600_000 }, icon: { Data($0.utf8) })
        _ = try? await failing.run { _ in throw URLError(.cannotConnectToHost) }
        var retry: Payload?
        _ = try await failing.run { p in retry = p; return IngestResult(ok: true, stored: 0) }
        XCTAssertEqual(retry?.icons.count, 20)
    }
}
