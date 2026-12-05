<script setup lang="ts">
import {
  BookOpen, ChartGantt, ChevronLeft, ChevronRight, ChevronsLeft, Code, Droplet, Dumbbell, Ellipsis, EyeOff, LogOut, MapPin,
  Menu, Monitor, MonitorSmartphone, Moon, Music, Settings, Sun, Tv, Users, X,
} from 'lucide-vue-next'

// Explicit map (not `import *`) so the bundle only carries the icons the shell uses.
const ICONS = {
  BookOpen, ChartGantt, ChevronLeft, ChevronRight, ChevronsLeft, Code, Droplet, Dumbbell, Ellipsis, EyeOff, LogOut, MapPin,
  Menu, Monitor, MonitorSmartphone, Moon, Music, Settings, Sun, Tv, Users, X,
} as const

const props = withDefaults(defineProps<{ name: string; size?: number }>(), { size: 18 })
const icon = computed(() => ICONS[props.name as keyof typeof ICONS])
</script>

<template>
  <component :is="icon" v-if="icon" :size="size" :stroke-width="2" aria-hidden="true" class="nav-icon" />
</template>

<style scoped>
.nav-icon { flex: none; }
</style>
