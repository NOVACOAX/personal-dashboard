import { layers, namedFlavor } from '@protomaps/basemaps'
import type { LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl'

export type MapView = 'streets' | 'muted' | 'dark' | 'satellite'

const FLAVOR = { streets: 'light', muted: 'grayscale', dark: 'dark' } as const

/** The only third-party map URL. Used only for the opt-in Satellite view, after the user accepts the notice. */
export const ESRI_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'

const OSM_ATTRIBUTION = '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org">OpenStreetMap</a>'

/**
 * The MapLibre style for a view. Pure (no browser globals): `origin` is where the page is served from, so
 * tiles, glyphs and sprites all come from this dashboard's own /maps/ route. Satellite is the exception.
 */
export function buildStyle(view: MapView, origin: string): StyleSpecification {
  const glyphs = `${origin}/maps/assets/fonts/{fontstack}/{range}.pbf`

  if (view === 'satellite') {
    return {
      version: 8,
      glyphs, // overlay labels (stay names) still use our own fonts
      sources: {
        satellite: {
          type: 'raster',
          tiles: [ESRI_TILES],
          tileSize: 256,
          maxzoom: 19,
          attribution: 'Imagery © Esri, Maxar, Earthstar Geographics and the GIS User Community',
        },
      },
      layers: [{ id: 'satellite', type: 'raster', source: 'satellite' }],
    }
  }

  const flavorName = FLAVOR[view]
  const flavor = namedFlavor(flavorName)
  const sources: Record<string, SourceSpecification> = {
    world: { type: 'vector', url: `pmtiles://${origin}/maps/world.pmtiles`, maxzoom: 7, attribution: OSM_ATTRIBUTION },
    kenya: { type: 'vector', url: `pmtiles://${origin}/maps/kenya.pmtiles`, maxzoom: 15, attribution: OSM_ATTRIBUTION },
  }
  const prefixed = (source: 'world' | 'kenya') =>
    // lang is what switches the label layers on (places, roads, pois). One background only (the world one,
    // at the bottom): a second would paint over the world layers.
    layers(source, flavor, { lang: 'en' })
      .filter(l => !(source === 'kenya' && l.type === 'background'))
      .map((l): LayerSpecification => ({ ...l, id: `${source}-${l.id}` }))

  return {
    version: 8,
    glyphs,
    sprite: `${origin}/maps/assets/sprites/v4/${flavorName}`,
    sources,
    layers: [...prefixed('world'), ...prefixed('kenya')],
  }
}
