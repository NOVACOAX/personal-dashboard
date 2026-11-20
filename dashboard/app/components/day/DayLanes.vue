<script setup lang="ts">
import { graphic } from 'echarts/core'
import type { ECElementEvent, EChartsOption } from 'echarts'
import type { DayView, LaneKey } from '~~/shared/types/insights'
import { blockColor, laneRows, minuteOfDay, type LaneBlock, type LaneRow, type LaneSelect } from '~/utils/lanes'

// One row per source, drawn as an ECharts custom series (chart-gallery.html "Your day"): blocks for time spans,
// small dots for pins (photos, weigh-ins), a now-line when the day is today. The stays row ("Places") comes first.
// `zoomable` adds drag-to-move and ctrl+scroll / pinch zoom on the hours (the timeline); it opens on 06:00–24:00.
// A click on a block, stay or pin is reported as `select`, with its row key and its place in that row.
const props = defineProps<{ day: DayView; order: LaneKey[]; zoomable?: boolean; selected?: LaneSelect | null }>()
const emit = defineEmits<{ select: [pick: LaneSelect & { block: LaneBlock }] }>()
const { css, axis } = useChartTheme()
const narrow = useNarrow()

type Kind = 'stay' | 'block' | 'pin'
const PLACES = 'Places'
const DAY_START = 6 * 60 // the window a zoomable day opens on, unless something happened earlier
const ROW_H = 28

// Re-read the clock once a minute so the now-line moves.
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => { now.value = Date.now(); timer = setInterval(() => { now.value = Date.now() }, 60_000) })
onBeforeUnmount(() => clearInterval(timer))

const rows = computed<LaneRow[]>(() => {
  const stays: LaneBlock[] = props.day.stays
    .map(s => ({ start: minuteOfDay(s.start, props.day.date), end: minuteOfDay(s.end, props.day.date), label: s.name, ...(s.isHome ? { detail: 'Home' } : {}), doom: false, pin: false, stayId: s.id }))
    .filter(s => s.end > s.start)
  const places: LaneRow[] = stays.length ? [{ key: 'places', label: PLACES, color: 'var(--c-place)', blocks: stays }] : []
  return [...places, ...laneRows(props.day, props.order)]
})

const nowMinute = computed(() => {
  const at = new Date(now.value)
  return todayLocal(at) === props.day.date ? minuteOfDay(at.toISOString(), props.day.date) : null
})

const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c]!)

// Tooltip text for one entry: what it is, when, how long, and the detail. Calendar titles and place names come from outside, so escape them.
function tip(v: (string | number)[]): string {
  const [, start, end, label, row, detail, doom, kind] = v as [number, number, number, string, string, string, number, Kind]
  const when = kind === 'pin' ? clock(start) : `${clock(start)}–${clock(end)}`
  const head = `<b>${when} · ${esc(row)}${doom ? ' · doom-scrolling' : ''}</b>`
  const line = kind === 'pin' ? esc(label) : `${esc(label)} · ${fmtMinutes(end - start)}`
  return `${head}<br>${line}${detail ? `<br>${esc(detail)}` : ''}`
}

// ---- zoom ----
// The window lives outside the option on purpose: <Echart> re-applies the option whenever it changes (the clock, the
// theme), and a zoom the user made must survive that. Events only record it; the next rebuild reads it back.
let zoomWindow: { start: number; end: number } | null = null
const zoomed = ref(false)
const resetKey = ref(0)

/** Percent of the day the window opens on: 06:00 to midnight, or from the hour of the first entry when something happened earlier. */
const defaultWindow = computed(() => {
  const first = Math.min(...rows.value.flatMap(r => r.blocks.map(b => b.start)), DAY_START)
  return { start: (Math.floor(first / 60) * 60 / 1440) * 100, end: 100 }
})
const isDefault = (w: { start: number; end: number }) => Math.abs(w.start - defaultWindow.value.start) < 0.01 && Math.abs(w.end - defaultWindow.value.end) < 0.01

function onZoom(p: { start?: number; end?: number; batch?: { start?: number; end?: number }[] }) {
  const z = p.batch?.[0] ?? p
  if (z.start === undefined || z.end === undefined) return
  zoomWindow = { start: z.start, end: z.end }
  zoomed.value = !isDefault(zoomWindow)
}
function resetZoom() {
  zoomWindow = null
  zoomed.value = false
  resetKey.value++
}
watch(() => props.day.date, resetZoom)

function zoomOption() {
  void resetKey.value
  const w = zoomWindow ?? defaultWindow.value
  return {
    type: 'inside' as const, xAxisIndex: 0, start: w.start, end: w.end, filterMode: 'none' as const,
    // Wheel zoom only with ctrl (a trackpad pinch counts), so scrolling the page over the chart still scrolls.
    // On a phone a drag scrolls the page; pinching zooms.
    zoomOnMouseWheel: 'ctrl' as const, moveOnMouseMove: !narrow.value, moveOnMouseWheel: false, preventDefaultMouseMove: !narrow.value,
  }
}

const resolve = (c: string) => (c.startsWith('var(') ? css(c.slice(4, -1)) : c)

const option = computed<EChartsOption>(() => {
  const list = rows.value
  const data = list.flatMap((row, i) => row.blocks.map((b, j) => {
    const kind: Kind = row.key === 'places' ? 'stay' : b.pin ? 'pin' : 'block'
    const sel = props.selected?.lane === row.key && props.selected.index === j
    return { value: [i, b.start, b.end, b.label, row.label, b.detail ?? '', b.doom ? 1 : 0, kind, sel ? 1 : 0], itemStyle: { color: resolve(blockColor(row, b)) } }
  }))
  const stayText = '#10130a'
  const panel = css('--panel')
  const text = css('--text')

  // `any` here: ECharts types the custom series' renderItem callbacks loosely.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const renderBlock = (params: any, api: any) => {
    const kind = api.value(7) as Kind
    const a = api.coord([api.value(1), api.value(0)])
    const b = api.coord([api.value(2), api.value(0)])
    const cs = params.coordSys
    const sel = api.value(8) === 1
    if (kind === 'pin') {
      return { type: 'circle', cursor: 'pointer', shape: { cx: a[0], cy: a[1], r: 5.5 }, style: { ...api.style(), stroke: sel ? text : panel, lineWidth: 2 }, emphasis: { style: { stroke: text } } }
    }
    const h = api.size([0, 1])[1] * 0.62
    const rect = graphic.clipRectByRect({ x: a[0], y: a[1] - h / 2, width: Math.max(3, b[0] - a[0]), height: h }, { x: cs.x, y: cs.y, width: cs.width, height: cs.height })
    if (!rect) return null
    const children: object[] = [{ type: 'rect', cursor: 'pointer', shape: { ...rect, r: 3 }, style: sel ? { ...api.style(), stroke: text, lineWidth: 2 } : api.style(), emphasis: { style: { stroke: text, lineWidth: 2 } } }]
    const label = api.value(3) as string
    if (kind === 'stay' && label && rect.width > 56) {
      children.push({ type: 'text', silent: true, style: { text: label, x: rect.x + 6, y: rect.y + rect.height / 2, width: rect.width - 12, overflow: 'truncate', verticalAlign: 'middle', fill: stayText, fontSize: 11, fontFamily: css('--font') } })
    }
    return { type: 'group', children }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const renderNow = (params: any, api: any) => {
    const x = api.coord([api.value(0), 0])[0]
    const cs = params.coordSys
    return { type: 'line', silent: true, shape: { x1: x, y1: cs.y - 4, x2: x, y2: cs.y + cs.height + 4 }, style: { stroke: text, lineWidth: 2, opacity: 0.7 } }
  }

  const series: EChartsOption['series'] = [{ type: 'custom', name: 'Your day', data, encode: { x: [1, 2], y: 0 }, renderItem: renderBlock, tooltip: { formatter: (p: { value: (string | number)[] }) => tip(p.value) } }]
  if (nowMinute.value !== null) {
    series.push({ type: 'custom', name: 'Now', silent: true, z: 10, data: [[nowMinute.value, 0]], encode: { x: 0, y: 1 }, renderItem: renderNow, tooltip: { show: false } })
  }

  return {
    grid: { left: 84, right: 14, top: 8, bottom: 28 },
    tooltip: { trigger: 'item', confine: true },
    xAxis: {
      ...axis(), type: 'value', min: 0, max: 1440, interval: props.zoomable ? 60 : narrow.value ? 360 : 180,
      axisLabel: { color: css('--text-muted'), formatter: (m: number) => clock(m), hideOverlap: true },
    },
    yAxis: {
      ...axis(), type: 'category', data: list.map(r => r.label), inverse: true, splitLine: { show: false },
      splitArea: { show: true, areaStyle: { color: [css('--panel2'), css('--panel')] } },
      axisLabel: { color: css('--text'), width: 72, overflow: 'truncate', margin: 8 },
    },
    series,
    ...(props.zoomable ? { dataZoom: [zoomOption()] } : {}),
  }
})

// Rows and clicks share one order (the flattened blocks), so a click's dataIndex says which entry it was.
const entries = computed(() => rows.value.flatMap(row => row.blocks.map((block, index) => ({ lane: row.key, index, block }))))
function onClick(p: ECElementEvent) {
  if (p.seriesIndex !== 0 || typeof p.dataIndex !== 'number') return
  const e = entries.value[p.dataIndex]
  if (e) emit('select', e)
}

const height = computed(() => Math.max(96, rows.value.length * ROW_H + 40))
const summary = (r: LaneRow) => `${r.label}: ${r.blocks.length} ${r.blocks.length === 1 ? 'entry' : 'entries'}`
</script>

<template>
  <div class="daylanes" role="group" aria-label="Your day, one row per source">
    <EmptyState v-if="!rows.length" title="Nothing recorded on this day" text="Rows appear as soon as a source has something for the day." />
    <template v-else>
      <Echart :option="option" :height="height" @click="onClick" @datazoom="onZoom" />
      <button v-if="zoomable && zoomed" type="button" class="btn reset" @click="resetZoom">Reset zoom</button>
      <ul class="sr">
        <li v-for="r in rows" :key="r.label">{{ summary(r) }}</li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.daylanes { min-width: 0; position: relative; }
.reset { position: absolute; top: 4px; right: 4px; min-height: 30px; padding: 3px 10px; font-size: 12px; }
.sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
</style>
