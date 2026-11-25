import XCTest
@testable import ScreenTimeCore

/// Answers requests for hosts in `responses`; anything else fails like an unreachable server.
final class StubProtocol: URLProtocol {
    nonisolated(unsafe) static var responses: [String: (Int, Data)] = [:]
    nonisolated(unsafe) static var seen: [URLRequest] = []
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        StubProtocol.seen.append(request)
        guard let host = request.url?.host, let (code, body) = StubProtocol.responses[host] else {
            client?.urlProtocol(self, didFailWithError: URLError(.cannotConnectToHost))
            return
        }
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: code, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: body)
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

final class RunTests: XCTestCase {
    let mac = DeviceSessions(id: "M", name: "Mac", platform: "macos", osBuild: nil, source: "k", sessions: [
        Session(bundleId: "old", start: 1_000, end: 2_000),
        Session(bundleId: "new", start: 500_000, end: 500_600),
    ])

    func stubSession() -> URLSession {
        let c = URLSessionConfiguration.ephemeral
        c.protocolClasses = [StubProtocol.self]
        return URLSession(configuration: c)
    }

    override func setUp() { StubProtocol.responses = [:]; StubProtocol.seen = [] }

    func testWindowKeepsLastThreeDays() {
        let p = Report.build(devices: [mac], since: 400_000, names: [:], now: 600_000)
        XCTAssertEqual(p.devices[0].sessions.map(\.bundleId), ["new"])
    }

    func testSyncedDevicesGetAFourteenDayWindow() {
        // iPhone data can reach the Mac days late; re-sending is free, so its window is wider.
        let day = 86_400.0
        let phone = DeviceSessions(id: "P", name: "iPhone", platform: "ios", osBuild: nil, source: "biome:App.InFocus", sessions: [
            Session(bundleId: "late", start: 30 * day - 10 * day, end: 30 * day - 10 * day + 60),
            Session(bundleId: "tooOld", start: 30 * day - 20 * day, end: 30 * day - 20 * day + 60),
        ])
        let macOld = DeviceSessions(id: "M", name: "Mac", platform: "macos", osBuild: nil, source: "knowledgeC:/app/usage", sessions: [
            Session(bundleId: "macOld", start: 30 * day - 10 * day, end: 30 * day - 10 * day + 60),
        ])
        let p = Report.build(devices: [macOld, phone], since: 30 * day - 3 * day, names: [:], now: 30 * day)
        XCTAssertEqual(p.devices[0].sessions.map(\.bundleId), [])
        XCTAssertEqual(p.devices[1].sessions.map(\.bundleId), ["late"])
    }

    func testFirstRunSendsEverything() {
        let p = Report.build(devices: [mac], since: nil, names: ["new": "New App"], now: 600_000)
        XCTAssertEqual(p.devices[0].sessions.count, 2)
        XCTAssertEqual(p.names, ["new": "New App"])
    }

    func testPermissionDeniedMessage() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("st-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let db = dir.appendingPathComponent("knowledgeC.db")
        try Data("x".utf8).write(to: db)
        try FileManager.default.setAttributes([.posixPermissions: 0o000], ofItemAtPath: db.path)
        XCTAssertThrowsError(try Knowledge.localSessions(path: db, tmp: dir)) { err in
            XCTAssertEqual("\(err)", "Full Disk Access is missing for \(db.path)")
        }
    }

    func testUploadSendsBearerTokenAndFallsBackToSecondURL() async throws {
        StubProtocol.responses["fallback.test"] = (200, Data(#"{"ok":true,"stored":2}"#.utf8))
        let cfg = Config(url: URL(string: "http://lan.test:8790")!, fallback: URL(string: "https://fallback.test:10000")!, token: "pd_x")
        let result = try await Upload.send(Report.build(devices: [mac], since: nil, names: [:], now: 600_000), config: cfg, session: stubSession())
        XCTAssertEqual(result.stored, 2)
        XCTAssertEqual(StubProtocol.seen.map { $0.url!.host! }, ["lan.test", "fallback.test"])
        XCTAssertEqual(StubProtocol.seen.last?.value(forHTTPHeaderField: "Authorization"), "Bearer pd_x")
        XCTAssertEqual(StubProtocol.seen.last?.url?.path, "/api/ingest/screentime")
    }

    func testRejectedUploadIsAnErrorNotAFallback() async {
        StubProtocol.responses["lan.test"] = (401, Data(#"{"statusMessage":"Invalid token"}"#.utf8))
        let cfg = Config(url: URL(string: "http://lan.test:8790")!, fallback: URL(string: "https://fallback.test:10000")!, token: "pd_bad")
        do {
            _ = try await Upload.send(Report.build(devices: [], since: nil, names: [:], now: 0), config: cfg, session: stubSession())
            XCTFail("expected an error")
        } catch {
            XCTAssertTrue("\(error)".contains("401"))
            XCTAssertEqual(StubProtocol.seen.count, 1)
        }
    }

    func testUploadFailureLeavesStateUntouched() async throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("st-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let state = dir.appendingPathComponent("state.json")
        let runner = Runner(collect: { [self] in [mac] }, statePath: state, now: { 600_000 })
        do {
            _ = try await runner.run { _ in throw URLError(.cannotConnectToHost) }
            XCTFail("expected an error")
        } catch {}
        XCTAssertFalse(FileManager.default.fileExists(atPath: state.path))

        let ok = try await runner.run { _ in IngestResult(ok: true, stored: 2) }
        XCTAssertEqual(ok.sent, 2)
        let saved = try JSONDecoder().decode(RunState.self, from: Data(contentsOf: state))
        XCTAssertEqual(saved.lastSuccess, 600_000)
        // The next run sends only the last 3 days.
        let next = try await runner.run { p in IngestResult(ok: true, stored: p.devices.flatMap(\.sessions).count) }
        XCTAssertEqual(next.sent, 1)
    }

    func testSuccessRecordsTheAgentLabelAndAFailureChangesNothing() async throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("st-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let state = dir.appendingPathComponent("state.json")
        let old = Runner(collect: { [self] in [mac] }, statePath: state, now: { 600_000 }, label: "com.personal-dashboard.screentime")
        _ = try await old.run { _ in IngestResult(ok: true, stored: 2) }
        var saved = try JSONDecoder().decode(RunState.self, from: Data(contentsOf: state))
        XCTAssertEqual(saved.lastSuccessLabel, "com.personal-dashboard.screentime")

        let new = Runner(collect: { [self] in [mac] }, statePath: state, now: { 700_000 }, label: "app.hearth.dashboard.screentime")
        do {
            _ = try await new.run { _ in throw URLError(.cannotConnectToHost) }
            XCTFail("expected an error")
        } catch {}
        saved = try JSONDecoder().decode(RunState.self, from: Data(contentsOf: state))
        XCTAssertEqual(saved.lastSuccess, 600_000)
        XCTAssertEqual(saved.lastSuccessLabel, "com.personal-dashboard.screentime")

        _ = try await new.run { _ in IngestResult(ok: true, stored: 2) }
        saved = try JSONDecoder().decode(RunState.self, from: Data(contentsOf: state))
        XCTAssertEqual(saved.lastSuccess, 700_000)
        XCTAssertEqual(saved.lastSuccessLabel, "app.hearth.dashboard.screentime")
    }

    func testConfigFileParsing() throws {
        let f = FileManager.default.temporaryDirectory.appendingPathComponent("helper-\(UUID().uuidString).env")
        try "# comment\nDASHBOARD_URL=http://192.168.1.10:8790\nDASHBOARD_FALLBACK_URL=https://h.ts.net:10000\nDASHBOARD_TOKEN=pd_abc\n".write(to: f, atomically: true, encoding: .utf8)
        let c = try Config.load(f)
        XCTAssertEqual(c.url.absoluteString, "http://192.168.1.10:8790")
        XCTAssertEqual(c.fallback?.absoluteString, "https://h.ts.net:10000")
        XCTAssertEqual(c.token, "pd_abc")
    }
}

final class DeviceNamingTests: XCTestCase {
    func testStaleDevicesAreLeftOutAndSameNamesGetAShortId() {
        let day = 86_400.0
        let now = 100 * day
        let live = DeviceSessions(id: "10CEE6DB-E903", name: "iPhone", platform: "ios", osBuild: nil, source: "biome:App.InFocus",
                                  sessions: [Session(bundleId: "a", start: now - day, end: now - day + 60)])
        let stale = DeviceSessions(id: "C4682DD7-0000", name: "iPhone", platform: "ios", osBuild: nil, source: "biome:App.InFocus",
                                   sessions: [Session(bundleId: "a", start: now - 40 * day, end: now - 40 * day + 60)])
        let twin = DeviceSessions(id: "AB12CD34-0000", name: "iPhone", platform: "ios", osBuild: nil, source: "biome:App.InFocus",
                                  sessions: [Session(bundleId: "b", start: now - 2 * day, end: now - 2 * day + 60)])
        let mac = DeviceSessions(id: "M", name: "Mac", platform: "macos", osBuild: nil, source: "knowledgeC:/app/usage", sessions: [])
        XCTAssertEqual(Report.tidyDevices([mac, live, stale], now: now).map(\.name), ["Mac", "iPhone"])
        XCTAssertEqual(Report.tidyDevices([mac, live, stale, twin], now: now).map(\.name), ["Mac", "iPhone (10CE)", "iPhone (AB12)"])
    }
}
