<script lang="ts" setup>
import type { ToasterProps } from "vue-sonner"
import { CircleCheckIcon, InfoIcon, Loader2Icon, OctagonXIcon, TriangleAlertIcon, XIcon } from "lucide-vue-next"
import { cn } from "@/lib/utils"
import { Toaster as Sonner } from "vue-sonner"
import "vue-sonner/style.css"

const props = defineProps<ToasterProps>()
</script>

<template>
  <Sonner
    :class="cn('toaster group', props.class)"
    :style="{
      '--normal-bg': 'var(--popover)',
      '--normal-text': 'var(--popover-foreground)',
      '--normal-border': 'var(--border)',
      '--border-radius': 'var(--radius)',
      // rich colours from the dashboard tokens (inline, so they beat vue-sonner's own light/dark palettes)
      '--success-bg': 'color-mix(in srgb, var(--good) 12%, var(--popover))',
      '--success-border': 'color-mix(in srgb, var(--good) 35%, var(--popover))',
      '--success-text': 'var(--good)',
      '--error-bg': 'color-mix(in srgb, var(--bad) 12%, var(--popover))',
      '--error-border': 'color-mix(in srgb, var(--bad) 35%, var(--popover))',
      '--error-text': 'var(--bad)',
    }"
    v-bind="props"
  >
    <template #success-icon>
      <CircleCheckIcon class="size-4" />
    </template>
    <template #info-icon>
      <InfoIcon class="size-4" />
    </template>
    <template #warning-icon>
      <TriangleAlertIcon class="size-4" />
    </template>
    <template #error-icon>
      <OctagonXIcon class="size-4" />
    </template>
    <template #loading-icon>
      <div>
        <Loader2Icon class="size-4 animate-spin" />
      </div>
    </template>
    <template #close-icon>
      <XIcon class="size-4" />
    </template>
  </Sonner>
</template>
