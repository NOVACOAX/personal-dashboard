/** Collapsed state of the desktop sidebar, remembered per browser in localStorage (`pd-sidebar`). */
export function useSidebar() {
  const collapsed = useState<boolean>('sidebar-collapsed', () => false)
  onMounted(() => {
    try {
      collapsed.value = localStorage.getItem('pd-sidebar') === '1'
    } catch { /* storage blocked: stay expanded */ }
  })
  function toggle() {
    collapsed.value = !collapsed.value
    // CSS keys off html[data-sidebar], which the head script also sets before first paint.
    const root = document.documentElement
    if (collapsed.value) root.dataset.sidebar = 'mini'
    else delete root.dataset.sidebar
    try {
      if (collapsed.value) localStorage.setItem('pd-sidebar', '1')
      else localStorage.removeItem('pd-sidebar')
    } catch { /* storage blocked: the choice still applies for this visit */ }
  }
  return { collapsed, toggle }
}
