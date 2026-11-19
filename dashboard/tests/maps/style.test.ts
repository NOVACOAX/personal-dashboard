import { describe, expect, it } from 'vitest'
import { buildStyle, type MapView } from '../../app/utils/mapStyle'

const ORIGIN = 'http://dash.home:8790'
const urls = (s: ReturnType<typeof buildStyle>) => [
  ...Object.values(s.sources).flatMap(src => ['url' in src && src.url, ...('tiles' in src ? (src.tiles ?? []) : [])]),
  s.glyphs, s.sprite,
].filter((u): u is string => typeof u === 'string')

describe('buildStyle', () => {
  it('satellite is the only style with a third-party url', () => {
    for (const view of ['streets', 'muted', 'dark'] as MapView[]) {
      const all = urls(buildStyle(view, ORIGIN))
      expect(all.length, view).toBeGreaterThan(0)
      for (const u of all) expect(u.replace('pmtiles://', '').startsWith(ORIGIN), `${view}: ${u}`).toBe(true)
    }
    const sat = urls(buildStyle('satellite', ORIGIN))
    expect(sat.filter(u => !u.startsWith(ORIGIN))).toEqual([
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    ])
  })

  it('layers the Kenya extract over the world one, with unique ids', () => {
    const s = buildStyle('streets', ORIGIN)
    expect(s.sources.world).toMatchObject({ type: 'vector', url: `pmtiles://${ORIGIN}/maps/world.pmtiles`, maxzoom: 7 })
    expect(s.sources.kenya).toMatchObject({ type: 'vector', url: `pmtiles://${ORIGIN}/maps/kenya.pmtiles`, maxzoom: 15 })
    expect(s.glyphs).toBe(`${ORIGIN}/maps/assets/fonts/{fontstack}/{range}.pbf`)
    expect(s.sprite).toBe(`${ORIGIN}/maps/assets/sprites/v4/light`)
    const ids = s.layers.map(l => l.id)
    expect(new Set(ids).size).toBe(ids.length)
    const firstKenya = s.layers.findIndex(l => 'source' in l && l.source === 'kenya')
    expect(firstKenya).toBeGreaterThan(0)
    expect(s.layers.slice(0, firstKenya).every(l => !('source' in l) || l.source === 'world')).toBe(true)
    // Only one background, at the bottom, so the world layers are not painted over.
    expect(s.layers.filter(l => l.type === 'background').map(l => l.id)).toEqual(['world-background'])
    expect(ids).toContain('kenya-pois')
  })

  it('uses the matching flavour and sprite for each view', () => {
    expect(buildStyle('muted', ORIGIN).sprite).toBe(`${ORIGIN}/maps/assets/sprites/v4/grayscale`)
    expect(buildStyle('dark', ORIGIN).sprite).toBe(`${ORIGIN}/maps/assets/sprites/v4/dark`)
    const bg = (v: MapView) => buildStyle(v, ORIGIN).layers.find(l => l.id === 'world-background')
    expect(bg('dark')).not.toEqual(bg('streets'))
  })

  it('satellite is one raster source with an attribution, no sprite, local glyphs', () => {
    const s = buildStyle('satellite', ORIGIN)
    expect(Object.keys(s.sources)).toEqual(['satellite'])
    expect(s.sources.satellite).toMatchObject({ type: 'raster', tileSize: 256 })
    expect(JSON.stringify(s.sources.satellite)).toMatch(/Esri/)
    expect(s.layers.map(l => l.type)).toEqual(['raster'])
    expect(s.sprite).toBeUndefined()
    expect(s.glyphs).toBe(`${ORIGIN}/maps/assets/fonts/{fontstack}/{range}.pbf`)
  })

  it('shows more kinds of places, earlier, with an icon for each, and hides noise', () => {
    const pois = buildStyle('streets', ORIGIN).layers.find(l => l.id === 'kenya-pois') as { filter: unknown; layout: Record<string, unknown> }
    const filter = JSON.stringify(pois.filter)
    for (const hidden of ['residential', 'motorway_junction', 'apartment', 'parking']) expect(filter).toContain(`"${hidden}"`)
    expect(filter).toContain('"!"') // the listed kinds are excluded, everything else is shown
    expect(filter).toContain('["-",["get","min_zoom"],1]') // one zoom level sooner than the default style
    const icon = JSON.stringify(pois.layout['icon-image'])
    expect(icon).toContain('"pub","bar"')
    expect(icon).toContain('"college","university"')
    expect(icon).toContain('"townspot"') // anything without its own icon gets a dot
  })

  it('streets and dark have colour: warm roads, green parks, blue water', () => {
    for (const view of ['streets', 'dark'] as MapView[]) {
      const layers = buildStyle(view, ORIGIN).layers
      const color = (id: string, prop: string) => JSON.stringify((layers.find(l => l.id === id) as { paint: Record<string, unknown> }).paint[prop])
      expect(color('kenya-roads_highway', 'line-color'), view).toMatch(/#(f2b54b|c58a3a)/i)
      expect(color('kenya-landuse_park', 'fill-color'), view).toMatch(/#(c8e6bf|1f3a26)/i)
      expect(color('kenya-water', 'fill-color'), view).toMatch(/#(9cd3ee|1d3f57)/i)
    }
    // Muted stays grey.
    const muted = buildStyle('muted', ORIGIN).layers.find(l => l.id === 'kenya-roads_highway') as { paint: Record<string, unknown> }
    expect(JSON.stringify(muted.paint['line-color'])).not.toMatch(/f2b54b/i)
  })
})
