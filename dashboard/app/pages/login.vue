<script setup lang="ts">
definePageMeta({ layout: false })
const password = ref('')
const error = ref('')
const { fetch: refreshSession } = useUserSession()

async function submit() {
  error.value = ''
  try {
    await $fetch('/api/auth/login', { method: 'POST', body: { password: password.value } })
    await refreshSession()
    await navigateTo('/')
  } catch {
    error.value = 'Wrong password'
  }
}
</script>

<template>
  <main class="legacy login">
    <div class="brand">
      <AppLogo :size="72" />
      <h1>Personal Dashboard</h1>
    </div>
    <form @submit.prevent="submit">
      <label>Password <input v-model="password" type="password" autocomplete="current-password" autofocus></label>
      <button type="submit">Log in</button>
      <p v-if="error" class="error">{{ error }}</p>
    </form>
  </main>
</template>
