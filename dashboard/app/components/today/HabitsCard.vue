<script setup lang="ts">
// Stage-2 data (spec §10): each says what will appear and where it comes from.
const items = [
  { title: 'Water', text: 'Tap +1 glass on the phone or Mac widget.' },
  { title: 'Plants', text: 'One tap logs "watered".' },
  { title: 'Steps', text: 'Counted once across both phones.' },
  { title: 'Heart and body', text: 'Heart rate and more, from Apple Health and Health Connect.' },
]
</script>

<template>
  <Card title="Habits and health" color="var(--c-water)" more="See all" to="/habits">
    <div class="habits">
      <EmptyState v-for="i in items" :key="i.title" :title="i.title" :text="i.text" stage2 />
    </div>
  </Card>
</template>

<style scoped>
.habits { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
@media (max-width: 1100px) { .habits { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
