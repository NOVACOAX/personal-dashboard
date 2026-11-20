<script setup lang="ts">
const route = useRoute()
const { loggedIn } = useUserSession()
const moreOpen = ref(false)
watch(() => route.fullPath, () => { moreOpen.value = false })

// Pages with a dynamic title (Today's date) set this; it only applies to the route that set it.
const shellTitle = useState<{ path: string; text: string } | null>('shell-title', () => null)
// The server renders this layout before the page sets its title, so the first client render must not use it
// either (it would not match the server's HTML); the page's title takes over once mounted.
const mounted = ref(false)
onMounted(() => { mounted.value = true })
const title = computed(() => {
  if (mounted.value && shellTitle.value?.path === route.path) return shellTitle.value.text
  return NAV.find(n => isActive(n.to, route.path))?.label ?? 'Personal Dashboard'
})
</script>

<template>
  <div class="app">
    <ShellSideNav v-if="loggedIn" />
    <div class="main-col">
      <header v-if="loggedIn" class="phone-top">
        <button class="side-toggle" aria-label="Open the menu" @click="moreOpen = true"><ShellNavIcon name="Menu" /></button>
        <h1>{{ title }}</h1>
        <!-- Pages teleport their date arrows here: <Teleport defer to="#phone-top-slot"> -->
        <div id="phone-top-slot" class="slot" />
      </header>
      <div class="main"><slot /></div>
    </div>
    <template v-if="loggedIn">
      <ShellTabBar :more-open="moreOpen" @more="moreOpen = !moreOpen" />
      <ShellMoreSheet v-if="moreOpen" @close="moreOpen = false" />
      <MediaViewer />
    </template>
  </div>
</template>
