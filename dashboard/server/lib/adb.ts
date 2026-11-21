import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'

/**
 * The one place that runs `adb` (the TV's app usage now; phase 4's YouTube-on-TV sampling later).
 * Always `execFile` with an argument array, never a shell string. adb's key lives in `ADB_HOME`
 * (a mounted folder in the container), so the TV's "Always allow" survives a new image.
 */
export type AdbErrorKind = 'missing' | 'unreachable' | 'unauthorized' | 'failed'

export class AdbError extends Error {
  override name = 'AdbError'
  constructor(public kind: AdbErrorKind, message: string) {
    super(message)
  }
}

export type ExecFn = (file: string, args: string[], opts: { timeout: number; env: NodeJS.ProcessEnv }) => Promise<{ stdout: string; stderr: string }>

const run = promisify(execFile) as unknown as ExecFn
const connected = new Set<string>()

/** For tests: forget which addresses this process has connected to. */
export function resetAdbConnections() { connected.clear() }

function adbEnv(): NodeJS.ProcessEnv {
  const home = process.env.ADB_HOME ?? '/data/adb'
  // Older adb reads $HOME/.android, newer ones $ANDROID_USER_HOME: point both at the mounted folder.
  return { ...process.env, HOME: home, ANDROID_USER_HOME: join(home, '.android') }
}

function kindOf(text: string): AdbErrorKind {
  const t = text.toLowerCase()
  if (/unauthori[sz]ed|failed to authenticate/.test(t)) return 'unauthorized'
  if (/failed to connect|cannot connect|unable to connect|connection refused|no route to host|timed out|device offline|device '.*' not found|not found|closed/.test(t)) return 'unreachable'
  return 'failed'
}

function toAdbError(err: unknown): AdbError {
  const e = err as { code?: string; killed?: boolean; stderr?: string; stdout?: string; message?: string }
  if (e?.code === 'ENOENT') return new AdbError('missing', 'adb is not installed in this container')
  if (e?.killed) return new AdbError('unreachable', 'adb timed out (the TV may be off or asleep)')
  const text = [e?.stderr, e?.stdout, e?.message].filter(Boolean).join('\n').trim()
  return new AdbError(kindOf(text), text.split('\n')[0] || 'adb failed')
}

async function exec(exec: ExecFn, args: string[], timeout: number) {
  try {
    return await exec('adb', args, { timeout, env: adbEnv() })
  } catch (err) {
    throw toAdbError(err)
  }
}

/** `adb -s <address> shell <cmd…>`, connecting first when this process hasn't yet (or the device dropped). */
export async function adbShell(address: string, cmd: string[], opts: { timeoutMs?: number; exec?: ExecFn } = {}): Promise<string> {
  const timeout = opts.timeoutMs ?? 20_000
  const execFn = opts.exec ?? run
  if (!connected.has(address)) {
    // `adb connect` exits 0 even when it fails; what happened is on stdout.
    const { stdout, stderr } = await exec(execFn, ['connect', address], timeout)
    const out = `${stdout}\n${stderr}`
    if (!/connected to/i.test(out) || /failed|cannot|unable/i.test(out)) {
      const kind = kindOf(out)
      throw new AdbError(kind === 'failed' ? 'unreachable' : kind, out.trim().split('\n')[0] || `could not connect to ${address}`)
    }
    connected.add(address)
  }
  try {
    return (await exec(execFn, ['-s', address, 'shell', ...cmd], timeout)).stdout
  } catch (err) {
    if (err instanceof AdbError && err.kind !== 'failed') connected.delete(address)
    throw err
  }
}
