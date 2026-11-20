// The one full-page photo/video viewer (MediaViewer, mounted once in the layout). Any photo grid or map pin
// calls open(ids, index) with the whole set it belongs to, so the film strip and ← → step through that set.
/** `videos`: which of `ids` are videos → length in seconds (0 = unknown). Others may still turn out to be videos. */
export type MediaViewerState = { ids: string[]; index: number; videos: Record<string, number> }

export function useMediaViewer() {
  const state = useState<MediaViewerState | null>('media-viewer', () => null)
  const clamp = (i: number, n: number) => Math.min(n - 1, Math.max(0, i))

  /** Open on `ids[index]`; duplicates are dropped. `videos` badges the strip and plays a video before its info loads. */
  function open(ids: string[], index = 0, opts: { videos?: Record<string, number> } = {}) {
    const set = viewerSet(ids, index)
    if (set) state.value = { ...set, videos: { ...opts.videos } }
  }
  function show(index: number) {
    if (state.value) state.value = { ...state.value, index: clamp(index, state.value.ids.length) }
  }
  function close() { state.value = null }
  return { open, show, close, state: readonly(state) }
}
