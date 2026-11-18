<script setup lang="ts">
// Placeholder until this page is built (stage 1d plans 2 and 3), so the nav never leads to a 404.
useHead({ title: 'Workouts' })
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <h1><i class="dot" style="background: var(--c-workout)" aria-hidden="true" />Workouts</h1>
        <p>Workouts and weigh-ins from openGym</p>
      </div>
    </div>
    <EmptyState title="This page arrives in the next update" text="The data is already being recorded. Today and the Timeline show it in the meantime." />
  </div>
</template>

<style scoped>
h1 { display: flex; align-items: center; gap: 10px; }
.dot { width: 10px; height: 10px; border-radius: 3px; flex: none; }
</style>
