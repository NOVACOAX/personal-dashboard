<script setup lang="ts">
// Toasts follow the dashboard's own theme choice (a forced light/dark beats the system's), and sit at the top on
// phones so they clear the tab bar.
const { choice } = useTheme()
const narrow = useNarrow()
</script>

<template>
  <UiTooltipProvider :delay-duration="300">
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UiTooltipProvider>
  <ClientOnly>
    <UiToaster :position="narrow ? 'top-center' : 'bottom-right'" rich-colors close-button :theme="choice" />
  </ClientOnly>
</template>
