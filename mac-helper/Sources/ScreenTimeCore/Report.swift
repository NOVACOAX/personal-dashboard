import Foundation

public let helperVersion = "1.0.0"
let threeDays: Double = 3 * 86_400

/// What is sent to the dashboard: sessions per device, plus names of this Mac's apps.
public struct Payload: Codable {
    public let helperVersion: String
    public let sentAt: Double
    public let devices: [DeviceSessions]
    public let names: [String: String]
}

/// Synced devices (the iPhone via Biome) can reach the Mac days late, so they always re-send this much.
let syncedWindow: Double = 14 * 86_400

public enum Report {
    /// Sessions that ended at or after `since` (nil = everything the stores still hold).
    /// Synced devices get at least a 14-day window, so a stalled iPhone sync isn't lost.
    public static func build(devices: [DeviceSessions], since: Double?, names: [String: String], now: Double) -> Payload {
        let kept = devices.map { d -> DeviceSessions in
            var d = d
            if let since {
                let cutoff = d.source.hasPrefix("biome:") ? min(since, now - syncedWindow) : since
                d.sessions = d.sessions.filter { $0.end >= cutoff }
            }
            return d
        }
        return Payload(helperVersion: helperVersion, sentAt: now, devices: kept, names: names)
    }
}

public struct RunState: Codable {
    public let lastSuccess: Double
}

public struct RunSummary {
    public let sent: Int
    public let devices: [String]
}

/// One run: collect, choose the window, send, and remember success. State is only written after
/// the dashboard accepted the upload, so a failed run is simply repeated next time.
public struct Runner {
    let collect: () throws -> [DeviceSessions]
    let statePath: URL
    let now: () -> Double
    let names: ([DeviceSessions]) -> [String: String]

    public init(collect: @escaping () throws -> [DeviceSessions], statePath: URL, now: @escaping () -> Double = { Date().timeIntervalSince1970 },
                names: @escaping ([DeviceSessions]) -> [String: String] = { _ in [:] }) {
        self.collect = collect
        self.statePath = statePath
        self.now = now
        self.names = names
    }

    func lastSuccess() -> Double? {
        guard let data = try? Data(contentsOf: statePath) else { return nil }
        return (try? JSONDecoder().decode(RunState.self, from: data))?.lastSuccess
    }

    public func payload() throws -> Payload {
        let t = now()
        // The last 3 days, or everything since the last success if that's longer ago (Mac was off).
        let since = lastSuccess().map { min($0, t) - threeDays }
        let devices = try collect()
        return Report.build(devices: devices, since: since, names: names(devices), now: t)
    }

    @discardableResult
    public func run(send: (Payload) async throws -> IngestResult) async throws -> RunSummary {
        let p = try payload()
        _ = try await send(p)
        try FileManager.default.createDirectory(at: statePath.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(RunState(lastSuccess: p.sentAt)).write(to: statePath, options: .atomic)
        return RunSummary(sent: p.devices.reduce(0) { $0 + $1.sessions.count }, devices: p.devices.map(\.name))
    }
}
