// Query adapted from tobias-x/screentime-archive (MIT License, Copyright (c) 2026 Tobias Franks).
import AppKit
import Foundation
import IOKit
import SQLite3

/// knowledgeC.db: this Mac's own app usage (`/app/usage` rows with no source device).
public enum Knowledge {
    public static func localSessions(path: URL, tmp: URL) throws -> [Session] {
        let snap = try DB.snapshot(path, into: tmp)
        defer { removeSnapshot(snap) }
        var out: [Session] = []
        try {
            // Read-write on our private copy, so SQLite can apply the copied -wal file.
            let db = try DB(path: snap.path)
            defer { db.close() }
            guard db.tableExists("ZOBJECT") else {
                throw HelperError("knowledgeC.db has no ZOBJECT table (unexpected schema; copy: \(DB.describe(snap)), original: \(DB.describe(path)))")
            }
            let st = try db.prepare("""
                SELECT o.ZVALUESTRING, o.ZSTARTDATE, o.ZENDDATE
                FROM ZOBJECT o LEFT JOIN ZSOURCE s ON s.Z_PK = o.ZSOURCE
                WHERE o.ZSTREAMNAME = '/app/usage' AND o.ZVALUESTRING IS NOT NULL AND o.ZVALUESTRING != ''
                  AND o.ZENDDATE > o.ZSTARTDATE AND (s.ZDEVICEID IS NULL OR s.ZDEVICEID = '')
                """)
            while try st.step() {
                guard let bundle = st.string(0), !bundle.isEmpty else { continue }
                let s = st.double(1) + appleEpochOffset, e = st.double(2) + appleEpochOffset
                if e - s <= maxSessionSeconds { out.append(Session(bundleId: bundle, start: s, end: e)) }
            }
        }()
        return out
    }

    public static func hardwareUUID() -> String? {
        let service = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("IOPlatformExpertDevice"))
        defer { IOObjectRelease(service) }
        guard service != 0,
              let cf = IORegistryEntryCreateCFProperty(service, "IOPlatformUUID" as CFString, kCFAllocatorDefault, 0)
        else { return nil }
        return cf.takeRetainedValue() as? String
    }

    public static func thisMac(sessions: [Session]) -> DeviceSessions {
        DeviceSessions(id: hardwareUUID() ?? "local-mac", name: Host.current().localizedName ?? "Mac", platform: "macos",
                       osBuild: ProcessInfo.processInfo.operatingSystemVersionString, source: "knowledgeC:/app/usage", sessions: sessions)
    }
}

/// The display name of an app installed on this Mac, e.g. "Visual Studio Code" for com.microsoft.VSCode.
public func localAppName(bundleId: String) -> String? {
    guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleId), let bundle = Bundle(url: url) else { return nil }
    return (bundle.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String)
        ?? (bundle.object(forInfoDictionaryKey: "CFBundleName") as? String)
        ?? url.deletingPathExtension().lastPathComponent
}
