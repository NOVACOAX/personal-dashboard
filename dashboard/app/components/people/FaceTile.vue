<script setup lang="ts">
// One person as a face (people redesign §1): a rounded-square photo with the name and one line under it, linking to
// the profile. `big` for Lately, `grid` for Everyone, `chip` for a small face beside text. Initials when there's no face.
const props = withDefaults(defineProps<{ person: { id: number; name: string; hasFace: boolean }; size?: 'big' | 'grid' | 'chip'; sub?: string; version?: number }>(), { size: 'grid', sub: '', version: 0 })
const src = computed(() => props.person.hasFace ? `/api/persons/${props.person.id}/face${props.version ? `?v=${props.version}` : ''}` : null)
</script>

<template>
  <NuxtLink :to="`/people/${person.id}`" class="ft" :class="size">
    <span class="face"><ImgTile :src="src" :letter="initialsOf(person.name)" /></span>
    <span v-if="size !== 'chip'" class="name">{{ person.name }}</span>
    <span v-if="size !== 'chip' && sub" class="sub">{{ sub }}</span>
  </NuxtLink>
</template>

<style scoped>
.ft { display: flex; flex-direction: column; gap: 2px; min-width: 0; color: inherit; text-decoration: none; border-radius: 10px; }
.ft:focus-visible { outline: 2px solid var(--c-photo); outline-offset: 3px; }
.face { display: block; aspect-ratio: 1; margin-bottom: 6px; border-radius: 18%; overflow: hidden; transition: transform 0.15s ease; }
.face :deep(.imgtile) { border: 0; border-radius: 0; background: color-mix(in oklab, var(--c-photo) 14%, var(--panel2)); font-size: 22px; }
.face :deep(.imgtile b) { font-size: inherit; }
.ft:hover .face { transform: translateY(-2px); }
.name { font-weight: 500; font-size: 13.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sub { color: var(--text-muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.big .name { font-size: 15px; font-weight: 600; }
.big .face :deep(.imgtile) { font-size: 30px; }
.chip { flex-direction: row; width: 40px; flex: none; }
.chip .face { width: 40px; margin: 0; border-radius: 30%; }
.chip .face :deep(.imgtile) { font-size: 14px; }
@media (prefers-reduced-motion: reduce) { .face { transition: none; } .ft:hover .face { transform: none; } }
</style>
