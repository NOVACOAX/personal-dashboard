<script setup lang="ts">
type JobRow = { name: string; lastRun: { finishedAt: string | null; ok: boolean | null } | null }

const route = useRoute()
const { collapsed, toggle } = useSidebar()

// Sync health comes from the existing jobs endpoint. Fetched after hydration so a slow or failing call never blocks the page.
const { data: jobs } = useFetch<JobRow[]>('/api/jobs', { server: false, lazy: true, default: () => [] })
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 60_000) })
onBeforeUnmount(() => clearInterval(timer))

const health = computed(() => {
  const list = jobs.value ?? []
  const failing = list.filter(j => j.lastRun?.ok === false).length
  if (failing) return { warn: true, text: `${failing} ${failing === 1 ? 'source' : 'sources'} failing` }
  const times = list.map(j => (j.lastRun?.ok && j.lastRun.finishedAt ? Date.parse(j.lastRun.finishedAt) : 0)).filter(Boolean)
  if (!times.length) return { warn: false, text: list.length ? 'Waiting for the first sync' : 'Checking sync…' }
  const mins = Math.max(0, Math.round((now.value - Math.max(...times)) / 60_000))
  return { warn: false, text: `All sources synced ${mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : `${Math.round(mins / 60)} h ago`}` }
})

const groups = ['main', 'sources', 'settings'] as const
const items = (g: typeof groups[number]) => NAV.filter(n => n.group === g)
</script>

<template>
  <aside class="side" aria-label="Main">
    <div class="side-top">
      <NuxtLink to="/" class="brand" title="Personal Dashboard"><AppLogo :size="26" /><span class="t">Personal Dashboard</span></NuxtLink>
      <button
        class="side-toggle" :aria-label="collapsed ? 'Expand the sidebar' : 'Collapse the sidebar'"
        :aria-expanded="!collapsed" :title="collapsed ? 'Expand the sidebar' : 'Collapse the sidebar'" @click="toggle"
      >
        <ShellNavIcon name="ChevronsLeft" :size="18" />
      </button>
    </div>
    <template v-for="(g, i) in groups" :key="g">
      <div v-if="i > 0" class="nav-sep" />
      <nav class="nav">
        <NuxtLink
          v-for="n in items(g)" :key="n.to" :to="n.to" :class="{ on: isActive(n.to, route.path) }"
          :title="collapsed ? n.label : undefined" :aria-label="collapsed ? n.label : undefined"
          :aria-current="isActive(n.to, route.path) ? 'page' : undefined"
        >
          <span class="ico" :style="n.color ? { color: n.color } : undefined"><ShellNavIcon :name="n.icon" /></span>
          <span class="t">{{ n.label }}</span>
        </NuxtLink>
      </nav>
    </template>
    <div class="side-foot">
      <NuxtLink to="/settings" class="sync" :class="{ warn: health.warn }" :title="health.text">
        <i /><span class="t">{{ health.text }}</span>
      </NuxtLink>
      <ShellFootButtons />
    </div>
  </aside>
</template>

<style scoped>
.ico { display: inline-flex; }
</style>
