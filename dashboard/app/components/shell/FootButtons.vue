<script setup lang="ts">
const { choice, cycle } = useTheme()
const themeLabel = computed(() => ({ system: 'Theme: system', light: 'Theme: light', dark: 'Theme: dark' })[choice.value])
const themeIcon = computed(() => ({ system: 'Monitor', light: 'Sun', dark: 'Moon' })[choice.value])
const { clear } = useUserSession()

async function logout() {
  await $fetch('/api/auth/logout', { method: 'POST' })
  await clear()
  await navigateTo('/login')
}
</script>

<template>
  <div class="foot-btns">
    <button class="ghost" :title="themeLabel" :aria-label="themeLabel" @click="cycle">
      <ShellNavIcon :name="themeIcon" :size="16" /><span class="t theme-text">{{ choice }}</span>
    </button>
    <button class="ghost" title="Log out" aria-label="Log out" @click="logout">
      <ShellNavIcon name="LogOut" :size="16" /><span class="t">Log out</span>
    </button>
  </div>
</template>
