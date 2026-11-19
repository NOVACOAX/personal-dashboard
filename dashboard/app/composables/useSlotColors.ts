import { PALETTE, slotColor } from '~/utils/palette'

/**
 * Chart colours that follow the theme: `slot(n)` for an entity's saved slot (null = Other), `rank(i)` for
 * lists that have no saved slots (editors, OS, ...). ECharts can't read CSS variables, so Other is resolved.
 */
export function useSlotColors() {
  const { css } = useChartTheme()
  function dark(): boolean {
    css('--bg') // re-evaluate on a theme change
    if (typeof document === 'undefined') return false
    const t = document.documentElement.dataset.theme
    return t === 'dark' || (t !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  }
  const other = () => css('--c-screen') || '#8e99b3'
  const slot = (n: number | null | undefined) => {
    const c = slotColor(n, dark())
    return c.startsWith('var(') ? other() : c
  }
  const rank = (i: number) => (i < PALETTE.length ? slot(i) : other())
  return { slot, rank, other }
}
