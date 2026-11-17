<script setup lang="ts">
const { loggedIn, clear } = useUserSession()
async function logout() {
  await $fetch('/api/auth/logout', { method: 'POST' })
  await clear()
  await navigateTo('/login')
}
</script>

<template>
  <div class="shell">
    <nav v-if="loggedIn">
      <strong>Personal Dashboard</strong>
      <NuxtLink to="/">Events</NuxtLink>
      <NuxtLink to="/settings">Settings</NuxtLink>
      <button class="link" @click="logout">Log out</button>
    </nav>
    <NuxtPage />
  </div>
</template>

<style>
:root { color-scheme: dark; --bg: #0f1117; --panel: #171a23; --line: #262a36; --text: #e6e8ee; --muted: #8b90a0; --accent: #5b8cff; --bad: #ff6b6b; --good: #4cd38a; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.5 system-ui, -apple-system, sans-serif; }
.shell { max-width: 1000px; margin: 0 auto; padding: 16px; }
nav { display: flex; gap: 16px; align-items: center; padding-bottom: 12px; border-bottom: 1px solid var(--line); margin-bottom: 16px; flex-wrap: wrap; }
nav a { color: var(--muted); text-decoration: none; }
nav a.router-link-active { color: var(--text); }
section { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 16px; margin-bottom: 16px; }
h1, h2 { margin: 0 0 12px; font-weight: 600; }
h2 { font-size: 16px; }
input, button { font: inherit; color: inherit; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; padding: 6px 10px; }
button { cursor: pointer; background: var(--accent); border-color: var(--accent); color: #fff; }
button.link { background: none; border: none; color: var(--muted); padding: 0; }
label { display: inline-flex; gap: 6px; align-items: center; margin-right: 12px; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
th { color: var(--muted); font-weight: 500; }
.muted { color: var(--muted); }
.error, .bad { color: var(--bad); }
.good { color: var(--good); }
code { background: var(--bg); padding: 2px 6px; border-radius: 4px; word-break: break-all; }
.scroll { overflow-x: auto; }
.row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 8px; }
.login { max-width: 360px; margin: 15vh auto; }
</style>
