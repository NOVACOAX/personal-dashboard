import { type Flavor, layers, namedFlavor } from '@protomaps/basemaps'
import type { LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl'

export type MapView = 'streets' | 'muted' | 'dark' | 'satellite'

const FLAVOR = { streets: 'light', muted: 'grayscale', dark: 'dark' } as const

/** The only third-party map URL. Used only for the opt-in Satellite view, after the user accepts the notice. */
export const ESRI_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'

const OSM_ATTRIBUTION = '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org">OpenStreetMap</a>'

/**
 * Colour on top of Protomaps' plain flavours (the user, 2026-11-19): warm main roads, green parks and woods,
 * blue water, visible buildings. Muted keeps its greys.
 */
const COLOUR: Partial<Record<'light' | 'dark', Partial<Flavor>>> = {
  light: {
    background: '#ece8df', earth: '#f3efe6', park_a: '#d6ecce', park_b: '#c8e6bf', wood_a: '#c1ddb3', wood_b: '#b3d4a4',
    scrub_a: '#d7e6c4', scrub_b: '#cfe0b9', water: '#9cd3ee', buildings: '#e2d9cc', school: '#f3e3cf', hospital: '#f6dada',
    pedestrian: '#f1ece2', beach: '#f5e9c4', sand: '#efe3c0', aerodrome: '#e4e0ea', industrial: '#e7e2dc',
    highway: '#f2b54b', highway_casing_early: '#d4922a', highway_casing_late: '#d4922a',
    major: '#fbe3a2', major_casing_early: '#e2bf6e', major_casing_late: '#e2bf6e',
    link: '#fbe3a2', link_casing: '#e2bf6e', minor_a: '#ffffff', minor_b: '#ffffff', minor_casing: '#ddd6ca',
    bridges_highway: '#f2b54b', bridges_highway_casing: '#d4922a', bridges_major: '#fbe3a2', bridges_major_casing: '#e2bf6e',
    tunnel_highway: '#f6cd84', tunnel_major: '#fcecc4', railway: '#b9a9c9',
  },
  dark: {
    background: '#22252b', earth: '#1d2025', park_a: '#1c3121', park_b: '#1f3a26', wood_a: '#1f3825', wood_b: '#22402a',
    scrub_a: '#25331f', scrub_b: '#283a22', water: '#1d3f57', buildings: '#2c3038', school: '#33302a', hospital: '#3a2a2e',
    pedestrian: '#262a30', beach: '#3a3526', sand: '#363222', aerodrome: '#2b2933', industrial: '#272a30',
    highway: '#c58a3a', highway_casing_early: '#7a5523', highway_casing_late: '#7a5523',
    major: '#7d6a45', major_casing_early: '#4e4230', major_casing_late: '#4e4230',
    link: '#7d6a45', link_casing: '#4e4230', minor_a: '#3f434b', minor_b: '#3f434b',
    bridges_highway: '#c58a3a', bridges_highway_casing: '#7a5523', bridges_major: '#7d6a45', bridges_major_casing: '#4e4230',
    tunnel_highway: '#8a6630', tunnel_major: '#5c4f36', railway: '#5d5470',
  },
}

/** Kinds in the map file that are noise on a personal map. Everything else with a name is shown. */
const HIDDEN_POIS = ['residential', 'apartment', 'motorway_junction', 'parking', 'parking_entrance', 'bench', 'taxi', 'ticket', 'vending_machine', 'waste_basket', 'bicycle_parking', 'atm']
/** Icons the sprite has; other kinds borrow the nearest one, or a plain dot. */
const SPRITE_ICONS = ['aerodrome', 'animal', 'artwork', 'attraction', 'bar', 'beach', 'beauty', 'bench', 'books', 'building', 'bus_stop', 'cafe', 'clothes', 'convenience', 'drinking_water', 'electronics', 'fast_food', 'ferry_terminal', 'forest', 'garden', 'library', 'marina', 'museum', 'park', 'peak', 'post_office', 'restaurant', 'school', 'stadium', 'supermarket', 'theatre', 'toilets', 'university', 'zoo']
const BORROWED_ICONS: Record<string, string> = {
  station: 'train_station', halt: 'train_station', pub: 'bar', nightclub: 'bar', biergarten: 'bar', food_court: 'fast_food',
  ice_cream: 'cafe', bakery: 'cafe', college: 'university', kindergarten: 'school', mall: 'clothes', department_store: 'clothes',
  shoes: 'clothes', marketplace: 'supermarket', greengrocer: 'convenience', butcher: 'convenience', kiosk: 'convenience',
  hairdresser: 'beauty', cosmetics: 'beauty', mobile_phone: 'electronics', computer: 'electronics', hotel: 'building',
  guest_house: 'building', hostel: 'building', sports_centre: 'stadium', pitch: 'stadium', playground: 'park',
  nature_reserve: 'forest', national_park: 'park', bookshop: 'books', arts_centre: 'theatre', cinema: 'theatre', gallery: 'museum',
  viewpoint: 'attraction', airport: 'aerodrome', bus_station: 'bus_stop', golf_course: 'park',
}

/** The POI layer: every named kind not in HIDDEN_POIS, one zoom level before Protomaps would show it. */
function morePois(l: LayerSpecification): LayerSpecification {
  if (l.type !== 'symbol') return l
  const icon = ['match', ['get', 'kind'],
    ...SPRITE_ICONS.flatMap(k => [k, k]),
    ...Object.entries(BORROWED_ICONS).flat(),
    'townspot']
  return {
    ...l,
    filter: ['all',
      ['!', ['in', ['get', 'kind'], ['literal', HIDDEN_POIS]]],
      ['any', ['has', 'name'], ['has', 'name:en']],
      ['>=', ['zoom'], ['-', ['get', 'min_zoom'], 1]]],
    layout: { ...l.layout, 'icon-image': icon },
  } as LayerSpecification
}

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
  const base = namedFlavor(flavorName)
  const flavor: Flavor = { ...base, ...COLOUR[flavorName as 'light' | 'dark'] }
  const sources: Record<string, SourceSpecification> = {
    world: { type: 'vector', url: `pmtiles://${origin}/maps/world.pmtiles`, maxzoom: 7, attribution: OSM_ATTRIBUTION },
    kenya: { type: 'vector', url: `pmtiles://${origin}/maps/kenya.pmtiles`, maxzoom: 15, attribution: OSM_ATTRIBUTION },
  }
  const prefixed = (source: 'world' | 'kenya') =>
    // lang is what switches the label layers on (places, roads, pois). One background only (the world one,
    // at the bottom): a second would paint over the world layers.
    layers(source, flavor, { lang: 'en' })
      .filter(l => !(source === 'kenya' && l.type === 'background'))
      .map((l): LayerSpecification => (l.id === 'pois' ? morePois(l as LayerSpecification) : l as LayerSpecification))
      .map((l): LayerSpecification => ({ ...l, id: `${source}-${l.id}` }))

  return {
    version: 8,
    glyphs,
    sprite: `${origin}/maps/assets/sprites/v4/${flavorName}`,
    sources,
    layers: [...prefixed('world'), ...prefixed('kenya')],
  }
}
