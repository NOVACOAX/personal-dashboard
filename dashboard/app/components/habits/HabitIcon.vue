<script setup lang="ts">
import { BookOpen, Brush, CircleCheck, Droplet, Dumbbell, Flower2, Footprints, Languages, Moon, NotebookPen, PersonStanding, Phone, Piano, Pill, Smartphone, SprayCan, Sprout, Star, Trophy } from 'lucide-vue-next'

// A habit's icon from its stored Material Symbols name (Hearth's names), drawn with the dashboard's lucide set.
const props = defineProps<{ name: string; size?: number }>()
const SET = { BookOpen, Brush, CircleCheck, Droplet, Dumbbell, Flower2, Footprints, Languages, Moon, NotebookPen, PersonStanding, Phone, Piano, Pill, Smartphone, SprayCan, Sprout, Star, Trophy }
const icon = computed(() => SET[habitIconName(props.name) as keyof typeof SET] ?? CircleCheck)
</script>

<template>
  <component :is="icon" :size="size ?? 18" aria-hidden="true" />
</template>
