import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Reference data generated at image build by scripts/build-data.ts (GeoNames towns, openGym's
 * exercise names). In dev it's `server/data`; in the image `/app/data`.
 */
export const DATA_DIR = () => process.env.DATA_DIR ?? join(process.cwd(), 'server/data')

export function readDataFile(name: string): string | null {
  try {
    return readFileSync(join(DATA_DIR(), name), 'utf8')
  } catch {
    return null
  }
}
