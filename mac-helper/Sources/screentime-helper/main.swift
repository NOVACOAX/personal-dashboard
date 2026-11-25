// screentime-helper: sends this Mac's and the iPhone's Screen Time app usage to the Personal Dashboard.
// Run hourly by launchd (see install.sh). Needs Full Disk Access.
//
//   screentime-helper            collect and upload
//   screentime-helper --dry-run  collect and print counts per device, upload nothing
//   screentime-helper --diagnose show which stores are readable and their formats (no app names or times)
//   screentime-helper --log      also append its lines to ~/Library/Logs/personal-dashboard-screentime.log (Hearth's
//                                launch agent: a plist inside an app bundle can't name $HOME for launchd's log paths)
//
// Exit codes: 0 ok, 1 other error, 2 Full Disk Access missing, 3 upload failed.
import Foundation
import ScreenTimeCore

let logFile = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs/personal-dashboard-screentime.log")

func log(_ s: String) {
    let ts = ISO8601DateFormatter().string(from: Date())
    let line = Data("\(ts) \(s)\n".utf8)
    FileHandle.standardError.write(line)
    guard CommandLine.arguments.dropFirst().contains("--log") else { return }
    if let h = try? FileHandle(forWritingTo: logFile) {
        h.seekToEndOfFile()
        h.write(line)
        try? h.close()
    } else {
        try? line.write(to: logFile)
    }
}

let support = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/PersonalDashboard")
let statePath = support.appendingPathComponent("screentime-state.json")
let paths = Paths.standard
var segbStats = SEGB.Stats()

func collect(tmp: URL) throws -> [DeviceSessions] {
    let mac = Knowledge.thisMac(sessions: try Knowledge.localSessions(path: paths.knowledgeDB, tmp: tmp))
    let remote = try Biome.devices(paths: paths, tmp: tmp, stats: &segbStats)
    return Report.tidyDevices([mac] + remote, now: Date().timeIntervalSince1970)
}

func macNames(_ devices: [DeviceSessions]) -> [String: String] {
    var out: [String: String] = [:]
    for d in devices where d.platform == "macos" && d.source.hasPrefix("knowledgeC") {
        for b in Set(d.sessions.map(\.bundleId)) { if let n = localAppName(bundleId: b) { out[b] = n } }
    }
    return out
}

func diagnose(tmp: URL) {
    print("screentime-helper \(helperVersion), \(ProcessInfo.processInfo.operatingSystemVersionString)")
    for (label, url) in [("knowledgeC.db", paths.knowledgeDB), ("Biome sync.db", paths.biomeSyncDB), ("Biome App.InFocus/remote", paths.appInFocusRemote)] {
        let exists = FileManager.default.fileExists(atPath: url.path)
        let readable = FileManager.default.isReadableFile(atPath: url.path) && (url.hasDirectoryPath || (try? FileHandle(forReadingFrom: url)) != nil)
        print("  \(label): \(exists ? (readable ? "readable" : "NOT readable (Full Disk Access?)") : "missing")")
    }
    do {
        let devices = try collect(tmp: tmp)
        for d in devices { print("  device \(d.platform) \(d.source): \(d.sessions.count) sessions") }
        print("  SEGB records: \(segbStats.live) live, \(segbStats.deleted) deleted, \(segbStats.badCRC) bad CRC, \(segbStats.unreadable) unreadable files")
    } catch {
        print("  error: \(error)")
    }
}

/// Everything happens in here and returns an exit code, so the temp folder is always removed
/// afterwards (`exit()` would skip a `defer`, leaving copies of protected data behind).
func main(tmp: URL) async -> Int32 {
    let args = CommandLine.arguments.dropFirst()
    if args.contains("--diagnose") {
        diagnose(tmp: tmp)
        return 0
    }
    let runner = Runner(collect: { try collect(tmp: tmp) }, statePath: statePath, names: macNames, icon: { appIconPNG(bundleId: $0) },
                        label: ProcessInfo.processInfo.environment["XPC_SERVICE_NAME"])
    do {
        if args.contains("--dry-run") {
            let p = try runner.payload()
            for d in p.devices { print("\(d.name) (\(d.platform)): \(d.sessions.count) sessions") }
            print("\(p.names.count) Mac app names")
            print("\(p.icons.count) app icons (at most 20 per upload)")
            return 0
        }
        let config = try Config.load()
        let summary = try await runner.run { try await Upload.send($0, config: config) }
        log("sent \(summary.sent) sessions for \(summary.devices.joined(separator: ", "))")
        return 0
    } catch let e as PermissionDenied {
        log("\(e). Add the helper in System Settings › Privacy & Security › Full Disk Access: \(CommandLine.arguments[0])")
        return 2
    } catch let e as URLError {
        log("upload failed: \(e.localizedDescription) (will retry next run)")
        return 3
    } catch let e as HelperError where e.description.hasPrefix("dashboard answered") {
        log("upload failed: \(e)")
        return 3
    } catch {
        log("error: \(error)")
        return 1
    }
}

let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("screentime-helper-\(UUID().uuidString)")
try? FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
let code = await main(tmp: tmp)
try? FileManager.default.removeItem(at: tmp)
exit(code)
