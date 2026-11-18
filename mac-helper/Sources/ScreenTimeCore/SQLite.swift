import Foundation
import SQLite3

public struct HelperError: Error, CustomStringConvertible {
    public let description: String
    public init(_ d: String) { description = d }
}

private let SQLITE_TRANSIENT = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

/// A tiny SQLite wrapper: enough to read Apple's stores (always through a private copy) and build test fixtures.
public final class DB {
    private var handle: OpaquePointer?

    public init(path: String, flags: Int32 = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE) throws {
        guard sqlite3_open_v2(path, &handle, flags, nil) == SQLITE_OK else {
            let msg = handle.map { String(cString: sqlite3_errmsg($0)) } ?? "unknown"
            sqlite3_close(handle)
            throw HelperError("cannot open \(path): \(msg)")
        }
    }
    deinit { close() }

    public func close() {
        if let h = handle { sqlite3_close(h) }
        handle = nil
    }

    public func exec(_ sql: String) throws {
        guard sqlite3_exec(handle, sql, nil, nil, nil) == SQLITE_OK else { throw HelperError(String(cString: sqlite3_errmsg(handle))) }
    }

    public func tableExists(_ name: String) -> Bool {
        guard let st = try? prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", [name]) else { return false }
        return (try? st.step()) == true
    }

    public func prepare(_ sql: String, _ args: [String] = []) throws -> Statement {
        var st: OpaquePointer?
        guard sqlite3_prepare_v2(handle, sql, -1, &st, nil) == SQLITE_OK else { throw HelperError(String(cString: sqlite3_errmsg(handle))) }
        for (i, a) in args.enumerated() { sqlite3_bind_text(st, Int32(i + 1), a, -1, SQLITE_TRANSIENT) }
        return Statement(st)
    }

    public final class Statement {
        let st: OpaquePointer?
        init(_ st: OpaquePointer?) { self.st = st }
        deinit { sqlite3_finalize(st) }
        public func step() throws -> Bool {
            switch sqlite3_step(st) {
            case SQLITE_ROW: return true
            case SQLITE_DONE: return false
            default: throw HelperError("sqlite step failed")
            }
        }
        public func string(_ i: Int32) -> String? { sqlite3_column_text(st, i).map { String(cString: $0) } }
        public func double(_ i: Int32) -> Double { sqlite3_column_double(st, i) }
        public func int(_ i: Int32) -> Int { Int(sqlite3_column_int64(st, i)) }
    }

    /// Consistent copy of a live database (WAL included) via SQLite's backup API. Apple's file is
    /// opened read-only and never written. A permission error names the file, so the caller can say
    /// "Full Disk Access is missing".
    public static func snapshot(_ source: URL, into dir: URL) throws -> URL {
        guard FileManager.default.isReadableFile(atPath: source.path) else { throw PermissionDenied(path: source.path) }
        let dest = dir.appendingPathComponent("snap-\(UUID().uuidString)-\(source.lastPathComponent)")
        let src = try DB(path: source.path, flags: SQLITE_OPEN_READONLY)
        let dst = try DB(path: dest.path)
        guard let b = sqlite3_backup_init(dst.handle, "main", src.handle, "main") else { throw HelperError("backup of \(source.path) failed") }
        let rc = sqlite3_backup_step(b, -1)
        sqlite3_backup_finish(b)
        guard rc == SQLITE_DONE else { throw HelperError("backup of \(source.path) failed (\(rc))") }
        return dest
    }
}

/// Delete a snapshot made by `DB.snapshot` (and any SQLite side files). The copies hold
/// Full-Disk-Access-protected data, so they never outlive the read.
public func removeSnapshot(_ url: URL) {
    for suffix in ["", "-wal", "-shm", "-journal"] {
        try? FileManager.default.removeItem(atPath: url.path + suffix)
    }
}

/// macOS refused to let us read one of Apple's stores: Full Disk Access is missing (or was lost on rebuild).
public struct PermissionDenied: Error, CustomStringConvertible {
    public let path: String
    public var description: String { "Full Disk Access is missing for \(path)" }
}
