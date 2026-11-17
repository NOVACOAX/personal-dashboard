/**
 * One-time OAuth consent from the Mac, for providers that only allow loopback redirects.
 * Usage: DASHBOARD_URL=http://dashboard.home DASHBOARD_TOKEN=pd_… pnpm tsx scripts/oauth-loopback.ts spotify
 */
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'

const provider = process.argv[2]
const base = process.env.DASHBOARD_URL?.replace(/\/$/, '')
const token = process.env.DASHBOARD_TOKEN
if (!provider || !base || !token) {
  console.error('Usage: DASHBOARD_URL=… DASHBOARD_TOKEN=… pnpm tsx scripts/oauth-loopback.ts <provider>')
  process.exit(1)
}
const headers = { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }

const cfgRes = await fetch(`${base}/api/sources/${provider}/oauth-config`, { headers })
if (!cfgRes.ok) {
  console.error(`Could not get OAuth config: HTTP ${cfgRes.status} ${await cfgRes.text()}`)
  process.exit(1)
}
const { authorizeUrl } = await cfgRes.json() as { authorizeUrl: string }

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1:8888')
  if (url.pathname !== '/callback') {
    res.writeHead(404).end()
    return
  }
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  if (!code || !state) {
    res.writeHead(400).end(`Missing code: ${url.searchParams.get('error') ?? 'unknown error'}`)
    console.error('Consent was not granted.')
    server.close()
    process.exitCode = 1
    return
  }
  const ex = await fetch(`${base}/api/sources/${provider}/exchange`, { method: 'POST', headers, body: JSON.stringify({ code, state }) })
  const ok = ex.ok
  res.writeHead(ok ? 200 : 500, { 'Content-Type': 'text/plain' })
    .end(ok ? `${provider} connected. You can close this tab.` : `Exchange failed: ${await ex.text()}`)
  console.log(ok ? `${provider[0].toUpperCase()}${provider.slice(1)} connected` : 'Exchange failed')
  if (!ok) process.exitCode = 1
  server.close()
})

server.listen(8888, '127.0.0.1', () => {
  console.log(`Opening ${provider} consent page…`)
  execFile('open', [authorizeUrl])
})
