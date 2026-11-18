// Adapted from tobias-x/screentime-archive (MIT License, Copyright (c) 2026 Tobias Franks),
// Sources/Archiver/SEGB.swift. See mac-helper/README.md for the full notice.
import Foundation
import zlib

/// Reader for Apple Biome "SEGB" segment files.
///
/// Version 2 layout (macOS 14+/iOS 17+):
///   * 32-byte header: "SEGB", UInt32 entry count, Double creation time, 16 bytes reserved.
///   * Records from offset 32, each 4-byte aligned: UInt32 CRC32 of payload, UInt32 flag, payload.
///   * An entry table growing backwards from the end of the file, 16 bytes per entry:
///     UInt32 end offset (relative to byte 32), UInt32 state, Double timestamp.
///     States: 1 = live, 3 = deleted (payload zeroed), 4 = segment closed (offset 0).
///
/// Version 1 (older systems) keeps "SEGB" at offset 52 and has a different layout; it is detected
/// and counted, not parsed.
public enum SEGB {
    public enum Format: String { case v1, v2, unknown }

    public struct Stats: Equatable {
        public var entries = 0, live = 0, deleted = 0, badCRC = 0, unreadable = 0
        public init() {}
    }

    public static func format(of data: Data) -> Format {
        let d = Data(data)
        if d.count >= 32, d.prefix(4) == Data("SEGB".utf8) { return .v2 }
        if d.count >= 56, d[52..<56] == Data("SEGB".utf8) { return .v1 }
        return .unknown
    }

    /// Payloads of live, CRC-valid records. A damaged, truncated or unsupported file yields what can
    /// be trusted (often nothing) and is counted in `stats.unreadable`; it never throws, so one bad
    /// segment can't stop a run.
    public static func records(_ input: Data, stats: inout Stats) throws -> [Data] {
        let data = Data(input) // re-base indices at 0
        guard format(of: data) == .v2 else {
            stats.unreadable += 1
            return []
        }
        func u32(_ off: Int) -> UInt32 {
            UInt32(littleEndian: data[off..<off + 4].withUnsafeBytes { $0.loadUnaligned(as: UInt32.self) })
        }
        let count = Int(u32(4))
        guard count * 16 + 32 <= data.count else {
            stats.unreadable += 1
            return []
        }

        var records: [Data] = []
        var start = 32
        for k in 0..<count {
            let entryOff = data.count - 16 * (k + 1)
            let end = Int(u32(entryOff))
            let state = u32(entryOff + 4)
            if end == 0 { continue }
            let recEnd = 32 + end
            guard recEnd <= entryOff, start + 8 <= recEnd else { break }
            stats.entries += 1
            if state == 1 {
                let crc = u32(start)
                let payload = data[(start + 8)..<recEnd]
                let actual = payload.withUnsafeBytes { buf in
                    UInt32(crc32(0, buf.bindMemory(to: Bytef.self).baseAddress, uInt(buf.count)))
                }
                if crc == actual {
                    records.append(Data(payload))
                    stats.live += 1
                } else {
                    stats.badCRC += 1
                }
            } else if state == 3 {
                stats.deleted += 1
            }
            start = (recEnd + 3) & ~3
        }
        return records
    }
}

/// Just enough protobuf decoding for Biome event payloads.
public enum Protobuf {
    public enum Value { case varint(UInt64), fixed64(Double), bytes(Data), fixed32 }

    public static func decode(_ input: Data) -> [Int: [Value]]? {
        let data = Data(input)
        var out: [Int: [Value]] = [:]
        var i = data.startIndex
        func varint() -> UInt64? {
            var result: UInt64 = 0, shift: UInt64 = 0
            while i < data.endIndex {
                let b = data[i]; i += 1
                result |= UInt64(b & 0x7f) << shift
                if b < 0x80 { return result }
                shift += 7
                if shift > 63 { return nil }
            }
            return nil
        }
        while i < data.endIndex {
            guard let key = varint() else { return nil }
            let field = Int(key >> 3)
            let value: Value
            switch key & 7 {
            case 0:
                guard let v = varint() else { return nil }
                value = .varint(v)
            case 1:
                guard i + 8 <= data.endIndex else { return nil }
                let bits = data[i..<i + 8].withUnsafeBytes { $0.loadUnaligned(as: UInt64.self) }
                value = .fixed64(Double(bitPattern: UInt64(littleEndian: bits)))
                i += 8
            case 2:
                guard let len = varint(), len <= UInt64(data.endIndex - i) else { return nil }
                value = .bytes(data[i..<i + Int(len)])
                i += Int(len)
            case 5:
                guard i + 4 <= data.endIndex else { return nil }
                value = .fixed32
                i += 4
            default:
                return nil
            }
            out[field, default: []].append(value)
        }
        return out
    }
}
