/** Tailscale first (works away from home, and HTTPS for iOS), then the home LAN (stage 2 spec §3). */
const DEFAULT_URLS = ['https://home-server.example.ts.net:10000', 'http://192.168.1.10:8790']

/** The addresses a phone should try, in order: `APP_URLS` (comma-separated) or the defaults. */
export function appUrls(): string[] {
  const env = (process.env.APP_URLS ?? '').split(',').map(s => s.trim()).filter(Boolean)
  return env.length ? env : [...DEFAULT_URLS]
}

/** What the phone app scans (or pastes) to set itself up. The app parses exactly this (apps/flutter `SetupCode`). */
export const setupCode = (token: string, name: string): string => JSON.stringify({ v: 1, urls: appUrls(), token, name })
