<script setup lang="ts">
// Habits and health (spec §8.10): all stage 2. Empty states, then a faded preview of the finished page.
useHead({ title: 'Habits' })
const STEPS = [40, 65, 52, 80, 30, 95, 70, 45, 60, 85, 50, 72, 38, 68]
const habit = (name: string, color: string, rate: number) => ({
  name, color, days: Array.from({ length: 60 }, (_, i) => ((i * 7 + rate * 3) % 10) < rate),
})
const HABITS = [habit('Water 2 l', 'var(--c-water)', 6), habit('8,000 steps', 'var(--c-water)', 5), habit('Read 20 min', 'var(--c-read)', 4), habit('Under 1 h doom', 'var(--c-doom)', 7)]
const PLANTS = [['Monstera', 'every 7 days', '3 days ago'], ['Snake plant', 'every 14 days', '16 days ago'], ['Basil', 'every 2 days', 'today']]
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <h1><i class="dot" style="background: var(--c-water)" aria-hidden="true" />Habits and health</h1>
        <p>Water, plants, steps and health come with the phone and Mac apps in stage 2</p>
      </div>
    </div>

    <div class="empties">
      <EmptyState title="Water" text="Tap +1 glass on any widget, or here. Glass size is 250 ml unless you change it." stage2 />
      <EmptyState title="Plants" text="One tap marks all plants watered, or pick single plants in the app." stage2 />
      <EmptyState title="Steps" text="Both phones count, but each minute is counted once, so carrying two phones never doubles it." stage2 />
      <EmptyState title="Heart and body" text="Resting heart rate, HRV, active energy and weight from Apple Health and Health Connect." stage2 />
    </div>

    <p class="lead">Below: how the page looks once data arrives. Faded, because none of it is real yet.</p>

    <div class="grid preview" aria-hidden="true" inert>
      <Card class="s4" title="Water today" more="5 of 8 glasses">
        <div class="glasses"><i v-for="g in 8" :key="g" :class="{ on: g <= 5 }" /></div>
        <div class="row"><UiButton as="span" variant="outline" size="sm">+ 1 glass</UiButton><UiButton as="span" variant="outline" size="sm">Undo</UiButton></div>
        <small>Last glass 15:40 · 1.25 l so far</small>
      </Card>
      <Card class="s4" title="Steps" more="6,840 today">
        <div class="bars"><i v-for="(v, i) in STEPS" :key="i" :style="{ height: `${v}%` }" /></div>
        <small>Average 7,200 · iPhone 62% · Android 38%</small>
      </Card>
      <Card class="s4" title="Plants" more="Water all">
        <ul class="plants">
          <li v-for="p in PLANTS" :key="p[0]"><span><b>{{ p[0] }}</b><small>{{ p[1] }} · {{ p[2] }}</small></span><UiButton as="span" variant="outline" size="sm">Watered</UiButton></li>
        </ul>
      </Card>
      <Card class="s12" title="Habit calendar" sub="Each square is a day you hit the goal">
        <div v-for="h in HABITS" :key="h.name" class="hab">
          <span class="hn">{{ h.name }}</span>
          <span class="sq"><i v-for="(on, i) in h.days" :key="i" :style="{ background: on ? h.color : 'var(--panel2)' }" /></span>
        </div>
      </Card>
    </div>
  </div>
</template>

<style scoped>
h1 { display: flex; align-items: center; gap: 10px; }
.dot { width: 10px; height: 10px; border-radius: 3px; flex: none; }
.empties { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.lead { margin: 4px 0 0; color: var(--text-muted); }
.preview { opacity: 0.45; pointer-events: none; user-select: none; }
.glasses { display: flex; gap: 6px; }
.glasses i { width: 22px; height: 30px; border: 2px solid var(--c-water); border-radius: 3px 3px 6px 6px; }
.glasses i.on { background: var(--c-water); }
.row { display: flex; gap: 8px; }
small { color: var(--text-muted); font-size: 12px; }
.bars { display: flex; gap: 4px; align-items: flex-end; height: 90px; }
.bars i { flex: 1; background: var(--c-water); border-radius: 2px 2px 0 0; }
.plants { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.plants li { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.plants li > span:first-child { display: flex; flex-direction: column; }
.hab { display: grid; grid-template-columns: 120px minmax(0, 1fr); gap: 10px; align-items: center; }
.hn { font-size: 12.5px; }
.sq { display: flex; gap: 3px; flex-wrap: wrap; }
.sq i { width: 11px; height: 11px; border-radius: 2px; }
@media (max-width: 1100px) { .empties { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 859.98px) { .empties { grid-template-columns: 1fr; } .hab { grid-template-columns: 1fr; } }
</style>
