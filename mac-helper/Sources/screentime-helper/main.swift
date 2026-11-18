// screentime-helper: sends this Mac's and the iPhone's Screen Time app usage to the Personal Dashboard.
// Run hourly by launchd (see install.sh). Needs Full Disk Access.
//
//   screentime-helper            collect and upload
//   screentime-helper --dry-run  collect and print counts per device, upload nothing
//   screentime-helper --diagnose show which stores are readable and their formats (no app names or times)
//
// Exit codes: 0 ok, 1 other error, 2 Full Disk Access missing, 3 upload failed.
import Foundation
import ScreenTimeCore

func log(_ s: String) {
    let ts = ISO8601DateFormatter().string(from: Date())
    FileHandle.standardError.write(Data("\(ts) \(s)\n".utf8))
}

let support = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/PersonalDashboard")
let statePath = support.appendingPathComponent("screentime-state.json")
let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("screentime-helper-\(UUID().uuidString)")
try? FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true)
defer { try? FileManager.default.removeItem(at: tmp) }

let paths = Paths.standard
var segbStats = SEGB.Stats()

func collect() throws -> [DeviceSessions] {
    let mac = Knowledge.thisMac(sessions: try Knowledge.localSessions(path: paths.knowledgeDB, tmp: tmp))
    let remote = try Biome.devices(paths: paths, tmp: tmp, stats: &segbStats)
    return [mac] + remote
}

func macNames(_ devices: [DeviceSessions]) -> [String: String] {
    var out: [String: String] = [:]
    for d in devices where d.platform == "macos" && d.source.hasPrefix("knowledgeC") {
        for b in Set(d.sessions.map(\.bundleId)) { if let n = localAppName(bundleId: b) { out[b] = n } }
    }
    return out
}

func diagnose() {
    print("screentime-helper \(helperVersion), \(ProcessInfo.processInfo.operatingSystemVersionString)")
    for (label, url) in [("knowledgeC.db", paths.knowledgeDB), ("Biome sync.db", paths.biomeSyncDB), ("Biome App.InFocus/remote", paths.appInFocusRemote)] {
        let exists = FileManager.default.fileExists(atPath: url.path)
        let readable = FileManager.default.isReadableFile(atPath: url.path) && (url.hasDirectoryPath || (try? FileHandle(forReadingFrom: url)) != nil)
        print("  \(label): \(exists ? (readable ? "readable" : "NOT readable (Full Disk Access?)") : "missing")")
    }
    do {
        let devices = try collect()
        for d in devices { print("  device \(d.platform) \(d.source): \(d.sessions.count) sessions") }
        print("  SEGB records: \(segbStats.live) live, \(segbStats.deleted) deleted, \(segbStats.badCRC) bad CRC, \(segbStats.unreadable) unreadable files")
    } catch {
        print("  error: \(error)")
    }
}

let args = CommandLine.arguments.dropFirst()
if args.contains("--diagnose") {
    diagnose()
    exit(0)
}

let runner = Runner(collect: collect, statePath: statePath, names: macNames)
do {
    if args.contains("--dry-run") {
        let p = try runner.payload()
        for d in p.devices { print("\(d.name) (\(d.platform)): \(d.sessions.count) sessions") }
        print("\(p.names.count) Mac app names")
        exit(0)
    }
    let config = try Config.load()
    let summary = try await runner.run { try await Upload.send($0, config: config) }
    log("sent \(summary.sent) sessions for \(summary.devices.joined(separator: ", "))")
    exit(0)
} catch let e as PermissionDenied {
    log("\(e). Add the helper in System Settings › Privacy & Security › Full Disk Access: \(CommandLine.arguments[0])")
    exit(2)
} catch let e as URLError {
    log("upload failed: \(e.localizedDescription) (will retry next run)")
    exit(3)
} catch let e as HelperError where e.description.hasPrefix("dashboard answered") {
    log("upload failed: \(e)")
    exit(3)
} catch {
    log("error: \(error)")
    exit(1)
}
