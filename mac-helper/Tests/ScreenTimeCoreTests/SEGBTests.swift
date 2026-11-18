import XCTest
@testable import ScreenTimeCore

final class SEGBTests: XCTestCase {
    func testReadsLiveRecordsInOrder() throws {
        let file = FakeSEGB.build(payloads: [Data("one".utf8), Data("second!".utf8), Data("3".utf8)])
        var stats = SEGB.Stats()
        let records = try SEGB.records(file, stats: &stats)
        XCTAssertEqual(records.map { String(decoding: $0, as: UTF8.self) }, ["one", "second!", "3"])
        XCTAssertEqual(stats.live, 3)
    }

    func testSkipsDeletedAndBadCRCRecords() throws {
        let file = FakeSEGB.build(payloads: [Data("a".utf8), Data("b".utf8), Data("c".utf8)], states: [1, 3, 1], badCRC: [2])
        var stats = SEGB.Stats()
        let records = try SEGB.records(file, stats: &stats)
        XCTAssertEqual(records.map { String(decoding: $0, as: UTF8.self) }, ["a"])
        XCTAssertEqual(stats.deleted, 1)
        XCTAssertEqual(stats.badCRC, 1)
    }

    func testTruncatedFileStopsWithoutThrowing() throws {
        let file = FakeSEGB.build(payloads: [Data("a".utf8), Data("b".utf8)])
        var stats = SEGB.Stats()
        // Cut the file mid-way: the entry table is gone, so nothing trustworthy remains.
        XCTAssertNoThrow(try SEGB.records(file.prefix(36), stats: &stats))
        XCTAssertNoThrow(try SEGB.records(Data(), stats: &stats))
    }

    func testDetectsV1AndUnknown() {
        XCTAssertEqual(SEGB.format(of: FakeSEGB.build(payloads: [])), .v2)
        XCTAssertEqual(SEGB.format(of: Data(count: 52) + Data("SEGB".utf8)), .v1)
        XCTAssertEqual(SEGB.format(of: Data("nope".utf8)), .unknown)
    }

    func testProtobufDecodesFieldsTwoThreeFourSix() throws {
        let msg = try XCTUnwrap(Protobuf.decode(FakeSEGB.inFocus(kind: 1, starting: true, appleTime: 785_000_000.5, bundle: "com.burbn.instagram")))
        guard case .varint(1)? = msg[2]?.first, case .varint(1)? = msg[3]?.first,
              case .fixed64(let t)? = msg[4]?.first, case .bytes(let b)? = msg[6]?.first else { return XCTFail("fields missing") }
        XCTAssertEqual(t, 785_000_000.5)
        XCTAssertEqual(String(decoding: b, as: UTF8.self), "com.burbn.instagram")
        XCTAssertNil(Protobuf.decode(Data([0x08])), "truncated varint is rejected")
    }
}
