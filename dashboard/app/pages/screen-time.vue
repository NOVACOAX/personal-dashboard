<script setup lang="ts">
import { withKey } from '~/utils/range'
import type { AppRow, DayHeatCell, DoomRow, HeatCell, ScreenDevice, ScreenSummary, SiteRow } from '~~/shared/types/screentime'
import { heatMode } from '~/utils/screenHeat'

// Screen time (spec §8.9): Mac and iPhone apps, Chrome websites, the TV, and doom-scrolling across all of them.
useHead({ title: 'Screen time' })
const route = useRoute()
const router = useRouter()

const DEVICES: { id: ScreenDevice; label: string }[] = [{ id: 'all', label: 'All devices' }, { id: 'mac', label: 'Mac' }, { id: 'iphone', label: 'iPhone' }, { id: 'tv', label: 'TV' }]
// Android is shown but not pickable until the phone app exists.
const DEVICE_OPTIONS = [...DEVICES, { id: 'android', label: 'Android', disabled: true, title: 'Arrives with the Android phone app (stage 2)', tag: 'Stage 2' }]
const device = computed<ScreenDevice>(() => (DEVICES.some(d => d.id === route.query.device) ? route.query.device as ScreenDevice : 'all'))
const { range, dates, phrase, key: rangeK, presets, set: setRange } = usePageRange('screentime')
function setDevice(v: string) { void router.push({ path: '/screen-time', query: withKey(route.query, 'device', v, 'all') }) }

const opts = { server: false, lazy: true } as const
const key = computed(() => `${rangeK.value}-${device.value}`)
function load<T>(name: string, url: string, withDevice = false) {
  const { data, error } = useAsyncData(() => `screen-${name}-${key.value}`,
    () => $fetch<T>(url, { query: { from: dates.value.from, to: dates.value.to, ...(withDevice ? { device: device.value } : {}) } }).then(v => ({ v, k: key.value })), opts)
  const value = computed(() => (data.value?.k === key.value ? data.value.v : null))
  return { value, failed: computed(() => !!error.value && !value.value) }
}
const summary = load<ScreenSummary>('summary', '/api/screentime/summary', true)
const doom = load<DoomRow[]>('doom', '/api/screentime/doom')
const apps = load<AppRow[]>('apps', '/api/screentime/apps', true)
const sites = load<SiteRow[]>('sites', '/api/screentime/sites')
// Up to a month: hours of the week. Longer: one cell per day in week columns, like Coding's heatmap.
const mode = computed(() => heatMode(dates.value.from, dates.value.to))
const heat = load<HeatCell[]>('heat', '/api/screentime/heat')
const { data: dayHeatRaw, error: dayHeatError } = useAsyncData(() => `screen-dayheat-${key.value}`,
  () => (mode.value === 'weeks'
    ? $fetch<DayHeatCell[]>('/api/screentime/heat', { query: { from: dates.value.from, to: dates.value.to, by: 'day' } })
    : Promise.resolve([] as DayHeatCell[])).then(v => ({ v, k: key.value })), opts)
const dayHeat = computed(() => (dayHeatRaw.value?.k === key.value ? dayHeatRaw.value.v : null))
// Same rule as the hour heat: red when doom-scrolling is a large share of the day.
const doomDay = (d: DayHeatCell) => (d.minutes > 0 && d.doomMinutes / d.minutes > 0.3 ? '--c-doom' : null)
const dayTip = (d: DayHeatCell) => (d.doomMinutes ? `${fmtMinutes(d.doomMinutes)} doom-scrolling (${Math.round((d.doomMinutes / Math.max(d.minutes, 1)) * 100)}%)` : '')
const s = summary.value

const yesterday = shiftDate(todayLocal(), -1)
const iphoneNote = computed(() => {
  const d = s.value?.iphoneSyncedTo
  if (!d) return 'nothing synced yet'
  return d >= todayLocal() ? 'up to today' : d === yesterday ? 'up to yesterday' : `up to ${fmtDayMonth(d)}`
})
const perDay = (min: number) => `${fmtMinutes(min / dates.value.days)} a day`
const tiles = computed(() => {
  const x = s.value
  if (!x) return []
  const t = x.tiles
  return [
    { label: 'Screen time', color: 'var(--c-screen)', value: fmtMinutes(t.total.value), delta: delta(t.total.value, t.total.previous, 'less'), note: perDay(t.total.value) },
    { label: 'Mac', color: 'var(--c-screen)', value: fmtMinutes(t.mac.value), delta: delta(t.mac.value, t.mac.previous, 'less'), note: 'apps' },
    { label: 'iPhone', color: 'var(--c-screen)', value: fmtMinutes(t.iphone.value), delta: delta(t.iphone.value, t.iphone.previous, 'less'), note: iphoneNote.value },
    { label: 'Doom-scrolling', color: 'var(--c-doom)', value: fmtMinutes(t.doom.value.minutes), delta: delta(t.doom.value.minutes, t.doom.previous.minutes, 'less'), note: `iPhone ${fmtMinutes(t.doom.value.appMin)} · Mac web ${fmtMinutes(t.doom.value.webMin)}` },
    { label: 'YouTube', color: 'var(--c-doom)', value: fmtMinutes(t.youtube.value), delta: delta(t.youtube.value, t.youtube.previous, 'less'), note: 'app + youtube.com' },
    { label: 'Websites', color: 'var(--c-web)', value: fmtMinutes(t.web.value), delta: delta(t.web.value, t.web.previous, 'neutral'), note: sites.value.value ? `${sites.value.value.length}${sites.value.value.length >= 40 ? '+' : ''} sites` : 'in Chrome on the Mac' },
  ]
})
const deviceMax = computed(() => Math.max(1, ...(s.value?.devices ?? []).map(d => d.minutes)))
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <h1><i class="dot" style="background: var(--c-screen)" aria-hidden="true" />Screen time</h1>
        <p>Apps on the Mac and iPhone, websites in Chrome, and the TV · {{ comparedPhrase(dates.days) }}</p>
      </div>
      <div class="tools">
        <Segmented :model-value="device" :options="DEVICE_OPTIONS" aria-label="Device" @update:model-value="setDevice($event as string)" />
        <RangePicker :model-value="range" :presets="presets" @update:model-value="setRange" />
      </div>
    </div>
    <SourceWarning :sources="{ 'screentime-app-names': 'App names' }" />

    <p v-if="summary.failed.value" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load screen time for this range. Try refreshing the page.</p>
    <section v-else class="tiles" aria-label="Summary">
      <template v-if="s">
        <StatTile v-for="t in tiles" :key="t.label" :label="t.label" :color="t.color" :value="t.value" :delta="t.delta" :note="t.note" />
      </template>
      <template v-else>
        <UiSkeleton v-for="i in 6" :key="i" class="h-[104px] rounded-[10px] bg-muted-foreground/10" />
      </template>
    </section>

    <div class="grid">
      <Card class="s6" title="Doom-scrolling" color="var(--c-doom)" more="Edit the list of apps and sites" to="/settings#doom" sub="Each app counts on every device: the iPhone app and the website in Chrome on the Mac add up.">
        <LoadState :ready="!!doom.value.value" :failed="doom.failed.value" what="doom-scrolling">
          <ScreenDoomByApp :rows="doom.value.value ?? []" />
        </LoadState>
      </Card>
      <Card class="s6" title="Doom-scrolling per day" :more="s ? `line = your ${fmtMinutes(s.limitMin)} limit` : undefined">
        <LoadState :ready="!!s" :failed="false" what="doom-scrolling per day">
          <ScreenDoomPerDay v-if="s" :days="s.doomPerDay" :limit-min="s.limitMin" />
        </LoadState>
      </Card>

      <Card class="s4" title="By device" :more="phrase">
        <LoadState :ready="!!s" :failed="false" what="devices">
          <div class="rows">
            <BarRow
              v-for="d in s?.devices ?? []" :key="d.key" :name="d.label" :value="fmtMinutes(d.minutes)" :pct="(d.minutes / deviceMax) * 100"
              :sub="d.key === 'iphone' ? iphoneNote : d.key === 'web' ? 'inside Mac time' : d.key === 'tv' ? (s?.tvFromApps ? 'apps on the TV' : 'Jellyfin on the TV') : perDay(d.minutes)"
              :color="d.key === 'web' ? 'var(--c-web)' : 'var(--c-screen)'"
            />
            <EmptyState title="Android" text="With the phone app." stage2 />
          </div>
          <p class="note">iPhone time reaches the Mac in batches, so the last day or two may still grow.</p>
        </LoadState>
      </Card>
      <Card v-if="mode === 'weeks'" class="s8" title="When you use screens" sub="Minutes per day · red = mostly doom-scrolling">
        <LoadState :ready="!!dayHeat" :failed="!!dayHeatError && !dayHeat" what="the days">
          <CodingYearHeat :days="dayHeat ?? []" :value="d => d.minutes" :format="v => fmtMinutes(v)" hue="--c-screen" :hue-of="doomDay" :tip="dayTip" />
        </LoadState>
      </Card>
      <Card v-else class="s8" title="When you use screens" sub="Average minutes per hour · red = mostly doom-scrolling">
        <LoadState :ready="!!heat.value.value" :failed="heat.failed.value" what="the week">
          <ScreenWeekHeat :cells="heat.value.value ?? []" />
        </LoadState>
      </Card>

      <Card class="s7" title="Apps" :more="phrase">
        <LoadState :ready="!!apps.value.value" :failed="apps.failed.value" what="apps">
          <ScreenAppsTable :rows="apps.value.value ?? []" />
        </LoadState>
      </Card>
      <Card class="s5" title="Websites" more="Chrome on the Mac · domain only">
        <LoadState :ready="!!sites.value.value" :failed="sites.failed.value" what="websites">
          <ScreenSitesTable :rows="sites.value.value ?? []" />
        </LoadState>
      </Card>
    </div>
  </div>
</template>

<style scoped>
h1 { display: flex; align-items: center; gap: 10px; }
.dot { width: 10px; height: 10px; border-radius: 3px; flex: none; }
.rows { display: flex; flex-direction: column; gap: 10px; }
.note { margin: 0; color: var(--text-muted); font-size: 12px; }
</style>
