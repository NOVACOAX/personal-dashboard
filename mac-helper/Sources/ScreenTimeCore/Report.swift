import Foundation

public let helperVersion = "1.0.0"
let threeDays: Double = 3 * 86_400

/// What is sent to the dashboard: sessions per device, plus names of this Mac's apps.
public struct Payload: Codable {
    public let helperVersion: String
    public let sentAt: Double
    public let devices: [DeviceSessions]
    public let names: [String: String]
    /// This Mac's app icons not sent before: bundle id → base64 128 px PNG.
    public var icons: [String: String] = [:]
}

/// Synced devices (the iPhone via Biome) can reach the Mac days late, so they always re-send this much.
let syncedWindow: Double = 14 * 86_400

public enum Report {
    static let staleAfter: Double = 30 * 86_400

    /// Devices worth sending: a synced device (not this Mac) with no session in 30 days is an old phone
    /// that still lingers in Biome, so it's left out; devices that would share a name get a short id.
    public static func tidyDevices(_ devices: [DeviceSessions], now: Double) -> [DeviceSessions] {
        let kept = devices.filter { d in
            !d.source.hasPrefix("biome:") || (d.sessions.map(\.end).max() ?? 0) >= now - staleAfter
        }
        let counts = Dictionary(kept.map { ($0.name, 1) }, uniquingKeysWith: +)
        return kept.map { d in
            guard counts[d.name, default: 0] > 1 else { return d }
            var named = DeviceSessions(id: d.id, name: "\(d.name) (\(d.id.prefix(4)))", platform: d.platform, osBuild: d.osBuild, source: d.source, sessions: [])
            named.sessions = d.sessions
            return named
        }
    }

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
    /// Bundle ids whose icon the dashboard already has (older state files have none).
    public var sentIcons: [String]?
    /// The launchd label of the agent that made the last successful upload (`XPC_SERVICE_NAME`): Hearth removes the
    /// old agent only once its own has succeeded.
    public var lastSuccessLabel: String?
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
    let icon: (String) -> Data?
    let label: String?

    public init(collect: @escaping () throws -> [DeviceSessions], statePath: URL, now: @escaping () -> Double = { Date().timeIntervalSince1970 },
                names: @escaping ([DeviceSessions]) -> [String: String] = { _ in [:] },
                icon: @escaping (String) -> Data? = { _ in nil }, label: String? = nil) {
        self.label = label
        self.collect = collect
        self.statePath = statePath
        self.now = now
        self.names = names
        self.icon = icon
    }

    func state() -> RunState? {
        guard let data = try? Data(contentsOf: statePath) else { return nil }
        return try? JSONDecoder().decode(RunState.self, from: data)
    }

    func lastSuccess() -> Double? { state()?.lastSuccess }

    /// Up to 20 Mac apps seen in the sessions whose icon hasn't been sent, in a stable order.
    func newIcons(_ devices: [DeviceSessions]) -> [String: String] {
        let sent = Set(state()?.sentIcons ?? [])
        let ids = Set(devices.filter { $0.platform == "macos" }.flatMap { $0.sessions.map(\.bundleId) }).subtracting(sent).sorted()
        var out: [String: String] = [:]
        for id in ids.prefix(maxIconsPerUpload) {
            if let png = icon(id) { out[id] = png.base64EncodedString() }
        }
        return out
    }

    public func payload() throws -> Payload {
        let t = now()
        // The last 3 days, or everything since the last success if that's longer ago (Mac was off).
        let since = lastSuccess().map { min($0, t) - threeDays }
        let devices = try collect()
        var p = Report.build(devices: devices, since: since, names: names(devices), now: t)
        p.icons = newIcons(p.devices)
        return p
    }

    @discardableResult
    public func run(send: (Payload) async throws -> IngestResult) async throws -> RunSummary {
        let p = try payload()
        _ = try await send(p)
        try FileManager.default.createDirectory(at: statePath.deletingLastPathComponent(), withIntermediateDirectories: true)
        // Ids asked about but not installed count as sent too, so they aren't asked about every hour.
        let asked = Set(p.devices.filter { $0.platform == "macos" }.flatMap { $0.sessions.map(\.bundleId) })
        let before = Set(state()?.sentIcons ?? [])
        let tried = asked.subtracting(before).sorted().prefix(maxIconsPerUpload)
        let sent = before.union(tried).sorted()
        try JSONEncoder().encode(RunState(lastSuccess: p.sentAt, sentIcons: sent, lastSuccessLabel: label)).write(to: statePath, options: .atomic)
        return RunSummary(sent: p.devices.reduce(0) { $0 + $1.sessions.count }, devices: p.devices.map(\.name))
    }
}
