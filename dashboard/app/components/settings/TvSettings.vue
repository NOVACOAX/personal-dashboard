<script setup lang="ts">
import { tvStatusLine, type TvStatusView } from '~/utils/tv'

// The TV (Living Room TV) over ADB: its address, whether it answers, and how its YouTube is counted.
const { data: tv, refresh: refreshTv } = await useFetch<{ address: string; status: TvStatusView | null }>('/api/settings/tv')
const tvLine = computed(() => tvStatusLine(tv.value?.status ?? null))
const address = ref(tv.value?.address ?? '')
watch(() => tv.value?.address, (a) => { if (a) address.value = a })

async function saveAddress() {
  try {
    await $fetch('/api/settings/tv', { method: 'PUT', body: { address: address.value } })
    await refreshTv()
    notify('ok', `TV address saved: ${address.value.trim()}`)
  } catch (e) { notify('error', errorText(e)) }
}
</script>

<template>
  <div class="st-block">
    <p class="st-help">Living Room TV: <span :class="tvLine.tone === 'bad' ? 'st-bad' : ''">{{ tvLine.text }}</span></p>
    <form class="st-form" @submit.prevent="saveAddress">
      <div class="st-field">
        <UiLabel for="tv-address">TV address (ADB)</UiLabel>
        <UiInput id="tv-address" v-model="address" required autocomplete="off" spellcheck="false" placeholder="192.168.1.20:5555" />
      </div>
      <UiButton type="submit" variant="outline">Save</UiButton>
    </form>
    <p class="st-help">
      YouTube on the TV is matched to your Google Takeout history; the TV doesn't say which account is watching, so until
      a video is matched it shows as "not matched to your account yet" on Watching.
    </p>
  </div>
</template>
