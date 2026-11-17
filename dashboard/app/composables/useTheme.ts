export type ThemeChoice = 'system' | 'light' | 'dark'
const ORDER: ThemeChoice[] = ['system', 'light', 'dark']

export function useTheme() {
  const choice = useState<ThemeChoice>('theme', () => 'system')
  onMounted(() => {
    try {
      const saved = localStorage.getItem('pd-theme')
      if (saved === 'light' || saved === 'dark') choice.value = saved
    } catch { /* storage blocked: stay on system */ }
  })
  function apply(next: ThemeChoice) {
    choice.value = next
    const root = document.documentElement
    if (next === 'system') delete root.dataset.theme
    else root.dataset.theme = next
    try {
      if (next === 'system') localStorage.removeItem('pd-theme')
      else localStorage.setItem('pd-theme', next)
    } catch { /* storage blocked: theme still applies for this visit */ }
  }
  const cycle = () => apply(ORDER[(ORDER.indexOf(choice.value) + 1) % ORDER.length])
  return { choice, apply, cycle }
}
