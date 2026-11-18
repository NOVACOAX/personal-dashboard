import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { IncomingMessage, ServerResponse, createServer } from 'node:http'
import { Socket, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Readable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { destroyStreamWithResponse, serveMapFile } from '../../server/maps/serve'

let dir: string
const FILE = Buffer.from('0123456789abcdefghij') // 20 bytes
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'maps-'))
  await writeFile(join(dir, 'kenya.pmtiles'), FILE)
  await mkdir(join(dir, 'assets', 'fonts'), { recursive: true })
  await writeFile(join(dir, 'assets', 'fonts', 'range.pbf'), 'pbf')
  await writeFile(join(dir, 'outside.txt'), 'x')
})
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

async function body(stream: Readable | null): Promise<string> {
  const chunks: Buffer[] = []
  for await (const c of stream ?? []) chunks.push(Buffer.from(c))
  return Buffer.concat(chunks).toString()
}

describe('serveMapFile', () => {
  it('range requests return 206 with the requested bytes', async () => {
    const r = await serveMapFile(dir, 'kenya.pmtiles', 'bytes=5-9')
    expect(r.status).toBe(206)
    expect(r.headers['Content-Range']).toBe('bytes 5-9/20')
    expect(r.headers['Content-Length']).toBe('5')
    expect(r.headers['Accept-Ranges']).toBe('bytes')
    expect(r.headers['Cache-Control']).toBe('private, max-age=86400')
    expect(await body(r.stream)).toBe('56789')
  })

  it('supports open-ended and suffix ranges and clamps the end', async () => {
    const open = await serveMapFile(dir, 'kenya.pmtiles', 'bytes=15-')
    expect(open.headers['Content-Range']).toBe('bytes 15-19/20')
    expect(await body(open.stream)).toBe('fghij')
    const suffix = await serveMapFile(dir, 'kenya.pmtiles', 'bytes=-3')
    expect(suffix.headers['Content-Range']).toBe('bytes 17-19/20')
    expect(await body(suffix.stream)).toBe('hij')
    const clamped = await serveMapFile(dir, 'kenya.pmtiles', 'bytes=18-999')
    expect(clamped.headers['Content-Range']).toBe('bytes 18-19/20')
    expect(await body(clamped.stream)).toBe('ij')
  })

  it('answers an unsatisfiable range with 416', async () => {
    for (const range of ['bytes=20-30', 'bytes=-0', 'bytes=9-5']) {
      const r = await serveMapFile(dir, 'kenya.pmtiles', range)
      expect(r.status, range).toBe(416)
      expect(r.headers['Content-Range']).toBe('bytes */20')
      expect(r.stream).toBeNull()
    }
  })

  it('streams the whole file with no Range header, typed by extension', async () => {
    const r = await serveMapFile(dir, 'kenya.pmtiles', undefined)
    expect(r.status).toBe(200)
    expect(r.headers['Content-Length']).toBe('20')
    expect(r.headers['Content-Type']).toBe('application/octet-stream')
    expect(r.headers['Accept-Ranges']).toBe('bytes')
    expect(await body(r.stream)).toBe(FILE.toString())
    const font = await serveMapFile(dir, 'assets/fonts/range.pbf', undefined)
    expect(font.headers['Content-Type']).toBe('application/x-protobuf')
  })

  it('paths escaping the maps dir are rejected with 400', async () => {
    const bad = [
      '../outside.txt', 'assets/../../outside.txt', '%2e%2e/outside.txt', 'assets/%2E%2E/%2e%2e/outside.txt',
      '/etc/passwd', '%2fetc%2fpasswd', 'assets\\fonts\\range.pbf', 'a%5Cb', 'kenya.pmtiles%00.png', '%zz',
    ]
    for (const p of bad) {
      const r = await serveMapFile(dir, p, undefined)
      expect(r.status, p).toBe(400)
    }
  })

  it('missing files and directories are 404', async () => {
    expect((await serveMapFile(dir, 'nope.pmtiles', undefined)).status).toBe(404)
    expect((await serveMapFile(dir, 'assets/fonts', undefined)).status).toBe(404)
    expect((await serveMapFile(dir, '', undefined)).status).toBe(404)
    expect((await serveMapFile(join(dir, 'absent'), 'kenya.pmtiles', undefined)).status).toBe(404)
  })
})

describe('destroyStreamWithResponse', () => {
  const until = async (cond: () => boolean) => {
    for (let i = 0; i < 100 && !cond(); i++) await new Promise(r => setTimeout(r, 20))
  }

  it('destroys the file stream when the client aborts mid-transfer', async () => {
    await writeFile(join(dir, 'big.bin'), Buffer.alloc(20 * 1024 * 1024))
    let stream: Readable | null = null
    const server = createServer(async (req, res) => {
      const r = await serveMapFile(dir, 'big.bin', undefined)
      stream = r.stream
      res.writeHead(200, r.headers)
      destroyStreamWithResponse(res, r.stream!)
      r.stream!.pipe(res)
    })
    await new Promise<void>(ok => server.listen(0, ok))
    try {
      const ac = new AbortController()
      const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, { signal: ac.signal })
      await res.body!.getReader().read()
      expect(stream!.destroyed).toBe(false)
      ac.abort()
      await until(() => stream!.destroyed)
      expect(stream!.destroyed).toBe(true)
    } finally {
      server.closeAllConnections()
      await new Promise(ok => server.close(ok))
    }
  })

  it('destroys the stream at once when the response is already gone', async () => {
    const r = await serveMapFile(dir, 'kenya.pmtiles', undefined)
    const res = new ServerResponse(new IncomingMessage(new Socket()))
    res.destroy()
    destroyStreamWithResponse(res, r.stream!)
    await until(() => r.stream!.destroyed)
    expect(r.stream!.destroyed).toBe(true)
  })
})
