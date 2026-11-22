<script setup lang="ts">
import { withRange } from '~/utils/range'
import { codingPhrase, codingQuery } from '~/utils/coding'
import type { EChartsOption } from 'echarts'
import type { CodingDay, CodingOverview } from '~~/shared/types/coding'
import { CODING_PAGES } from '~/utils/coding'
import { CODING_FIRST_DAY } from '~~/shared/ranges'

// Coding overview (spec §8.3): everything on WakaTime's dashboard, from the history kept on the server.
// The range lives in the address (?range=today|7d|30d|year|all or ?from&to; else the saved one, else 7 days),
// shared with the project pages.
useHead({ title: 'Coding' })
const route = useRoute()
const { axis, css } = useChartTheme()
const { rank } = useSlotColors()

const { range, key: rangeK, presets, set: setRange } = usePageRange('coding')
const phrase = computed(() => codingPhrase(range.value))
const isAll = computed(() => 'preset' in range.value && range.value.preset === 'all')
// Project links carry this range, so a project opens on the same days.
const projectQuery = computed(() => withRange({}, range.value))
const today = todayLocal()
const opts = { server: false, lazy: true } as const

const { data: ovRaw, error: ovError } = useAsyncData(
  () => `coding-ov-${rangeK.value}`,
  () => $fetch<CodingOverview>('/api/coding/overview', { query: codingQuery(range.value) }).then(o => ({ ...o, key: rangeK.value })),
  opts,
)
// A result for another range is never shown under this one while the new one loads.
const ov = computed(() => (ovRaw.value?.key === rangeK.value ? ovRaw.value : null))
const ovFailed = computed(() => !!ovError.value && !ov.value)
const { data: day, error: dayError } = useFetch<CodingDay>('/api/coding/day', { query: { date: today }, ...opts })

const headDelta = computed(() => (ov.value && !isAll.value ? delta(ov.value.totalSec, ov.value.prevTotalSec, 'more') : undefined))
const minis = computed(() => {
  const o = ov.value
  if (!o) return []
  return [
    // Today's own figure, so a range that ends before today doesn't read 0 here.
    { label: 'Today', val: fmtSec(day.value?.totalSec ?? o.todaySec), note: fmtShortDate(today).split(' ')[0] },
    { label: 'Daily average', val: fmtSec(o.dailyAvgSec), note: `over ${o.projectsByDay.length} ${o.projectsByDay.length === 1 ? 'day' : 'days'}` },
    { label: 'Most active', val: o.mostActive ? fmtSec(o.mostActive.seconds) : '–', note: o.mostActive ? fmtShortDate(o.mostActive.date) : 'no coding yet' },
  ]
})

const catMax = computed(() => Math.max(1, ...(ov.value?.categories ?? []).map(c => c.seconds)))
const modelItems = computed(() => (ov.value?.models ?? []).map(m => ({ name: m.name, seconds: m.cost })))
const donuts = computed(() => {
  const o = ov.value
  if (!o) return []
  return [
    { title: 'AI models', note: 'by cost', items: modelItems.value, unit: 'usd' as const },
    { title: 'Editors', items: o.editors },
    { title: 'Languages', items: o.languages, pie: true, slots: o.colors.languages },
    { title: 'Operating systems', items: o.os },
    { title: 'Machines', items: o.machines },
  ]
})

// Average time per weekday over the range's days.
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const weekdayOption = computed<EChartsOption>(() => ({
  grid: { left: 40, right: 12, top: 12, bottom: 28 },
  tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps: unknown) => {
    const p = (ps as { name: string; value: number }[])[0]!
    return `${p.name}<br><b>${fmtMinutes(p.value * 60)}</b> on average`
  } },
  xAxis: { type: 'category', data: WEEK, ...axis(), splitLine: { show: false } },
  yAxis: { type: 'value', ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: number) => `${v} h` } },
  series: [{ type: 'bar', barMaxWidth: 28, itemStyle: { color: css('--c-coding'), borderRadius: [3, 3, 0, 0] }, data: (ov.value?.weekdays ?? []).map(s => s / 3600) }],
}))
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <h1><i class="dot" style="background: var(--c-coding)" aria-hidden="true" />Coding</h1>
        <p>From WakaTime · history kept on your server since 28 January 2026</p>
      </div>
      <div class="tools">
        <NavTabs :tabs="CODING_PAGES" current="overview" aria-label="Coding pages" />
        <RangePicker :model-value="range" :presets="presets" :all-from="CODING_FIRST_DAY" @update:model-value="setRange" />
      </div>
    </div>
    <SourceWarning :sources="['wakatime']" />

    <p v-if="ovFailed" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load coding for this range. Try refreshing the page.</p>
    <template v-else>
      <UiCard role="region" aria-label="Activity overview" class="headline rounded-[10px] p-(--pad) shadow-none">
        <div class="total">
          <span class="big">{{ ov ? fmtSec(ov.totalSec) : '…' }}</span>
          <span class="muted">{{ phrase }}</span>
          <DeltaChip v-if="headDelta" :text="headDelta.text" :cls="headDelta.cls" />
          <span v-if="headDelta" class="muted small">against the {{ ov!.projectsByDay.length }} days before</span>
        </div>
        <div class="minis">
          <div v-for="m in minis" :key="m.label" class="mini"><span class="lbl">{{ m.label }}</span><span class="val">{{ m.val }}</span><span class="nt">{{ m.note }}</span></div>
        </div>
      </UiCard>

      <LoadState :ready="!!ov" :failed="false" what="coding">
        <div v-if="ov" class="grid">
          <CodingAiCard class="s12" :ai="ov.ai" />

          <Card class="s8" title="Projects" color="var(--c-coding)" sub="Hours per day, stacked">
            <EmptyState v-if="!ov.totalSec" title="No coding in this range" text="Time appears here once WakaTime records some." />
            <CodingProjectsArea v-else :days="ov.projectsByDay" :colors="ov.colors.projects" />
          </Card>
          <Card class="s4" title="Categories" :more="phrase">
            <p v-if="!ov.categories.length" class="m-0 text-[13px] text-muted-foreground">No categories in this range.</p>
            <div v-else class="rows">
              <BarRow v-for="(c, i) in ov.categories.slice(0, 8)" :key="c.name" :name="c.name" :value="fmtSec(c.seconds)" :pct="(c.seconds / catMax) * 100" :color="rank(i)" />
            </div>
          </Card>

          <Card class="s6" :title="day ? `${fmtSec(day.totalSec)} today, by project` : 'Today, by project'" more="00:00 – 24:00">
            <LoadState :ready="!!day" :failed="!!dayError && !day" what="today's coding">
              <p v-if="day && !day.projects.length" class="m-0 text-[13px] text-muted-foreground">No coding yet today.</p>
              <CodingTimelineRows v-else-if="day" :rows="day.projects" />
            </LoadState>
          </Card>
          <Card class="s6" :title="day ? `${fmtSec(day.totalSec)} today, by language` : 'Today, by language'" more="00:00 – 24:00">
            <LoadState :ready="!!day" :failed="!!dayError && !day" what="today's coding">
              <p v-if="day && day.languages === null" class="m-0 text-[13px] text-muted-foreground">Arrives after the next sync.</p>
              <p v-else-if="day && !day.languages!.length" class="m-0 text-[13px] text-muted-foreground">No coding yet today.</p>
              <CodingTimelineRows v-else-if="day" :rows="day.languages!" />
            </LoadState>
          </Card>

          <Card v-for="d in donuts" :key="d.title" class="s4 donut-card" :title="d.title" :more="d.note ?? phrase">
            <CodingDonut :items="d.items" :pie="d.pie" :slots="d.slots" :unit="d.unit" />
          </Card>

          <Card class="s4" title="Today against your average" sub="Not tied to the range · today against your 7-day average">
            <LoadState :ready="!!day" :failed="!!dayError && !day" what="today's coding">
              <CodingTodayGauge v-if="day" :today-sec="day.totalSec" :avg-sec="day.avg7Sec" :most-active="ov.mostActive" />
            </LoadState>
          </Card>

          <Card class="s6" title="AI against you, by day" sub="Lines added and removed">
            <CodingAiByDay :days="ov.aiByDay" />
          </Card>
          <Card class="s6" title="Weekdays" sub="Average per weekday" :more="phrase">
            <Echart :option="weekdayOption" :height="220" />
          </Card>

          <UiCard role="region" aria-label="Projects" class="s12 projects gap-3.5 rounded-[10px] p-(--pad) shadow-none">
            <div class="flex items-center justify-between gap-2"><h2 class="m-0 text-[15px] font-semibold">Projects</h2><span class="text-[13px] text-muted-foreground">{{ ov.projects.length }} {{ ov.projects.length === 1 ? 'project' : 'projects' }} {{ phrase }} · open one for files and branches</span></div>
            <p v-if="!ov.projects.length" class="m-0 text-[13px] text-muted-foreground">No projects in this range.</p>
            <div v-else class="pgrid">
              <CodingProjectCard v-for="p in ov.projects" :key="p.name" :project="p" :slot="ov.colors.projects[p.name] ?? null" :query="projectQuery" />
            </div>
          </UiCard>
        </div>
      </LoadState>
    </template>
  </div>
</template>

<style scoped>
h1 { display: flex; align-items: center; gap: 10px; }
.dot { width: 10px; height: 10px; border-radius: 3px; flex: none; }
.tools { display: flex; gap: 8px; flex-wrap: wrap; }
.headline { flex-direction: row; align-items: center; justify-content: space-between; gap: 20px; flex-wrap: wrap; }
.total { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.big { font-size: 34px; font-weight: 600; letter-spacing: -0.02em; }
.muted { color: var(--text-muted); }
.small { font-size: 12px; }
.minis { display: flex; gap: 10px; flex-wrap: wrap; }
.mini { display: flex; flex-direction: column; gap: 1px; background: var(--panel2); border-radius: 8px; padding: 8px 12px; min-width: 130px; }
.mini .lbl { color: var(--text-muted); font-size: 11.5px; }
.mini .val { font-size: 17px; font-weight: 600; }
.mini .nt { color: var(--text-muted); font-size: 11.5px; }
.rows { display: flex; flex-direction: column; gap: 10px; }
.projects { display: flex; flex-direction: column; gap: 10px; }
.pgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
@media (max-width: 859.98px) {
  .mini { flex: 1; min-width: 0; }
  .big { font-size: 28px; }
}
</style>
