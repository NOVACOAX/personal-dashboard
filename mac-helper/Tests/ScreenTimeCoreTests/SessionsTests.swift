import XCTest
@testable import ScreenTimeCore

final class SessionsTests: XCTestCase {
    let apple = appleEpochOffset
    func ev(_ starting: Bool, _ t: Double, _ bundle: String, kind: UInt64 = 1) -> Biome.Event {
        Biome.Event(kind: kind, starting: starting, timestamp: t, bundleID: bundle)
    }

    func testPairsStartAndEnd() {
        let s = Biome.sessions(from: [ev(true, 1000, "a"), ev(true, 1010, "b"), ev(false, 1060, "a"), ev(false, 1100, "b")])
        XCTAssertEqual(Set(s), [Session(bundleId: "a", start: 1000, end: 1060), Session(bundleId: "b", start: 1010, end: 1100)])
    }

    func testUnmatchedStartIsLeftForLaterRun() {
        XCTAssertEqual(Biome.sessions(from: [ev(true, 1000, "a")]), [])
    }

    func testSystemOverlayKind3Excluded() {
        XCTAssertEqual(Biome.sessions(from: [ev(true, 1000, "cc", kind: 3), ev(false, 1060, "cc", kind: 3)]), [])
    }

    func testOver24hDropped() {
        XCTAssertEqual(Biome.sessions(from: [ev(true, 0, "a"), ev(false, 90_000, "a")]), [])
    }

    func testEventFromRecord() throws {
        let e = try XCTUnwrap(Biome.event(from: FakeSEGB.inFocus(starting: false, appleTime: 785_000_000, bundle: "net.whatsapp.WhatsApp")))
        XCTAssertEqual(e.timestamp, 785_000_000 + apple)
        XCTAssertFalse(e.starting)
        XCTAssertEqual(e.bundleID, "net.whatsapp.WhatsApp")
    }

    func testReadsRemoteDeviceDirsWithPeerPlatform() throws {
        let root = try tempDir()
        let paths = Paths(biome: root.appendingPathComponent("Biome"), knowledgeDB: root.appendingPathComponent("k.db"))
        let dev = paths.appInFocusRemote.appendingPathComponent("10CEE6DB-E903-47E4-BF71-7C93D7EE85FA")
        try FileManager.default.createDirectory(at: dev.appendingPathComponent("tombstone"), withIntermediateDirectories: true)
        try FakeSEGB.build(payloads: [
            FakeSEGB.inFocus(starting: true, appleTime: 785_000_000, bundle: "com.burbn.instagram"),
            FakeSEGB.inFocus(starting: false, appleTime: 785_000_120, bundle: "com.burbn.instagram"),
        ]).write(to: dev.appendingPathComponent("815039580468386"))
        try Data("junk".utf8).write(to: dev.appendingPathComponent("tombstone/1"))

        try FileManager.default.createDirectory(at: paths.biomeSyncDB.deletingLastPathComponent(), withIntermediateDirectories: true)
        let db = try DB(path: paths.biomeSyncDB.path)
        try db.exec("CREATE TABLE DevicePeer (device_identifier TEXT, me INTEGER, name TEXT, model TEXT, platform INTEGER)")
        try db.exec("INSERT INTO DevicePeer VALUES ('10CEE6DB-E903-47E4-BF71-7C93D7EE85FA', 0, NULL, '24A446', 2)")
        db.close()

        let devices = try Biome.devices(paths: paths, tmp: try tempDir())
        XCTAssertEqual(devices.count, 1)
        XCTAssertEqual(devices[0].id, "10CEE6DB-E903-47E4-BF71-7C93D7EE85FA")
        XCTAssertEqual(devices[0].platform, "ios")
        XCTAssertEqual(devices[0].name, "iPhone")
        XCTAssertEqual(devices[0].osBuild, "24A446")
        XCTAssertEqual(devices[0].sessions, [Session(bundleId: "com.burbn.instagram", start: 785_000_000 + apple, end: 785_000_120 + apple)])
    }

    func testNoBiomeRemoteDirIsNoDevices() throws {
        let root = try tempDir()
        XCTAssertEqual(try Biome.devices(paths: Paths(biome: root, knowledgeDB: root.appendingPathComponent("k.db")), tmp: try tempDir()).count, 0)
    }

    func testKnowledgeLocalRowsOnly() throws {
        let path = try tempDir().appendingPathComponent("knowledgeC.db")
        let db = try DB(path: path.path)
        try db.exec("CREATE TABLE ZSOURCE (Z_PK INTEGER PRIMARY KEY, ZDEVICEID TEXT)")
        try db.exec("CREATE TABLE ZOBJECT (Z_PK INTEGER PRIMARY KEY, ZSTREAMNAME TEXT, ZVALUESTRING TEXT, ZSTARTDATE REAL, ZENDDATE REAL, ZSOURCE INTEGER)")
        try db.exec("INSERT INTO ZSOURCE VALUES (1, NULL), (2, 'REMOTE-1')")
        try db.exec("""
            INSERT INTO ZOBJECT VALUES
              (1, '/app/usage', 'com.microsoft.VSCode', 785000000, 785000600, 1),
              (2, '/app/usage', 'com.apple.Safari', 785000700, 785000800, NULL),
              (3, '/app/usage', 'com.burbn.instagram', 785000000, 785000100, 2),
              (4, '/app/webUsage', 'https://example.com', 785000000, 785000100, 1),
              (5, '/app/usage', 'com.broken', 785000900, 785000900, 1)
            """)
        db.close()
        let sessions = try Knowledge.localSessions(path: path, tmp: try tempDir())
        XCTAssertEqual(sessions.map(\.bundleId).sorted(), ["com.apple.Safari", "com.microsoft.VSCode"])
    }

    func testReadingLeavesNoCopiesBehind() throws {
        // knowledgeC + sync.db snapshots and Biome segment copies must be deleted after reading:
        // they hold Full-Disk-Access-protected data.
        let root = try tempDir()
        let paths = Paths(biome: root.appendingPathComponent("Biome"), knowledgeDB: root.appendingPathComponent("knowledgeC.db"))
        let k = try DB(path: paths.knowledgeDB.path)
        try k.exec("CREATE TABLE ZSOURCE (Z_PK INTEGER PRIMARY KEY, ZDEVICEID TEXT)")
        try k.exec("CREATE TABLE ZOBJECT (Z_PK INTEGER PRIMARY KEY, ZSTREAMNAME TEXT, ZVALUESTRING TEXT, ZSTARTDATE REAL, ZENDDATE REAL, ZSOURCE INTEGER)")
        k.close()
        let dev = paths.appInFocusRemote.appendingPathComponent("DEV")
        try FileManager.default.createDirectory(at: dev, withIntermediateDirectories: true)
        try FakeSEGB.build(payloads: [FakeSEGB.inFocus(starting: true, appleTime: 1, bundle: "a")]).write(to: dev.appendingPathComponent("1"))
        try FileManager.default.createDirectory(at: paths.biomeSyncDB.deletingLastPathComponent(), withIntermediateDirectories: true)
        let s = try DB(path: paths.biomeSyncDB.path)
        try s.exec("CREATE TABLE DevicePeer (device_identifier TEXT, me INTEGER, model TEXT, platform INTEGER)")
        s.close()

        let tmp = try tempDir()
        _ = try Knowledge.localSessions(path: paths.knowledgeDB, tmp: tmp)
        _ = try Biome.devices(paths: paths, tmp: tmp)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: tmp.path), [])
    }

    func testSessionSpanningTwoSegmentsIsPaired() throws {
        let root = try tempDir()
        let paths = Paths(biome: root, knowledgeDB: root.appendingPathComponent("k.db"))
        let dev = paths.appInFocusRemote.appendingPathComponent("DEV")
        try FileManager.default.createDirectory(at: dev, withIntermediateDirectories: true)
        try FakeSEGB.build(payloads: [FakeSEGB.inFocus(starting: true, appleTime: 1000, bundle: "a")]).write(to: dev.appendingPathComponent("100"))
        try FakeSEGB.build(payloads: [FakeSEGB.inFocus(starting: false, appleTime: 1300, bundle: "a")]).write(to: dev.appendingPathComponent("200"))
        let devices = try Biome.devices(paths: paths, tmp: try tempDir())
        XCTAssertEqual(devices.first?.sessions, [Session(bundleId: "a", start: 1000 + apple, end: 1300 + apple)])
    }

    func testEmptyBundleIdsAreSkipped() throws {
        let path = try tempDir().appendingPathComponent("knowledgeC.db")
        let db = try DB(path: path.path)
        try db.exec("CREATE TABLE ZSOURCE (Z_PK INTEGER PRIMARY KEY, ZDEVICEID TEXT)")
        try db.exec("CREATE TABLE ZOBJECT (Z_PK INTEGER PRIMARY KEY, ZSTREAMNAME TEXT, ZVALUESTRING TEXT, ZSTARTDATE REAL, ZENDDATE REAL, ZSOURCE INTEGER)")
        try db.exec("INSERT INTO ZOBJECT VALUES (1, '/app/usage', '', 785000000, 785000600, NULL), (2, '/app/usage', 'ok.app', 785000000, 785000600, NULL)")
        db.close()
        XCTAssertEqual(try Knowledge.localSessions(path: path, tmp: try tempDir()).map(\.bundleId), ["ok.app"])
    }

    func testSnapshotOfLiveWALDatabaseSeesUncheckpointedRows() throws {
        // knowledgeC.db is in WAL mode and in use; recent rows live only in the -wal file.
        let dir = try tempDir()
        let path = dir.appendingPathComponent("live.db")
        let writer = try DB(path: path.path)
        try writer.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;")
        try writer.exec("CREATE TABLE ZOBJECT (x TEXT)")
        try writer.exec("INSERT INTO ZOBJECT VALUES ('recent')")
        // keep `writer` open, like the system process that owns the database; and like
        // ~/Library/Application Support/Knowledge, we can't write next to it.
        let fm = FileManager.default
        for f in ["live.db", "live.db-wal", "live.db-shm"] { try? fm.setAttributes([.posixPermissions: 0o444], ofItemAtPath: dir.appendingPathComponent(f).path) }
        try fm.setAttributes([.posixPermissions: 0o555], ofItemAtPath: dir.path)
        defer { try? fm.setAttributes([.posixPermissions: 0o755], ofItemAtPath: dir.path) }
        let snap = try DB.snapshot(path, into: try tempDir())
        defer { removeSnapshot(snap) }
        let reader = try DB(path: snap.path)
        let st = try reader.prepare("SELECT x FROM ZOBJECT")
        XCTAssertTrue(try st.step())
        XCTAssertEqual(st.string(0), "recent")
        writer.close()
    }

    func tempDir() throws -> URL {
        let u = FileManager.default.temporaryDirectory.appendingPathComponent("st-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: u, withIntermediateDirectories: true)
        return u
    }
}
