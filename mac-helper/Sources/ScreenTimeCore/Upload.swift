import Foundation

/// From ~/.config/personal-dashboard/helper.env (written by install.sh): KEY=value lines.
public struct Config {
    public let url: URL
    public let fallback: URL?
    public let token: String

    public init(url: URL, fallback: URL?, token: String) {
        self.url = url
        self.fallback = fallback
        self.token = token
    }

    public static let defaultPath = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".config/personal-dashboard/helper.env")

    public static func load(_ path: URL = defaultPath) throws -> Config {
        guard let text = try? String(contentsOf: path, encoding: .utf8) else { throw HelperError("cannot read \(path.path); run install.sh") }
        var kv: [String: String] = [:]
        for line in text.split(separator: "\n") {
            let t = line.trimmingCharacters(in: .whitespaces)
            guard !t.hasPrefix("#"), let eq = t.firstIndex(of: "=") else { continue }
            kv[String(t[..<eq])] = String(t[t.index(after: eq)...]).trimmingCharacters(in: CharacterSet(charactersIn: "\"' "))
        }
        guard let u = kv["DASHBOARD_URL"].flatMap(URL.init(string:)), let token = kv["DASHBOARD_TOKEN"], !token.isEmpty else {
            throw HelperError("\(path.path) needs DASHBOARD_URL and DASHBOARD_TOKEN")
        }
        return Config(url: u, fallback: kv["DASHBOARD_FALLBACK_URL"].flatMap(URL.init(string:)), token: token)
    }
}

public struct IngestResult: Codable {
    public let ok: Bool
    public let stored: Int
    public init(ok: Bool, stored: Int) { self.ok = ok; self.stored = stored }
}

public enum Upload {
    /// POST the payload. If the main address can't be reached (away from home), try the fallback
    /// (Tailscale HTTPS). A server that answers with an error is not retried elsewhere.
    public static func send(_ payload: Payload, config: Config, session: URLSession = .shared) async throws -> IngestResult {
        let body = try JSONEncoder().encode(payload)
        do {
            return try await post(body, to: config.url, token: config.token, session: session)
        } catch let e as URLError where config.fallback != nil {
            _ = e
            return try await post(body, to: config.fallback!, token: config.token, session: session)
        }
    }

    static func post(_ body: Data, to base: URL, token: String, session: URLSession) async throws -> IngestResult {
        var req = URLRequest(url: base.appendingPathComponent("api/ingest/screentime"), timeoutInterval: 30)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.httpBody = body
        let (data, response) = try await session.data(for: req)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(code) else {
            let reason = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["statusMessage"] as? String
            throw HelperError("dashboard answered HTTP \(code)\(reason.map { ": \($0)" } ?? "")")
        }
        return try JSONDecoder().decode(IngestResult.self, from: data)
    }
}
