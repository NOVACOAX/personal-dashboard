<script setup lang="ts">
// Phones: every page the tab bar doesn't show, Settings included, in a bottom sheet (shadcn Sheet).
const open = defineModel<boolean>('open', { required: true })
const route = useRoute()
const rest = NAV.filter(n => !TAB_PATHS.includes(n.to))
</script>

<template>
  <UiSheet v-model:open="open">
    <UiSheetContent side="bottom" class="more-sheet max-h-[80vh] gap-0.5 overflow-y-auto rounded-t-[14px] p-3 pb-[calc(16px+env(safe-area-inset-bottom))]">
      <UiSheetHeader class="p-1 pb-2">
        <UiSheetTitle class="text-base">More</UiSheetTitle>
        <UiSheetDescription class="sr-only">Pages not on the tab bar</UiSheetDescription>
      </UiSheetHeader>
      <NuxtLink
        v-for="n in rest" :key="n.to" :to="n.to" class="more-link" :class="{ on: isActive(n.to, route.path) }"
        :aria-current="isActive(n.to, route.path) ? 'page' : undefined" @click="open = false"
      >
        <span :style="n.color ? { color: n.color } : undefined" class="inline-flex"><ShellNavIcon :name="n.icon" /></span>{{ n.label }}
      </NuxtLink>
      <div class="flex flex-col gap-2 p-2.5 text-xs text-muted-foreground"><ShellFootButtons /></div>
    </UiSheetContent>
  </UiSheet>
</template>

<style>
/* not scoped: the sheet is teleported to <body> */
.more-link { display: flex; align-items: center; gap: 12px; padding: 10px; min-height: 44px; border-radius: 8px; color: var(--text); text-decoration: none; }
.more-link:hover { background: var(--hover); }
.more-link.on { background: var(--hover); font-weight: 500; }
</style>
