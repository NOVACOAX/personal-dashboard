<script setup lang="ts">
// Settings › Places: how location is recorded. Home and hidden places are set on the Places page itself.
</script>

<template>
  <section id="places" class="st-section" aria-labelledby="places-h">
    <h2 id="places-h" class="st-section-h">Places</h2>
    <SettingsPanel id="places-recording" title="Recording" sub="Where the trail and the places you stay come from">
      <div class="st-block">
        <p class="st-help">
          OwnTracks on each phone sends your location (set-up is under Sources › OwnTracks). In OwnTracks, <strong>Significant changes</strong>
          mode is easiest on the battery; <strong>Move</strong> mode gives a detailed trail.
        </p>
        <p class="st-help">
          Places you stay 10 minutes or more are named after the nearest town. Your home, the names of places, and which single visits
          to hide are set on the Places page.
        </p>
        <div class="st-form"><UiButton as-child variant="outline"><NuxtLink to="/places">Open Places</NuxtLink></UiButton></div>
        <p class="st-help">
          Place names: <a href="https://www.geonames.org/" target="_blank" rel="noopener" class="st-link">GeoNames</a> (CC BY 4.0), looked up on this server; your locations never leave it.
        </p>
      </div>
    </SettingsPanel>
  </section>
</template>
