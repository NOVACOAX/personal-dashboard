<script setup lang="ts">
import 'video.js/dist/video-js.css'
import type Player from 'video.js/dist/types/player'

// A Video.js player with its default skin, playing the Immich proxy URL (which answers Range requests).
// Video.js uses the browser's own decoders: an HEVC video the browser can't play still won't play.
// The library loads on mount, so the server bundle never touches it; the viewer remounts this per item.
const props = defineProps<{ src: string; poster?: string; label?: string }>()
const emit = defineEmits<{ ready: []; loaded: []; error: [] }>()
const el = ref<HTMLVideoElement | null>(null)
let player: Player | null = null

onMounted(async () => {
  const videojs = (await import('video.js')).default
  if (!el.value) return
  player = videojs(el.value, { controls: true, preload: 'metadata', fluid: false, fill: true, playbackRates: [1, 1.5, 2], poster: props.poster })
  player.on('loadedmetadata', () => emit('loaded'))
  player.on('error', () => emit('error'))
  player.src({ src: props.src, type: 'video/mp4' })
  player.ready(() => emit('ready'))
})
watch(() => props.src, (src) => { player?.src({ src, type: 'video/mp4' }) })
onBeforeUnmount(() => {
  player?.dispose()
  player = null
})
</script>

<template>
  <!-- Video.js takes over the inner div and replaces its class with the <video>'s ("video-js"), so the
       positioning lives on the outer one; on the inner div .vjs-host was lost and the player fell into the
       stage's 12-column grid as a thin strip (tests/ui/videoPlayer.test.ts). -->
  <div class="vjs-host">
    <div data-vjs-player>
      <video ref="el" class="video-js" playsinline :aria-label="label" />
    </div>
  </div>
</template>

<style scoped>
.vjs-host { position: absolute; inset: 0; }
</style>
