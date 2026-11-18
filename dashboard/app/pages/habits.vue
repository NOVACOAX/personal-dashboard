<script setup lang="ts">
// Placeholder until this page is built (stage 1d plans 2 and 3), so the nav never leads to a 404.
useHead({ title: 'Habits' })
</script>

<template>
  <div class="wrap">
    <div class="head">
      <div>
        <h1><i class="dot" style="background: var(--c-water)" aria-hidden="true" />Habits</h1>
        <p>Water, plants and other habits logged from the phone apps</p>
      </div>
    </div>
    <EmptyState title="This page arrives in the next update" text="Habits are logged from the phone apps, which arrive in stage 2." stage2 />
  </div>
</template>

<style scoped>
h1 { display: flex; align-items: center; gap: 10px; }
.dot { width: 10px; height: 10px; border-radius: 3px; flex: none; }
</style>
