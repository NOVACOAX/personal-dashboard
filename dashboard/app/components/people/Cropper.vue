<script setup lang="ts">
import { type Crop, cropBox, cropFromView, viewFromCrop } from '~/utils/people'

// A square crop over one image (people redesign §5): drag (or arrow keys) to move it, the slider to zoom 1×–4×; the
// rounded guide shows how the face tile will cut it, and two previews show it at tile and chip size. The crop is
// fractions of the image, so it holds for the full-size source too.
const props = defineProps<{ src: string; modelValue: Crop | undefined }>()
const emit = defineEmits<{ 'update:modelValue': [Crop] }>()

const frameEl = ref<HTMLElement | null>(null)
const frame = ref(0)
const img = ref<{ w: number; h: number } | null>(null)
const zoom = ref(1)
const dx = ref(0)
const dy = ref(0)
const failed = ref(false)
const scale = computed(() => (img.value && frame.value ? (frame.value / Math.min(img.value.w, img.value.h)) * zoom.value : 0))

function place(c: Crop | undefined) {
  if (!img.value || !frame.value) return
  if (c) {
    const v = viewFromCrop(c, img.value.w, img.value.h, frame.value)
    zoom.value = Math.min(4, Math.max(1, v.zoom)); dx.value = v.dx; dy.value = v.dy
  } else {
    zoom.value = 1
    const s = frame.value / Math.min(img.value.w, img.value.h)
    dx.value = (frame.value - img.value.w * s) / 2
    dy.value = (frame.value - img.value.h * s) / 2
  }
  commit()
}
/** Clamp the view inside the image and tell the parent. */
function commit() {
  if (!img.value || !frame.value) return
  const c = cropFromView({ imgW: img.value.w, imgH: img.value.h, frame: frame.value, zoom: zoom.value, dx: dx.value, dy: dy.value })
  const v = viewFromCrop(c, img.value.w, img.value.h, frame.value)
  dx.value = v.dx; dy.value = v.dy
  emit('update:modelValue', c)
}
function loaded(e: Event) {
  const el = e.target as HTMLImageElement
  img.value = { w: el.naturalWidth, h: el.naturalHeight }
  failed.value = false
  place(props.modelValue)
}
watch(() => props.src, () => { img.value = null; failed.value = false })

let ro: ResizeObserver | undefined
onMounted(() => {
  ro = new ResizeObserver(() => {
    const w = frameEl.value?.clientWidth ?? 0
    if (w && w !== frame.value) { const c = props.modelValue; frame.value = w; place(c) }
  })
  if (frameEl.value) ro.observe(frameEl.value)
})
onBeforeUnmount(() => ro?.disconnect())

let drag: { x: number; y: number; dx: number; dy: number } | null = null
function down(e: PointerEvent) {
  if (!img.value) return
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  drag = { x: e.clientX, y: e.clientY, dx: dx.value, dy: dy.value }
}
function move(e: PointerEvent) {
  if (!drag) return
  dx.value = drag.dx + e.clientX - drag.x
  dy.value = drag.dy + e.clientY - drag.y
  commit()
}
function up() { drag = null }
function key(e: KeyboardEvent) {
  const step = frame.value * 0.02
  const d = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key]
  if (!d) return
  e.preventDefault()
  dx.value += d[0]!; dy.value += d[1]!
  commit()
}
function setZoom(z: number) {
  const old = scale.value
  zoom.value = z
  const now = scale.value
  if (!old || !now) return
  const c = frame.value / 2
  dx.value = c - ((c - dx.value) / old) * now
  dy.value = c - ((c - dy.value) / old) * now
  commit()
}
const preview = (size: number) => {
  if (!img.value || !props.modelValue) return null
  const b = cropBox(props.modelValue, img.value.w, img.value.h, size)
  return { width: `${b.width}px`, height: `${b.height}px`, left: `${b.left}px`, top: `${b.top}px` }
}
</script>

<template>
  <div class="cr">
    <div
      ref="frameEl" class="frame" tabindex="0" role="group" aria-label="Crop: drag or use the arrow keys to move the photo"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @keydown="key"
    >
      <img
        :src="src" alt="" draggable="false" :class="{ ready: !!img }"
        :style="img ? { width: `${img.w * scale}px`, height: `${img.h * scale}px`, left: `${dx}px`, top: `${dy}px` } : {}"
        @load="loaded" @error="failed = true"
      >
      <span class="guide" aria-hidden="true" />
      <p v-if="failed" class="err">Couldn't load this photo.</p>
    </div>
    <label class="zoom">
      <span>Zoom</span>
      <input type="range" min="1" max="4" step="0.01" :value="zoom" :disabled="!img" aria-label="Zoom" @input="setZoom(Number(($event.target as HTMLInputElement).value))">
    </label>
    <div class="prev" aria-hidden="true">
      <span class="pv big"><img v-if="preview(72)" :src="src" alt="" :style="preview(72)!"></span>
      <span class="pv small"><img v-if="preview(40)" :src="src" alt="" :style="preview(40)!"></span>
      <small>How it shows on People</small>
    </div>
  </div>
</template>

<style scoped>
.cr { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.frame { position: relative; aspect-ratio: 1; border-radius: 12px; overflow: hidden; background: #000; touch-action: none; cursor: grab; user-select: none; }
.frame:active { cursor: grabbing; }
.frame:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.frame img { position: absolute; max-width: none; pointer-events: none; opacity: 0; }
.frame img.ready { opacity: 1; }
.guide { position: absolute; inset: 0; border-radius: 22%; box-shadow: 0 0 0 999px rgb(0 0 0 / 45%); border: 2px solid rgb(255 255 255 / 85%); pointer-events: none; }
.err { position: absolute; inset: auto 0 12px; margin: 0; text-align: center; color: #fff; font-size: 13px; }
.zoom { display: flex; gap: 10px; align-items: center; font-size: 12.5px; color: var(--text-muted); }
.zoom input { flex: 1; accent-color: var(--brand); min-height: 32px; }
.prev { display: flex; gap: 12px; align-items: center; }
.prev small { color: var(--text-muted); font-size: 12px; }
.pv { position: relative; flex: none; overflow: hidden; background: var(--panel2); }
.pv img { position: absolute; max-width: none; }
.pv.big { width: 72px; height: 72px; border-radius: 18%; }
.pv.small { width: 40px; height: 40px; border-radius: 30%; }
@media (max-width: 859.98px) {
  .zoom input { min-height: 44px; }
}
</style>
