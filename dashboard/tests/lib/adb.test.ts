import { AdbError, adbShell, resetAdbConnections, type ExecFn } from '../../server/lib/adb'

const ADDR = '192.168.1.20:5555'
type Call = { file: string; args: string[] }

/** A fake execFile: answers by the adb subcommand ('connect' or 'shell'). */
function fakeExec(answers: { connect?: string | Error; shell?: string | Error }) {
  const calls: Call[] = []
  const exec: ExecFn = async (file, args) => {
    calls.push({ file, args })
    const a = args.includes('connect') ? answers.connect ?? `connected to ${ADDR}` : answers.shell ?? ''
    if (a instanceof Error) throw a
    return { stdout: a, stderr: '' }
  }
  return { exec, calls }
}
const execError = (message: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(message), extra)

beforeEach(() => resetAdbConnections())

test('success returns stdout; arguments are an array, never a shell string', async () => {
  const f = fakeExec({ shell: 'Android 11\n' })
  expect(await adbShell(ADDR, ['getprop', 'ro.build.version.release'], { exec: f.exec })).toBe('Android 11\n')
  expect(f.calls).toEqual([
    { file: 'adb', args: ['connect', ADDR] },
    { file: 'adb', args: ['-s', ADDR, 'shell', 'getprop', 'ro.build.version.release'] },
  ])
})

test('connects once per process', async () => {
  const f = fakeExec({ shell: 'x' })
  await adbShell(ADDR, ['true'], { exec: f.exec })
  await adbShell(ADDR, ['true'], { exec: f.exec })
  expect(f.calls.filter(c => c.args[0] === 'connect')).toHaveLength(1)
})

test('"failed to connect" → unreachable (adb connect exits 0 and says so on stdout)', async () => {
  const f = fakeExec({ connect: `failed to connect to '${ADDR}': Connection refused\n` })
  await expect(adbShell(ADDR, ['true'], { exec: f.exec })).rejects.toMatchObject({ name: 'AdbError', kind: 'unreachable' })
})

test('"device unauthorized" → unauthorized', async () => {
  const f = fakeExec({ connect: `failed to authenticate to ${ADDR}\n`, shell: execError('Command failed', { stderr: 'error: device unauthorized.\nThis adb server\'s $ADB_VENDOR_KEYS is not set' }) })
  const err = await adbShell(ADDR, ['true'], { exec: f.exec }).catch(e => e)
  expect(err).toBeInstanceOf(AdbError)
  expect(err.kind).toBe('unauthorized')
})

test('ENOENT (adb not installed) → missing', async () => {
  const f = fakeExec({ connect: execError('spawn adb ENOENT', { code: 'ENOENT' }) })
  await expect(adbShell(ADDR, ['true'], { exec: f.exec })).rejects.toMatchObject({ kind: 'missing' })
})

test('device offline or a timeout → unreachable; a dropped device reconnects next time', async () => {
  const offline = fakeExec({ shell: execError('Command failed', { stderr: 'error: device offline' }) })
  await expect(adbShell(ADDR, ['true'], { exec: offline.exec })).rejects.toMatchObject({ kind: 'unreachable' })
  const slow = fakeExec({ shell: execError('Command failed', { killed: true, signal: 'SIGTERM' }) })
  await expect(adbShell(ADDR, ['true'], { exec: slow.exec })).rejects.toMatchObject({ kind: 'unreachable' })
  expect(slow.calls.filter(c => c.args[0] === 'connect')).toHaveLength(1) // dropped after `offline`, so it connects again
})

test('anything else → failed', async () => {
  const f = fakeExec({ shell: execError('Command failed', { stderr: 'Can\'t find service: usagestats' }) })
  await expect(adbShell(ADDR, ['dumpsys', 'usagestats'], { exec: f.exec })).rejects.toMatchObject({ kind: 'failed' })
})
