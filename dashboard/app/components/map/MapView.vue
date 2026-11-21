<script setup lang="ts">
import type { GeoJSONSource, GeoJSONSourceSpecification, Map as MlMap, Marker as MlMarker } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// maplibre finds its worker next to its own file, which a bundle breaks; hand it the built worker's URL.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { Maximize2, Minus, Plus } from 'lucide-vue-next'
import type { PhotoCluster, StayView } from '~~/shared/types/insights'
import { buildStyle, type MapView } from '~/utils/mapStyle'
import { stayFeatures, TRAIL_PERIODS, trailFeatures, type TrailPoint } from '~/utils/mapTrail'
import { groupPins } from '~/utils/pinGroups'

// Self-hosted map: tiles, fonts and sprites come from /maps/ (see server/routes/maps). Satellite is the one
// opt-in exception and says so first. maplibre-gl needs `window`, so it is loaded after mount, in <ClientOnly>.
const props = withDefaults(defineProps<{
  trail?: TrailPoint[]
  stays?: StayView[]
  clusters?: PhotoCluster[]
  /** One day: the trail and the place dots take the colour of the time of day (morning…evening). */
  colorTrailByTime?: boolean
  /** Which photo ids are videos → length in seconds, so a pin that opens the viewer badges them. */
  videos?: Record<string, number>
  showTrail?: boolean
  height: number
  /** A route showing the same date range on a larger map. No link when unset. */
  enlargeTo?: string
  /** A spot to ring and pan to (Places: the row being hovered or named). */
  highlight?: { lat: number; lon: number } | null
}>(), { trail: () => [], stays: () => [], clusters: () => [], colorTrailByTime: false, showTrail: true, highlight: null })
const emit = defineEmits<{ select: [ref: { kind: 'stay' | 'cluster'; id: number | string }] }>()
const { open: openViewer } = useMediaViewer()

const NAIROBI: [number, number] = [36.82, -1.29]
const VIEWS: { id: MapView; label: string }[] = [
  { id: 'streets', label: 'Streets' }, { id: 'muted', label: 'Muted' }, { id: 'dark', label: 'Dark' }, { id: 'satellite', label: 'Satellite' },
]
const SATELLITE_NOTICE = 'Satellite loads imagery from Esri, which sees the area you view.'

const el = ref<HTMLElement>()
let map: MlMap | undefined
let markers: { marker: MlMarker; el: HTMLElement }[] = []
let disposed = false

// ---- theme and view ----
const readDark = () => {
  const t = document.documentElement.dataset.theme
  return t === 'dark' || (t !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
}
const view = ref<MapView>(import.meta.client && readDark() ? 'dark' : 'streets')
let styleView = view.value // the view the map currently shows, so a no-op change does not reload the style
let userPicked = false // once the user picks a view, theme changes stop switching it
let satelliteAccepted = false // for this component's lifetime only
const askSatellite = ref(false)
const noticeBtn = ref<HTMLButtonElement>()

function pick(next: MapView) {
  if (next === view.value) return
  if (next === 'satellite' && !satelliteAccepted) {
    askSatellite.value = true
    nextTick(() => noticeBtn.value?.focus())
    return
  }
  userPicked = true
  view.value = next
}
function acceptSatellite() {
  satelliteAccepted = true
  askSatellite.value = false
  pick('satellite')
}

const show = reactive({ trail: props.showTrail, stays: true, photos: true, pois: true })
watch(() => props.showTrail, v => { show.trail = v })

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()
const placeColor = () => css('--c-place') || '#c6d35c'
const onDarkBase = () => view.value === 'dark' || view.value === 'satellite'

// ---- data ----
const trailData = (): GeoJSONSourceSpecification['data'] => ({ type: 'FeatureCollection', features: trailFeatures(props.trail, props.colorTrailByTime) })
const staysData = (): GeoJSONSourceSpecification['data'] => ({ type: 'FeatureCollection', features: stayFeatures(props.stays, props.colorTrailByTime) })
const highlightData = (): GeoJSONSourceSpecification['data'] => ({
  type: 'FeatureCollection',
  features: props.highlight ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [props.highlight.lon, props.highlight.lat] } }] : [],
})

function addOverlays() {
  const m = map
  if (!m) return
  const place = placeColor()
  const light = onDarkBase()
  m.addSource('trail', { type: 'geojson', data: trailData() })
  m.addLayer({ id: 'trail-casing', type: 'line', source: 'trail', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#000000', 'line-opacity': 0.35, 'line-width': 5.5 } })
  m.addLayer({ id: 'trail', type: 'line', source: 'trail', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['coalesce', ['get', 'color'], place], 'line-width': 3 } })
  m.addSource('stays', { type: 'geojson', data: staysData() })
  m.addLayer({ id: 'stays-dot', type: 'circle', source: 'stays', paint: { 'circle-radius': 7, 'circle-color': ['coalesce', ['get', 'color'], place], 'circle-stroke-width': 2.5, 'circle-stroke-color': light ? '#0d0f15' : '#ffffff' } })
  m.addLayer({
    id: 'stays-label', type: 'symbol', source: 'stays',
    layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-anchor': 'top', 'text-offset': [0, 0.9], 'text-optional': true },
    paint: { 'text-color': light ? '#ffffff' : '#151922', 'text-halo-color': light ? '#0d0f15' : '#ffffff', 'text-halo-width': 1.6 },
  })
  m.addSource('highlight', { type: 'geojson', data: highlightData() })
  m.addLayer({
    id: 'highlight-ring', type: 'circle', source: 'highlight',
    paint: { 'circle-radius': 14, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-width': 3, 'circle-stroke-color': css('--brand') || '#3c55e4', 'circle-stroke-opacity': 1, 'circle-stroke-opacity-transition': { duration: 600, delay: 0 } },
  })
  applyVisibility()
}

// The ring pulses (1.2 s) unless the viewer asked for less motion.
let pulse: ReturnType<typeof setInterval> | undefined
function setPulse(on: boolean) {
  clearInterval(pulse)
  pulse = undefined
  map?.getLayer('highlight-ring') && map.setPaintProperty('highlight-ring', 'circle-stroke-opacity', 1)
  if (!on || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  let dim = false
  pulse = setInterval(() => {
    dim = !dim
    if (map?.getLayer('highlight-ring')) map.setPaintProperty('highlight-ring', 'circle-stroke-opacity', dim ? 0.3 : 1)
  }, 600)
}
function showHighlight() {
  const m = map
  if (!m) return
  ;(m.getSource('highlight') as GeoJSONSource | undefined)?.setData(highlightData())
  setPulse(!!props.highlight)
  if (props.highlight) m.easeTo({ center: [props.highlight.lon, props.highlight.lat], duration: 500 })
}

function applyVisibility() {
  const m = map
  if (!m?.getLayer('trail')) return // overlays are added on style.load, which then calls this again
  const vis = (on: boolean) => (on ? 'visible' : 'none')
  const set = (id: string, on: boolean) => { if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', vis(on)) }
  set('trail-casing', show.trail)
  set('trail', show.trail)
  set('stays-dot', show.stays)
  set('stays-label', show.stays)
  for (const l of m.getStyle().layers) if (l.id.endsWith('-pois')) m.setLayoutProperty(l.id, 'visibility', vis(show.pois))
  for (const { el: node } of markers) node.style.display = show.photos ? '' : 'none'
}

function setData() {
  const m = map
  if (!m) return
  ;(m.getSource('trail') as GeoJSONSource | undefined)?.setData(trailData())
  ;(m.getSource('stays') as GeoJSONSource | undefined)?.setData(staysData())
}

// Pins closer than this on screen merge into one, so zooming out gathers them up instead of piling them.
const PIN_MERGE_PX = 46

function pinElement(lead: PhotoCluster, count: number, members: PhotoCluster[]): HTMLElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'pin'
  const photos = `${count} ${count === 1 ? 'photo' : 'photos'}`
  btn.setAttribute('aria-label', members.length > 1
    ? `${photos} from ${members.length} places, zoom in to separate them`
    : `${photos}${lead.place ? ` near ${lead.place}` : ''}`)
  const first = lead.photoIds[0]
  if (first) {
    const img = document.createElement('img')
    img.src = `/api/photos/${encodeURIComponent(first)}/thumbnail`
    img.alt = ''
    img.loading = 'lazy'
    img.addEventListener('error', () => img.remove())
    btn.append(img)
  }
  const n = document.createElement('span')
  n.className = 'n'
  n.textContent = String(count)
  btn.append(n)
  btn.addEventListener('click', () => {
    const lons = members.map(c => c.lon)
    const lats = members.map(c => c.lat)
    const spread = Math.max(Math.max(...lons) - Math.min(...lons), Math.max(...lats) - Math.min(...lats))
    // A merged pin opens up when clicked; one that cannot open further (same spot) opens its photos.
    if (members.length > 1 && spread > 1e-5) {
      map?.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 80, maxZoom: 17 })
      return
    }
    if (!first) return
    emit('select', { kind: 'cluster', id: first })
    openViewer(members.flatMap(c => c.photoIds), 0, { videos: props.videos })
  })
  return btn
}

let MarkerCtor: typeof MlMarker | undefined
async function drawMarkers() {
  const m = map
  if (!m) return
  if (!MarkerCtor) {
    MarkerCtor = (await import('maplibre-gl')).Marker
    if (disposed || m !== map) return
  }
  for (const x of markers) x.marker.remove()
  const cs = props.clusters
  const groups = groupPins(cs.map((c) => {
    const pt = m.project([c.lon, c.lat])
    return { x: pt.x, y: pt.y, count: c.photoIds.length }
  }), PIN_MERGE_PX)
  markers = groups.map((g) => {
    const lead = cs[g.lead]!
    const node = pinElement(lead, g.count, g.members.map(i => cs[i]!))
    const at: [number, number] = g.members.length === 1 ? [lead.lon, lead.lat] : m.unproject([g.x, g.y]).toArray() as [number, number]
    return { el: node, marker: new MarkerCtor!({ element: node, anchor: 'center' }).setLngLat(at).addTo(m) }
  })
  applyVisibility()
}

function fit() {
  const m = map
  if (!m) return
  const pts: [number, number][] = [
    ...props.trail.map(p => [p.lon, p.lat] as [number, number]),
    ...props.stays.map(s => [s.lon, s.lat] as [number, number]),
    ...props.clusters.map(c => [c.lon, c.lat] as [number, number]),
  ]
  if (!pts.length) { m.jumpTo({ center: NAIROBI, zoom: 11 }); return }
  const lons = pts.map(p => p[0])
  const lats = pts.map(p => p[1])
  m.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 56, maxZoom: 15, duration: 0 })
}

// ---- lifecycle ----
let resizeObserver: ResizeObserver | undefined
let themeObserver: MutationObserver | undefined
let media: MediaQueryList | undefined

function onThemeChange() {
  if (!userPicked && view.value !== 'satellite') view.value = readDark() ? 'dark' : 'streets'
  // A view the user picked keeps its style, but the overlay colours still follow the tokens.
  const m = map
  if (!m?.getLayer('trail')) return
  const place = placeColor()
  m.setPaintProperty('trail', 'line-color', ['coalesce', ['get', 'color'], place])
  m.setPaintProperty('stays-dot', 'circle-color', ['coalesce', ['get', 'color'], place])
}

async function init(container: HTMLElement) {
  const maplibre = await import('maplibre-gl')
  if (disposed) return
  maplibre.setWorkerUrl(workerUrl)
  ensurePmtilesProtocol(maplibre.addProtocol)
  const origin = window.location.origin

  const m = new maplibre.Map({
    container,
    style: buildStyle(view.value, origin),
    center: NAIROBI,
    zoom: 11,
    attributionControl: { compact: true },
    dragRotate: false,
    pitchWithRotate: false,
    cooperativeGestures: !!props.enlargeTo, // embedded on a page: scrolling past it should not zoom it
  })
  map = m
  m.touchZoomRotate.disableRotation()
  m.on('style.load', addOverlays)
  m.on('click', 'stays-dot', (e) => {
    const id = e.features?.[0]?.properties?.id
    if (typeof id === 'number') emit('select', { kind: 'stay', id })
  })
  m.on('mouseenter', 'stays-dot', () => { m.getCanvas().style.cursor = 'pointer' })
  m.on('mouseleave', 'stays-dot', () => { m.getCanvas().style.cursor = '' })
  fit()
  void drawMarkers()
  m.on('zoomend', () => { void drawMarkers() }) // grouping depends on zoom only; panning keeps it

  resizeObserver = new ResizeObserver(() => m.resize())
  resizeObserver.observe(container)
  themeObserver = new MutationObserver(onThemeChange)
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  media = window.matchMedia('(prefers-color-scheme: dark)')
  media.addEventListener('change', onThemeChange)
}

// The container only exists once <ClientOnly> has rendered its slot, so start from the ref.
const stop = watch(el, (node) => { if (node) { stop(); void init(node) } }, { flush: 'post' })

watch(view, (v) => {
  if (!map || v === styleView) return
  styleView = v
  map.setStyle(buildStyle(v, window.location.origin), { diff: false }) // a full reload; style.load re-adds the overlays
})
watch(() => [props.trail, props.colorTrailByTime, props.stays], setData)
watch(() => [props.trail, props.stays, props.clusters], fit)
watch(() => props.clusters, () => { void drawMarkers() })
watch(show, applyVisibility)
watch(() => props.height, () => nextTick(() => map?.resize()))
watch(() => props.highlight, showHighlight)

onBeforeUnmount(() => {
  clearInterval(pulse)
  disposed = true
  resizeObserver?.disconnect()
  themeObserver?.disconnect()
  media?.removeEventListener('change', onThemeChange)
  for (const x of markers) x.marker.remove()
  markers = []
  map?.remove()
  map = undefined
})

const zoomIn = () => map?.zoomIn()
const zoomOut = () => map?.zoomOut()
const showLegend = computed(() => props.colorTrailByTime && ((show.trail && props.trail.length > 1) || (show.stays && props.stays.length > 0)))
</script>

<template>
  <div class="mapview" :style="{ height: `${height}px` }">
    <ClientOnly>
      <div ref="el" class="canvas" />

      <div class="ctl views" role="group" aria-label="Map view">
        <button
          v-for="v in VIEWS" :key="v.id" type="button" :class="{ 'is-on': view === v.id }" :aria-pressed="view === v.id" @click="pick(v.id)"
        >
          {{ v.label }}
        </button>
      </div>

      <div class="mv-side">
        <div class="ctl zoom">
          <button type="button" aria-label="Zoom in" @click="zoomIn"><Plus :size="16" aria-hidden="true" /></button>
          <button type="button" aria-label="Zoom out" @click="zoomOut"><Minus :size="16" aria-hidden="true" /></button>
        </div>
        <NuxtLink v-if="enlargeTo" class="ctl enlarge" :to="enlargeTo"><Maximize2 :size="14" aria-hidden="true" /> Enlarge</NuxtLink>
        <details class="ctl layers">
          <summary>Layers</summary>
          <label><UiCheckbox v-model="show.trail" /> Trail</label>
          <label><UiCheckbox v-model="show.stays" /> Stays</label>
          <label><UiCheckbox v-model="show.photos" /> Photos</label>
          <label><UiCheckbox v-model="show.pois" :disabled="view === 'satellite'" /> Places of interest</label>
        </details>
      </div>

      <ul v-if="showLegend" class="ctl mv-legend" aria-label="Trail and places coloured by time of day">
        <li v-for="p in TRAIL_PERIODS" :key="p.label"><i :style="{ background: p.color }" aria-hidden="true" />{{ p.label }}</li>
      </ul>

      <div v-if="askSatellite" class="ctl notice-box" role="dialog" aria-label="Satellite imagery">
        <p>{{ SATELLITE_NOTICE }}</p>
        <div class="mv-actions">
          <button ref="noticeBtn" type="button" class="primary" @click="acceptSatellite">Use satellite</button>
          <button type="button" @click="askSatellite = false">Cancel</button>
        </div>
      </div>

      <template #fallback><div class="wait" aria-hidden="true" /></template>
    </ClientOnly>
  </div>
</template>

<style scoped>
.mapview { position: relative; width: 100%; min-width: 0; border-radius: 10px; overflow: hidden; background: var(--map-ground); border: 1px solid var(--line); }
.canvas, .wait { position: absolute; inset: 0; }

/* controls: panels over the map, buttons at least 36px (44px on phones) */
.ctl { background: var(--panel); color: var(--text); border: 1px solid var(--line2); border-radius: 8px; box-shadow: 0 2px 8px rgb(0 0 0 / 22%); font-size: 12.5px; }
.ctl button, .enlarge, .layers summary, .layers label { min-height: 36px; }
.ctl button { background: transparent; color: var(--text); border: 0; border-radius: 0; padding: 0 12px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
.ctl button:hover, .enlarge:hover, .layers summary:hover { background: var(--hover); }
.ctl button.is-on { background: var(--brand); color: var(--brand-text); }
.ctl button.primary { background: var(--brand); color: var(--brand-text); border-radius: 6px; }

.views { position: absolute; top: 10px; left: 10px; display: flex; overflow-x: auto; max-width: calc(100% - 76px); }
.views button + button { border-left: 1px solid var(--line); }
.mv-side { position: absolute; top: 10px; right: 10px; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
.zoom { display: flex; flex-direction: column; overflow: hidden; }
.zoom button { width: 36px; padding: 0; }
.zoom button + button { border-top: 1px solid var(--line); }
.enlarge { display: inline-flex; align-items: center; gap: 6px; padding: 0 12px; text-decoration: none; }
.layers { overflow: hidden; }
.layers summary { display: flex; align-items: center; padding: 0 12px; cursor: pointer; list-style: none; }
.layers summary::-webkit-details-marker { display: none; }
.layers[open] summary { border-bottom: 1px solid var(--line); }
.layers label { display: flex; align-items: center; gap: 8px; margin: 0; padding: 0 12px; cursor: pointer; white-space: nowrap; }

.mv-legend { position: absolute; left: 10px; bottom: 26px; margin: 0; padding: 6px 10px; list-style: none; display: grid; gap: 3px; }
.mv-legend li { display: flex; align-items: center; gap: 8px; }
.mv-legend i { width: 18px; height: 4px; border-radius: 2px; flex: none; }

.notice-box { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(340px, calc(100% - 24px)); padding: 14px; z-index: 2; }
.notice-box p { margin: 0 0 12px; font-size: 13px; }
.notice-box .mv-actions { margin: 0; justify-content: flex-end; }
.notice-box button { border: 1px solid var(--line2); }
.notice-box button.primary { border-color: var(--brand); }

/* photo pins are created by maplibre outside this component's template, so reach them with :deep.
   No `position` here: maplibre's own `position: absolute` must win, or each pin is pushed along by the
   ones before it and seems to slide across the map while zooming. */
.mapview :deep(.pin) { width: 40px; height: 40px; padding: 0; border: 2px solid #ffffff; border-radius: 8px; background: var(--c-photo); box-shadow: 0 1px 6px rgb(0 0 0 / 40%); cursor: pointer; overflow: visible; }
.mapview :deep(.pin img) { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: 6px; }
.mapview :deep(.pin .n) { position: absolute; right: -8px; top: -8px; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 10px; background: var(--c-photo); color: #ffffff; font-size: 11px; font-weight: 600; line-height: 20px; text-align: center; border: 2px solid #ffffff; box-sizing: content-box; }
.mapview :deep(.maplibregl-ctrl-attrib) { font-size: 11px; }

@media (max-width: 859.98px) {
  .ctl button, .enlarge, .layers summary, .layers label { min-height: 44px; }
  .zoom button { width: 44px; }
  /* the picker takes the whole top row; the other controls sit below it */
  .views { right: 10px; max-width: none; }
  .views button { flex: 1; padding: 0 6px; }
  .mv-side { top: 64px; max-height: calc(100% - 74px); overflow-y: auto; }
  .mapview :deep(.pin) { width: 44px; height: 44px; }
}
</style>
