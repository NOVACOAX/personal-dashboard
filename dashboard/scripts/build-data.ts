/**
 * Builds reference data into DATA_DIR (default server/data) at image build time:
 *  - opengym-exercises.json: openGym's built-in exercise names (id → [name, body part, category]).
 *  - cities1000.tsv: GeoNames towns with 1000+ people (CC BY 4.0), for offline place names.
 *
 * Downloaded files are parsed as text and never executed.
 * Usage: pnpm tsx scripts/build-data.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'

export const OPENGYM_TAG = 'v1.4.5'
const OPENGYM_EXERCISES = `https://raw.githubusercontent.com/DuarteSantos8/openGym/${OPENGYM_TAG}/frontend/src/lib/exercises-data.js`

/** Decode the body of a JS single-quoted string literal (\\, \', \", \n, \t, \r, \uXXXX, \xXX). */
export function unescapeJsSingleQuoted(body: string): string {
  return body.replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g, (_, esc: string) => {
    if (esc[0] === 'u' && esc.length === 5) return String.fromCharCode(Number.parseInt(esc.slice(1), 16))
    if (esc[0] === 'x' && esc.length === 3) return String.fromCharCode(Number.parseInt(esc.slice(1), 16))
    return ({ n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' } as Record<string, string>)[esc] ?? esc
  })
}

function jsonParseArg(src: string, name: string): unknown {
  const m = src.match(new RegExp(`export const ${name}\\s*=\\s*JSON\\.parse\\('((?:\\\\[\\s\\S]|[^'\\\\])*)'\\)`))
  return m ? JSON.parse(unescapeJsSingleQuoted(m[1])) : null
}

const GEONAMES_CITIES = 'https://download.geonames.org/export/dump/cities1000.zip'

/** GeoNames `cities1000.txt` rows → `name\tcountry\tlat\tlon` lines (columns 1, 8, 4, 5). */
export function extractCities(txt: string): string {
  let out = ''
  for (const line of txt.split('\n')) {
    const c = line.split('\t')
    if (c.length < 9 || !c[1]) continue
    out += `${c[1]}\t${c[8]}\t${c[4]}\t${c[5]}\n`
  }
  return out
}

export function extractExerciseCatalogue(src: string): Record<string, [string, string, string]> {
  const db = (jsonParseArg(src, 'EXDB') ?? []) as { id: string; n: string; bp?: string; cat?: string }[]
  const out: Record<string, [string, string, string]> = {}
  for (const e of db) out[e.id] = [e.n, e.bp ?? '', e.cat ?? '']
  const aliases = (jsonParseArg(src, 'EXALIAS') ?? {}) as Record<string, string>
  for (const [alias, id] of Object.entries(aliases)) if (out[id] && !out[alias]) out[alias] = out[id]
  return out
}

async function main() {
  const dir = process.env.DATA_DIR ?? join(process.cwd(), 'server/data')
  mkdirSync(dir, { recursive: true })

  const res = await fetch(OPENGYM_EXERCISES)
  if (!res.ok) throw new Error(`openGym exercises: HTTP ${res.status}`)
  const catalogue = extractExerciseCatalogue(await res.text())
  if (Object.keys(catalogue).length < 100) throw new Error('openGym exercises: catalogue looks empty; format changed?')
  writeFileSync(join(dir, 'opengym-exercises.json'), JSON.stringify(catalogue))
  console.log(`opengym-exercises.json: ${Object.keys(catalogue).length} exercises`)

  const zip = await fetch(GEONAMES_CITIES)
  if (!zip.ok) throw new Error(`GeoNames: HTTP ${zip.status}`)
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()))
  const txt = files['cities1000.txt']
  if (!txt) throw new Error('GeoNames: cities1000.txt missing from the zip')
  const tsv = extractCities(strFromU8(txt))
  writeFileSync(join(dir, 'cities1000.tsv'), tsv)
  console.log(`cities1000.tsv: ${tsv.split('\n').length - 1} places (GeoNames, CC BY 4.0)`)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
