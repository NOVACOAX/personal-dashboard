import { open, stat, type FileHandle } from 'node:fs/promises'
import { PMTiles, type RangeResponse, type Source } from 'pmtiles'

/** A pmtiles Source over a local file: each range read is one positioned read on an open handle. */
export function fileSource(path: string, handle?: FileHandle): Source {
  return {
    getKey: () => path,
    async getBytes(offset: number, length: number): Promise<RangeResponse> {
      const fh = handle ?? await open(path, 'r')
      try {
        const buf = Buffer.alloc(length)
        const { bytesRead } = await fh.read(buf, 0, length, offset)
        const data = new Uint8Array(buf.buffer, buf.byteOffset, bytesRead)
        return { data: data.slice().buffer }
      } finally {
        if (!handle) await fh.close()
      }
    },
  }
}

type Opened = { stamp: string; handle: FileHandle; pm: PMTiles }
const opened = new Map<string, Opened>()

/**
 * One PMTiles reader per file, kept so its header and directories stay cached between requests.
 * Reopened when the file is replaced (fetch-maps.sh moves new files in). null = no such file.
 */
export async function openPmtiles(path: string): Promise<PMTiles | null> {
  const info = await stat(path).catch(() => null)
  if (!info?.isFile()) {
    await closeOne(path)
    return null
  }
  const stamp = `${info.ino}:${info.size}:${info.mtimeMs}`
  const cur = opened.get(path)
  if (cur?.stamp === stamp) return cur.pm
  await closeOne(path)
  const handle = await open(path, 'r')
  const entry = { stamp, handle, pm: new PMTiles(fileSource(path, handle)) }
  opened.set(path, entry)
  return entry.pm
}

async function closeOne(path: string) {
  const cur = opened.get(path)
  opened.delete(path)
  await cur?.handle.close().catch(() => {})
}

/** Close every open map file (tests, shutdown). */
export async function closeMapSources() {
  await Promise.all([...opened.keys()].map(closeOne))
}
