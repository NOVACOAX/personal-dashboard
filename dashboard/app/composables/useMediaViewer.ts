// The one full-page photo/video viewer (MediaViewer, mounted once in the layout). Any photo grid or map pin
// calls open(ids, index) with the whole set it belongs to, so the film strip and ← → step through that set.
export type MediaViewerState = { ids: string[]; index: number; videoIds: Set<string> }

export function useMediaViewer() {
  const state = useState<MediaViewerState | null>('media-viewer', () => null)
  const clamp = (i: number, n: number) => Math.min(n - 1, Math.max(0, i))

  /** Open on `ids[index]`; duplicates are dropped. `videoIds` lets the viewer play a video before its info loads. */
  function open(ids: string[], index = 0, opts: { videoIds?: string[] } = {}) {
    const set = viewerSet(ids, index)
    if (set) state.value = { ...set, videoIds: new Set(opts.videoIds ?? []) }
  }
  function show(index: number) {
    if (state.value) state.value = { ...state.value, index: clamp(index, state.value.ids.length) }
  }
  function close() { state.value = null }
  return { open, show, close, state: readonly(state) }
}
