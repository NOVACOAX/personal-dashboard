<script setup lang="ts">
// Until the reading pages exist there is no reading data on Today; this is the honest placeholder.
</script>

<template>
  <Card title="Reading" color="var(--c-read)">
    <EmptyState title="No Kavita reading yet" text="Sessions appear once you read in Kavita." />
    <div class="act">
      <button type="button" class="btn" disabled aria-describedby="reading-timer-note">Start reading timer</button>
      <span id="reading-timer-note" class="card-sub">Arrives with the reading pages</span>
    </div>
  </Card>
</template>

<style scoped>
.act { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.act .card-sub { margin: 0; }
.btn:disabled { opacity: .6; cursor: default; }
</style>
