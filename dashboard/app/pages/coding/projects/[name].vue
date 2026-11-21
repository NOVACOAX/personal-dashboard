<script setup lang="ts">
import type { RangePreset } from '~/utils/range'
import { presetOf, presetOptions } from '~/utils/range'
import { codingPhrase } from '~/utils/coding'
import type { EChartsOption } from 'echarts'
import type { CodingProject } from '~~/shared/types/coding'

// One project (spec §8.3 project page): AI card, hours per day, categories, languages, editors,
// files bubbles, time per file and branches. The name in the address is encoded once.
const route = useRoute()
const router = useRouter()
const { axis } = useChartTheme()
const { slot, rank } = useSlotColors()

const name = computed(() => String(route.params.name ?? ''))
const range = computed(() => presetOf(route.query, 'coding'))
const RANGE_OPTIONS = presetOptions('coding')
const phrase = computed(() => codingPhrase({ preset: range.value }))
useHead({ title: () => `${name.value} · Coding` })

const { data: raw, error } = useAsyncData(
  () => `coding-proj-${name.value}-${range.value}`,
  () => $fetch<CodingProject>(`/api/coding/projects/${encodeURIComponent(name.value)}`, { query: { range: range.value } })
    .then(p => ({ ...p, range: range.value })),
  { server: false, lazy: true },
)
const p = computed(() => (raw.value?.range === range.value && raw.value.name === name.value ? raw.value : null))
const notFound = computed(() => (error.value as { statusCode?: number } | null)?.statusCode === 404)

function setRange(r: RangePreset) { void router.push({ path: route.path, query: r === '7d' ? {} : { range: r } }) }

const color = computed(() => slot(p.value?.slot ?? null))
const perDayOption = computed<EChartsOption>(() => ({
  grid: { left: 36, right: 12, top: 12, bottom: 28 },
  tooltip: { trigger: 'axis', formatter: (ps: unknown) => {
    const x = (ps as { dataIndex: number; value: number }[])[0]!
    return `${fmtShortDate(p.value!.perDay[x.dataIndex]!.date)}<br><b>${fmtMinutes(x.value * 60)}</b>`
  } },
  xAxis: { type: 'category', boundaryGap: false, data: (p.value?.perDay ?? []).map(d => fmtShortDate(d.date)), ...axis(), splitLine: { show: false } },
  yAxis: { type: 'value', ...axis(), axisLabel: { ...axis().axisLabel, formatter: (v: number) => `${v} h` } },
  series: [{ type: 'line', smooth: 0.3, smoothMonotone: 'x', symbol: 'none', data: (p.value?.perDay ?? []).map(d => d.seconds / 3600), lineStyle: { color: color.value, width: 2 }, areaStyle: { color: color.value, opacity: 0.3 } }],
}))
const catMax = computed(() => Math.max(1, ...(p.value?.categories ?? []).map(c => c.seconds)))
const fileMax = computed(() => Math.max(1, ...(p.value?.files ?? []).map(f => f.seconds)))
const branchMax = computed(() => Math.max(1, ...(p.value?.branches ?? []).map(b => b.seconds)))
const COLLECTING = 'Files and branches are being collected; they appear after the next sync.'
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <p class="crumb"><NuxtLink :to="range === '7d' ? '/coding' : `/coding?range=${range}`">Coding</NuxtLink> / <span>{{ name }}</span></p>
        <h1><i class="dot" :style="{ background: color }" aria-hidden="true" />{{ name }}</h1>
        <p v-if="p">{{ fmtSec(p.totalSec) }} {{ phrase }}, on all branches</p>
      </div>
      <Segmented :model-value="range" :options="RANGE_OPTIONS" aria-label="Range" @update:model-value="setRange($event as RangePreset)" />
    </div>

    <EmptyState v-if="notFound" title="No coding on this project in this range" :text="`Try a longer range, or go back to Coding.`" />
    <p v-else-if="error && !p" class="m-0 text-[13px] text-destructive" role="alert">Couldn't load this project. Try refreshing the page.</p>
    <LoadState v-else :ready="!!p" :failed="false" what="this project">
      <div v-if="p" class="grid">
        <CodingAiCard class="s12" :ai="p.ai" sub="This project's lines, tokens and cost" />

        <Card class="s6" title="Hours per day" :more="phrase">
          <Echart :option="perDayOption" :height="220" />
        </Card>
        <Card class="s6" title="Categories" :more="phrase">
          <p v-if="!p.categories.length" class="m-0 text-[13px] text-muted-foreground">{{ p.filesSaved ? 'No categories in this range.' : COLLECTING }}</p>
          <div v-else class="rows">
            <BarRow v-for="(c, i) in p.categories" :key="c.name" :name="c.name" :value="fmtSec(c.seconds)" :pct="(c.seconds / catMax) * 100" :color="rank(i)" />
          </div>
        </Card>
        <Card class="s6" title="Languages" :more="phrase">
          <p v-if="!p.languages.length" class="m-0 text-[13px] text-muted-foreground">{{ p.filesSaved ? 'No languages in this range.' : COLLECTING }}</p>
          <CodingDonut v-else :items="p.languages" pie />
        </Card>
        <Card class="s6" title="Editors" :more="phrase">
          <p v-if="!p.editors.length" class="m-0 text-[13px] text-muted-foreground">{{ p.filesSaved ? 'No editors in this range.' : COLLECTING }}</p>
          <CodingDonut v-else :items="p.editors" />
        </Card>

        <Card class="s12" title="Files" sub="Bubble size = time in the file">
          <p v-if="!p.filesSaved" class="m-0 text-[13px] text-muted-foreground">{{ COLLECTING }}</p>
          <p v-else-if="!p.files.length" class="m-0 text-[13px] text-muted-foreground">No files in this range.</p>
          <CodingFileBubbles v-else :files="p.files" :color="color" />
        </Card>
        <Card class="s8" title="Time per file" :more="p.files.length ? `${p.files.length} files` : undefined">
          <p v-if="!p.filesSaved" class="m-0 text-[13px] text-muted-foreground">{{ COLLECTING }}</p>
          <div v-else class="rows files">
            <BarRow v-for="f in p.files.slice(0, 30)" :key="f.path" :name="fileLabel(f.path)" :sub="f.path" :value="fmtSec(f.seconds)" :pct="(f.seconds / fileMax) * 100" :color="color" />
          </div>
        </Card>
        <Card class="s4" title="Branches">
          <p v-if="!p.filesSaved" class="m-0 text-[13px] text-muted-foreground">{{ COLLECTING }}</p>
          <p v-else-if="!p.branches.length" class="m-0 text-[13px] text-muted-foreground">No branches recorded.</p>
          <div v-else class="rows">
            <BarRow v-for="b in p.branches" :key="b.name" :name="b.name" :value="fmtSec(b.seconds)" :pct="(b.seconds / branchMax) * 100" :color="color" />
          </div>
        </Card>
      </div>
    </LoadState>
  </div>
</template>

<style scoped>
h1 { display: flex; align-items: center; gap: 10px; overflow-wrap: anywhere; }
.dot { width: 10px; height: 10px; border-radius: 3px; flex: none; }
.crumb { margin: 0 0 4px; font-size: 12.5px; color: var(--text-muted); }
.crumb a { color: var(--text-muted); }
.rows { display: flex; flex-direction: column; gap: 10px; }
.files :deep(.sub) { display: block; overflow: hidden; text-overflow: ellipsis; }
</style>
