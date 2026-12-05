<script setup lang="ts">
import { NuxtLink } from '#components'

// Person chip on shadcn's Badge: face crop, name and optional photo count. A missing or broken image falls back
// to a letter. With `to` (the person has a profile) the chip is a link that opens it.
const props = defineProps<{ src: string | null; name: string; count?: number; to?: string }>()
const broken = ref(false)
watch(() => props.src, () => { broken.value = false })
// A server-rendered <img> can fail before Vue attaches @error, so check it once after mount too.
const img = ref<HTMLImageElement | null>(null)
onMounted(() => { if (img.value?.complete && img.value.naturalWidth === 0) broken.value = true })
const letter = computed(() => (Array.from(props.name.trim())[0] ?? '?').toUpperCase())
</script>

<template>
  <UiBadge
    :as="to ? NuxtLink : 'span'" :to="to" variant="outline"
    class="gap-1.5 bg-muted py-[3px] pr-2.5 pl-[3px] text-[13px] font-normal" :class="to && 'no-underline hover:bg-accent'"
  >
    <img v-if="src && !broken" ref="img" :src="src" alt="" class="size-6 shrink-0 rounded-full object-cover" loading="lazy" @error="broken = true">
    <b v-else class="grid size-6 shrink-0 place-items-center rounded-full bg-src-screen text-[10.5px] font-semibold text-white" aria-hidden="true">{{ letter }}</b>
    {{ name }}<span v-if="count !== undefined" class="text-muted-foreground">{{ count }}</span>
  </UiBadge>
</template>
