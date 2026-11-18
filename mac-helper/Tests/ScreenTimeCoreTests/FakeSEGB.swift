import Foundation
import zlib

/// Builds SEGB v2 files in the documented layout (see SEGB.swift), for tests.
enum FakeSEGB {
    static func crc(_ d: Data) -> UInt32 {
        d.withUnsafeBytes { UInt32(crc32(0, $0.bindMemory(to: Bytef.self).baseAddress, uInt($0.count))) }
    }

    static func le<T: FixedWidthInteger>(_ v: T) -> Data { withUnsafeBytes(of: v.littleEndian) { Data($0) } }
    static func le(_ v: Double) -> Data { withUnsafeBytes(of: v.bitPattern.littleEndian) { Data($0) } }

    /// `states`: 1 live, 3 deleted (payload zeroed). `badCRC` indexes get a wrong checksum.
    static func build(payloads: [Data], states: [UInt32]? = nil, badCRC: Set<Int> = []) -> Data {
        var body = Data()
        var entries: [(end: UInt32, state: UInt32)] = []
        for (i, p) in payloads.enumerated() {
            let state = states?[i] ?? 1
            let payload = state == 3 ? Data(count: p.count) : p
            let c = badCRC.contains(i) ? crc(payload) ^ 0xFFFF : crc(payload)
            body += le(c) + le(UInt32(0)) + payload
            entries.append((UInt32(body.count), state))
            while body.count % 4 != 0 { body.append(0) }
        }
        var header = Data("SEGB".utf8) + le(UInt32(entries.count)) + le(Double(700_000_000))
        header += Data(count: 16)
        var table = Data()
        for e in entries.reversed() { table += le(e.end) + le(e.state) + le(Double(700_000_000)) }
        return header + body + Data(count: 64) + table
    }

    /// Minimal protobuf encoder for the App.InFocus fields.
    static func varint(_ v: UInt64) -> Data {
        var v = v, out = Data()
        repeat {
            var b = UInt8(v & 0x7f); v >>= 7
            if v != 0 { b |= 0x80 }
            out.append(b)
        } while v != 0
        return out
    }

    static func inFocus(kind: UInt64 = 1, starting: Bool, appleTime: Double, bundle: String) -> Data {
        var d = Data()
        d += varint(2 << 3 | 0) + varint(kind)
        d += varint(3 << 3 | 0) + varint(starting ? 1 : 0)
        d += varint(4 << 3 | 1) + le(appleTime)
        let b = Data(bundle.utf8)
        d += varint(6 << 3 | 2) + varint(UInt64(b.count)) + b
        return d
    }
}
