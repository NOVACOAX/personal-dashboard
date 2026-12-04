<script setup lang="ts">
import type { JobStatus } from '~/utils/diagnose'
import type { SettingsStatus } from '~/utils/settingsSources'

// Settings in seven sections (spec, Phase 4 "Settings redesign"). A section nav sits on the left on wide screens and
// as a scrolling row on phones; the section in view is highlighted. Each source card has the id its pages link to.
const { data: status, refresh: refreshStatus } = await useFetch<SettingsStatus>('/api/settings/status')
const { data: jobs, refresh: refreshJobs } = await useFetch<JobStatus[]>('/api/jobs', { default: () => [] })
const refreshAll = () => Promise.all([refreshStatus(), refreshJobs()])

const now = ref(Date.now())
let tick: ReturnType<typeof setInterval> | undefined
const origin = useRequestURL().origin

const SECTIONS = [
  { id: 'sources', label: 'Sources' },
  { id: 'imports', label: 'Imports' },
  { id: 'devices', label: 'Screen time & devices' },
  { id: 'reminders', label: 'Reminders' },
  { id: 'people', label: 'People' },
  { id: 'places', label: 'Places' },
  { id: 'account', label: 'Account' },
] as const
const current = ref<string>('sources')
const navRow = ref<HTMLElement | null>(null)

// The current section: the last one whose top has passed 30% of the window, or the last one at the very bottom
// (a short section near the end never reaches that line). Worked out on scroll, at most every 60 ms.
let frame: ReturnType<typeof setTimeout> | 0 = 0
// A nav click names its section even when it can't scroll up to that line; scrolling after that takes over again.
let clickedUntil = 0
function choose(id: string) { current.value = id; clickedUntil = Date.now() + 800 }
function pickCurrent() {
  frame = 0
  if (Date.now() < clickedUntil) return
  const line = window.innerHeight * 0.3
  let pick: string = SECTIONS[0].id
  for (const s of SECTIONS) {
    const el = document.getElementById(s.id)
    if (el && el.getBoundingClientRect().top <= line) pick = s.id
  }
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) pick = SECTIONS[SECTIONS.length - 1].id
  current.value = pick
}
const onScroll = () => { if (!frame) frame = setTimeout(pickCurrent, 60) }
onMounted(() => {
  tick = setInterval(() => { now.value = Date.now() }, 60_000)
  window.addEventListener('scroll', onScroll, { passive: true })
  // A link such as /settings#kavita lands on the card once the page has its data.
  const hash = decodeURIComponent(location.hash.slice(1))
  if (hash) nextTick(() => { document.getElementById(hash)?.scrollIntoView({ block: 'start' }); pickCurrent() })
  else pickCurrent()
})
onBeforeUnmount(() => { window.removeEventListener('scroll', onScroll); if (frame) clearTimeout(frame); clearInterval(tick) })

// Keep the highlighted entry in view in the phone's scrolling row.
watch(current, (id) => {
  navRow.value?.querySelector<HTMLElement>(`[data-nav="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
})
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <h1>Settings</h1>
        <p>Sources, imports, devices, people and your account</p>
      </div>
    </div>

    <div class="st-layout">
      <nav ref="navRow" class="st-nav" aria-label="Settings sections">
        <a
          v-for="s in SECTIONS" :key="s.id" :href="`#${s.id}`" :data-nav="s.id"
          :class="['st-nav-link', current === s.id && 'st-nav-on']" :aria-current="current === s.id ? 'true' : undefined"
          @click="choose(s.id)"

        >{{ s.label }}</a>
      </nav>

      <div v-if="status" class="st-body">
        <SettingsSourcesSection :status="status" :jobs="jobs ?? []" :now="now" :origin="origin" @changed="refreshAll" />
        <SettingsImportsSection :jobs="jobs ?? []" :now="now" @changed="refreshAll" />
        <SettingsDevicesSection :status="status" :jobs="jobs ?? []" :now="now" :origin="origin" @changed="refreshAll" />
        <SettingsRemindersSection />
        <SettingsPeopleSection />
        <SettingsPlacesSection />
        <SettingsAccountSection :jobs="jobs ?? []" :now="now" :apps="status.apps" @changed="refreshAll" />
      </div>
      <p v-else class="st-help" role="alert">Couldn't load Settings. Try refreshing the page.</p>
    </div>
  </div>
</template>

<style>
/* Shared by the Settings parts (components/settings/*). Prefixed st- so nothing else picks them up. */
.st-layout { display: grid; grid-template-columns: 13rem minmax(0, 1fr); gap: 32px; align-items: start; }
.st-nav { position: sticky; top: 28px; display: flex; flex-direction: column; gap: 2px; }
.st-nav-link { padding: 8px 12px; border-radius: 7px; color: var(--text-muted); text-decoration: none; font-size: 14px; white-space: nowrap; }
.st-nav-link:hover { background: var(--hover); color: var(--text); }
.st-nav-on { background: var(--hover); color: var(--text); font-weight: 500; }
.st-body { display: flex; flex-direction: column; gap: 40px; min-width: 0; }
.st-section { display: flex; flex-direction: column; gap: var(--gap); min-width: 0; }
.st-body [id] { scroll-margin-top: 24px; }
.st-section-h { margin: 0; font-size: 19px; font-weight: 600; letter-spacing: -0.01em; }
.st-block { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.st-form { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px 12px; min-width: 0; }
.st-field { display: flex; flex-direction: column; gap: 6px; flex: 1 1 14rem; min-width: 0; }
.st-help { margin: 0; font-size: 13px; line-height: 1.55; color: var(--text-muted); overflow-wrap: anywhere; }
:is(.st-help, .st-steps, .st-bullets) code { word-break: normal; overflow-wrap: anywhere; }
.st-result { margin: 0; font-size: 13.5px; }
.st-bad { color: var(--bad); }
.st-link { color: var(--text); text-decoration: underline; text-underline-offset: 3px; }
.st-cmd { display: block; padding: 10px 12px; font-size: 12.5px; line-height: 1.5; word-break: break-all; white-space: pre-wrap; user-select: all; }
.st-steps { margin: 0; padding-left: 1.25rem; list-style: decimal; font-size: 13px; line-height: 1.55; color: var(--text-muted); display: flex; flex-direction: column; gap: 6px; overflow-wrap: anywhere; }
.st-bullets { margin: 4px 0 0; padding-left: 1.1rem; list-style: disc; font-size: 13px; line-height: 1.55; color: var(--text-muted); display: flex; flex-direction: column; gap: 4px; overflow-wrap: anywhere; }
.st-table-wrap { overflow-x: auto; }
.st-wrap { white-space: normal; overflow-wrap: anywhere; }
.st-more-trigger { display: inline-flex; align-items: center; gap: 6px; font: inherit; font-size: 13.5px; color: var(--text); background: none; border: 0; padding: 4px 0; cursor: pointer; }
.st-more-trigger:hover { text-decoration: underline; text-underline-offset: 3px; }
.st-more-chev { transition: transform .15s ease; color: var(--text-muted); }
.st-more-chev-open { transform: rotate(90deg); }
.st-more-body { padding-top: 8px; }
@media (prefers-reduced-motion: reduce) { .st-more-chev { transition: none; } }

@media (max-width: 1023.98px) {
  .st-layout { grid-template-columns: minmax(0, 1fr); gap: 16px; }
  .st-nav {
    flex-direction: row; overflow-x: auto; gap: 4px; top: 0; z-index: 2; background: var(--bg);
    margin-inline: calc(-1 * var(--pad)); padding: 8px var(--pad); border-bottom: 1px solid var(--line);
    scrollbar-width: none;
  }
  .st-nav::-webkit-scrollbar { display: none; }
  .st-nav-link { flex: none; }
  .st-body [id] { scroll-margin-top: 64px; }
}
@media (max-width: 859.98px) {
  /* Below the phone's own top bar. */
  .st-nav { top: 61px; }
  .st-body [id] { scroll-margin-top: 124px; }
}
</style>
