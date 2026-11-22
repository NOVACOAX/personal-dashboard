<script setup lang="ts">
import { Coins, DollarSign, Layers, MessageSquare, Sparkles, User } from 'lucide-vue-next'
import type { CodingProjectCard } from '~~/shared/types/coding'

// One project in the grid, linking to its page: colour stripe, time, AI share ring and six figures.
const props = defineProps<{ project: CodingProjectCard; slot: number | null; query: Record<string, string> }>()
const { slot: color } = useSlotColors()
const ring = computed(() => `conic-gradient(var(--c-coding) 0 ${props.project.aiPct}%, var(--line) ${props.project.aiPct}% 100%)`)
const stats = computed(() => [
  { icon: Sparkles, label: 'AI changes', val: compact(props.project.aiChanges) },
  { icon: User, label: 'Your changes', val: compact(props.project.humanChanges) },
  { icon: MessageSquare, label: 'AI prompts', val: compact(props.project.prompts) },
  { icon: Layers, label: 'AI sessions', val: compact(props.project.sessions) },
  { icon: Coins, label: 'Tokens', val: compact(props.project.tokens) },
  { icon: DollarSign, label: 'AI cost', val: usd(props.project.cost) },
])
</script>

<template>
  <NuxtLink class="pcard" :to="projectPath(project.name, query)" :style="{ '--stripe': color(slot) }">
    <div class="top">
      <b class="name" :title="project.name">{{ project.name }}</b>
      <span class="sub">{{ fmtSec(project.seconds) }} · {{ Math.round(project.aiPct) }}% AI · {{ compact(project.aiChanges + project.humanChanges) }} lines</span>
    </div>
    <div class="aibox">
      <div class="ring" :style="{ background: ring }"><span>{{ Math.round(project.aiPct) }}%</span></div>
      <div><div class="ab">AI share</div><div class="as">of {{ compact(project.aiChanges + project.humanChanges) }} changed lines</div></div>
    </div>
    <dl class="stats">
      <div v-for="s in stats" :key="s.label"><dt><component :is="s.icon" :size="13" aria-hidden="true" />{{ s.label }}</dt><dd>{{ s.val }}</dd></div>
    </dl>
  </NuxtLink>
</template>

<style scoped>
.pcard { display: flex; flex-direction: column; gap: 12px; padding: 16px 16px 16px 20px; background: var(--panel); border: 1px solid var(--line); border-radius: 10px; color: var(--text); text-decoration: none; position: relative; overflow: hidden; min-width: 0; }
.pcard::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: var(--stripe); }
.pcard:hover { background: var(--hover); }
.top { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; font-weight: 500; }
.sub { color: var(--text-muted); font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.aibox { display: flex; align-items: center; gap: 10px; }
.ring { width: 44px; height: 44px; border-radius: 50%; position: relative; flex: none; }
.ring::after { content: ''; position: absolute; inset: 5px; border-radius: 50%; background: var(--panel); }
.pcard:hover .ring::after { background: var(--hover); }
.ring span { position: absolute; inset: 0; display: grid; place-items: center; z-index: 1; font-size: 11px; font-weight: 600; }
.ab { font-weight: 600; font-size: 12px; }
.as { color: var(--text-muted); font-size: 11.5px; }
.stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 16px; margin: 0; }
.stats div { display: flex; justify-content: space-between; gap: 6px; font-size: 12.5px; }
.stats dt { color: var(--text-muted); display: inline-flex; align-items: center; gap: 5px; }
.stats dd { margin: 0; font-weight: 500; }
</style>
