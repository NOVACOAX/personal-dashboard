<script setup lang="ts">
const { loggedIn, clear } = useUserSession()
const { choice, cycle } = useTheme()
const themeLabel = computed(() => ({ system: 'Theme: system', light: 'Theme: light', dark: 'Theme: dark' })[choice.value])

async function logout() {
  await $fetch('/api/auth/logout', { method: 'POST' })
  await clear()
  await navigateTo('/login')
}
</script>

<template>
  <div class="shell">
    <nav v-if="loggedIn">
      <NuxtLink to="/" class="brand"><AppLogo :size="26" /> Personal Dashboard</NuxtLink>
      <NuxtLink to="/">Events</NuxtLink>
      <NuxtLink to="/settings">Settings</NuxtLink>
      <span class="spacer" />
      <button class="ghost" :title="themeLabel" :aria-label="themeLabel" @click="cycle">
        <svg v-if="choice === 'light'" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
        <svg v-else-if="choice === 'dark'" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
        <svg v-else viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></svg>
        <span class="theme-text">{{ choice }}</span>
      </button>
      <button class="ghost" @click="logout">Log out</button>
    </nav>
    <NuxtPage />
  </div>
</template>

<style>
:root {
  color-scheme: light;
  --bg: #f6f7fb; --panel: #ffffff; --line: #e3e6ee; --text: #171a23; --muted: #5f6577;
  --accent: #4f46e5; --accent-text: #ffffff; --input: #ffffff; --code: #eef0f6;
  --bad: #c62828; --good: #13795b; --shadow: 0 1px 2px rgb(16 24 40 / 6%);
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --bg: #0f1117; --panel: #171a23; --line: #262a36; --text: #e6e8ee; --muted: #8b90a0;
    --accent: #7c83ff; --accent-text: #0f1117; --input: #0f1117; --code: #0f1117;
    --bad: #ff6b6b; --good: #4cd38a; --shadow: none;
  }
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #0f1117; --panel: #171a23; --line: #262a36; --text: #e6e8ee; --muted: #8b90a0;
  --accent: #7c83ff; --accent-text: #0f1117; --input: #0f1117; --code: #0f1117;
  --bad: #ff6b6b; --good: #4cd38a; --shadow: none;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.5 system-ui, -apple-system, sans-serif; }
.shell { max-width: 1000px; margin: 0 auto; padding: 16px; }
nav { display: flex; gap: 16px; align-items: center; padding-bottom: 12px; border-bottom: 1px solid var(--line); margin-bottom: 16px; flex-wrap: wrap; }
nav a { color: var(--muted); text-decoration: none; }
nav a.router-link-exact-active, nav a.brand { color: var(--text); }
nav .brand { display: inline-flex; align-items: center; gap: 8px; font-weight: 600; }
nav .spacer { flex: 1; }
section { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 16px; margin-bottom: 16px; box-shadow: var(--shadow); }
h1, h2 { margin: 0 0 12px; font-weight: 600; }
h2 { font-size: 16px; }
input, select, button { font: inherit; color: inherit; background: var(--input); border: 1px solid var(--line); border-radius: 6px; padding: 6px 10px; }
button { cursor: pointer; background: var(--accent); border-color: var(--accent); color: var(--accent-text); }
button:disabled { opacity: .6; cursor: default; }
button.link { background: none; border: none; color: var(--muted); padding: 0; }
button.ghost { background: none; border-color: var(--line); color: var(--muted); display: inline-flex; align-items: center; gap: 6px; }
button.ghost:hover { color: var(--text); }
.theme-text { text-transform: capitalize; }
label { display: inline-flex; gap: 6px; align-items: center; margin-right: 12px; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
th { color: var(--muted); font-weight: 500; }
.muted { color: var(--muted); }
.notice { position: sticky; top: 8px; z-index: 1; background: var(--panel); border: 1px solid var(--accent); border-radius: 8px; padding: 8px 12px; }
.error, .bad { color: var(--bad); }
.good { color: var(--good); }
code { background: var(--code); padding: 2px 6px; border-radius: 4px; word-break: break-all; }
.scroll { overflow-x: auto; }
.row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 8px; }
.login { max-width: 360px; margin: 15vh auto; }
.login .brand { display: flex; flex-direction: column; align-items: center; gap: 12px; margin-bottom: 24px; }
.login form { display: flex; flex-direction: column; gap: 12px; }
.login label { flex-direction: column; align-items: stretch; margin: 0; }
</style>
