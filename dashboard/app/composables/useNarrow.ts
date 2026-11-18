/** True below the 860px phone breakpoint (spec §6). False on the server and until mounted. */
export function useNarrow() {
  const narrow = ref(false)
  let media: MediaQueryList | undefined
  const sync = () => { narrow.value = !!media?.matches }
  onMounted(() => {
    media = window.matchMedia('(max-width: 859.98px)')
    sync()
    media.addEventListener('change', sync)
  })
  onBeforeUnmount(() => media?.removeEventListener('change', sync))
  return narrow
}
