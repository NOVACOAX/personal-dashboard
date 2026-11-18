import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { OGState } from './map'

export const OPENGYM_DIR = () => process.env.OPENGYM_DIR ?? '/data/opengym'

/** openGym's per-user state files (`state-<uid>.json`), mounted read-only into the dashboard. */
export async function listStateFiles(dir = OPENGYM_DIR()): Promise<string[]> {
  try {
    return (await readdir(dir)).filter(f => /^state-.+\.json$/.test(f)).sort()
  } catch {
    return []
  }
}

export async function readState(dir: string, file: string): Promise<OGState> {
  return JSON.parse(await readFile(join(dir, file), 'utf8')) as OGState
}
