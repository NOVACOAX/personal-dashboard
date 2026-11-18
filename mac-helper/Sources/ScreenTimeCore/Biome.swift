// Event pairing, device discovery and the App.InFocus field map are adapted from
// tobias-x/screentime-archive (MIT License, Copyright (c) 2026 Tobias Franks), Sources/Archiver/Sources.swift.
import Foundation
import SQLite3

public let appleEpochOffset: Double = 978_307_200  // 2001-01-01 minus 1970-01-01, in seconds
let maxSessionSeconds: Double = 24 * 3600

/// Where Apple keeps Screen Time data. Overridable for tests.
public struct Paths {
    public var biome: URL
    public var knowledgeDB: URL
    public init(biome: URL, knowledgeDB: URL) { self.biome = biome; self.knowledgeDB = knowledgeDB }

    public static let standard: Paths = {
        let home = FileManager.default.homeDirectoryForCurrentUser
        return Paths(biome: home.appendingPathComponent("Library/Biome"),
                     knowledgeDB: home.appendingPathComponent("Library/Application Support/Knowledge/knowledgeC.db"))
    }()
    public var appInFocusRemote: URL { biome.appendingPathComponent("streams/restricted/App.InFocus/remote") }
    public var biomeSyncDB: URL { biome.appendingPathComponent("sync/sync.db") }
}

/// One app-in-focus session, Unix seconds.
public struct Session: Hashable, Codable {
    public let bundleId: String
    public let start: Double
    public let end: Double
    public init(bundleId: String, start: Double, end: Double) { self.bundleId = bundleId; self.start = start; self.end = end }
}

public struct DeviceSessions: Codable, Equatable {
    public let id: String
    public let name: String
    public let platform: String   // "ios", "macos", "unknown"
    public let osBuild: String?
    public let source: String
    public var sessions: [Session]
}

func platformName(_ biomePlatform: Int?) -> String {
    switch biomePlatform {
    case 2: "ios"
    case 3: "macos"
    default: "unknown"
    }
}

func defaultName(_ platform: String) -> String {
    switch platform {
    case "ios": "iPhone"
    case "macos": "Mac"
    default: "Other device"
    }
}

/// Biome App.InFocus: app usage synced from other devices (the iPhone), macOS 14+.
public enum Biome {
    public struct Event {
        public let kind: UInt64, starting: Bool, timestamp: Double, bundleID: String
    }

    /// Fields: 2 = kind (1 app; 3 system overlay such as Control Center, excluded as Screen Time does),
    /// 3 = starting (1) / ending (0), 4 = Apple-epoch timestamp, 6 = bundle id.
    public static func event(from payload: Data) -> Event? {
        guard let msg = Protobuf.decode(payload),
              case .varint(let kind)? = msg[2]?.first,
              case .varint(let starting)? = msg[3]?.first,
              case .fixed64(let appleTs)? = msg[4]?.first,
              case .bytes(let bundleBytes)? = msg[6]?.first,
              let bundle = String(data: bundleBytes, encoding: .utf8), !bundle.isEmpty
        else { return nil }
        return Event(kind: kind, starting: starting == 1, timestamp: appleTs + appleEpochOffset, bundleID: bundle)
    }

    /// Pairs start/end events into sessions. A start with no end yet is left for a later run.
    public static func sessions(from events: [Event]) -> [Session] {
        var open: [String: Double] = [:]
        var out: [Session] = []
        for e in events where e.kind == 1 {
            if e.starting {
                open[e.bundleID] = e.timestamp
            } else if let s = open.removeValue(forKey: e.bundleID), e.timestamp > s, e.timestamp - s <= maxSessionSeconds {
                out.append(Session(bundleId: e.bundleID, start: s, end: e.timestamp))
            }
        }
        return out
    }

    /// Segment files are named by creation time (µs since 2001), so numeric order is chronological.
    static func segments(in dir: URL) throws -> [URL] {
        try FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)
            .filter { Int($0.lastPathComponent) != nil }
            .sorted { Int($0.lastPathComponent)! < Int($1.lastPathComponent)! }
    }

    static func peers(_ paths: Paths, tmp: URL) -> [String: (platform: Int, build: String?)] {
        var peers: [String: (platform: Int, build: String?)] = [:]
        guard FileManager.default.fileExists(atPath: paths.biomeSyncDB.path),
              let snap = try? DB.snapshot(paths.biomeSyncDB, into: tmp) else { return peers }
        defer { removeSnapshot(snap) }
        guard let db = try? DB(path: snap.path, flags: SQLITE_OPEN_READONLY) else { return peers }
        defer { db.close() }
        guard db.tableExists("DevicePeer"),
              let st = try? db.prepare("SELECT device_identifier, platform, model FROM DevicePeer WHERE me = 0")
        else { return peers }
        while (try? st.step()) == true {
            if let id = st.string(0) { peers[id] = (st.int(1), st.string(2)) }
        }
        return peers
    }

    public static func devices(paths: Paths, tmp: URL, stats: inout SEGB.Stats) throws -> [DeviceSessions] {
        let fm = FileManager.default
        let remote = paths.appInFocusRemote
        guard fm.fileExists(atPath: remote.path) else { return [] }
        guard fm.isReadableFile(atPath: remote.path) else { throw PermissionDenied(path: remote.path) }
        let dirs: [URL]
        do {
            dirs = try fm.contentsOfDirectory(at: remote, includingPropertiesForKeys: [.isDirectoryKey])
                .filter { (try? $0.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true }
        } catch {
            throw PermissionDenied(path: remote.path)
        }
        let peers = peers(paths, tmp: tmp)
        var out: [DeviceSessions] = []
        for dir in dirs.sorted(by: { $0.lastPathComponent < $1.lastPathComponent }) {
            let id = dir.lastPathComponent
            var events: [Event] = []
            for seg in try segments(in: dir) {
                // Read a private copy: Biome may be appending to the live file.
                let copy = tmp.appendingPathComponent("segb-\(id)-\(seg.lastPathComponent)")
                try? fm.removeItem(at: copy)
                let copied = (try? fm.copyItem(at: seg, to: copy)) != nil
                let data = copied ? try? Data(contentsOf: copy) : nil
                try? fm.removeItem(at: copy) // never leave protected data lying around
                guard let data else {
                    stats.unreadable += 1
                    continue
                }
                events += try SEGB.records(data, stats: &stats).compactMap(event(from:))
            }
            let platform = platformName(peers[id]?.platform)
            out.append(DeviceSessions(id: id, name: defaultName(platform), platform: platform, osBuild: peers[id]?.build,
                                      source: "biome:App.InFocus", sessions: sessions(from: events)))
        }
        return out
    }

    public static func devices(paths: Paths, tmp: URL) throws -> [DeviceSessions] {
        var stats = SEGB.Stats()
        return try devices(paths: paths, tmp: tmp, stats: &stats)
    }
}
