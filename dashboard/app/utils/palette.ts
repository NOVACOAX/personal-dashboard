/** The in-chart palette (spec §5.1), light and dark, in slot order. Anything without a slot is "Other". */
export const PALETTE = [
  { name: 'blue', light: '#2a78d6', dark: '#3987e5' },
  { name: 'orange', light: '#eb6834', dark: '#d95926' },
  { name: 'aqua', light: '#1baf7a', dark: '#199e70' },
  { name: 'yellow', light: '#eda100', dark: '#c98500' },
  { name: 'magenta', light: '#e87ba4', dark: '#d55181' },
  { name: 'green', light: '#008300', dark: '#0ca30c' },
  { name: 'violet', light: '#6250d6', dark: '#9085e9' },
  { name: 'red', light: '#e34948', dark: '#e66767' },
] as const

export const OTHER_COLOR = 'var(--c-screen)'

export function slotColor(slot: number | null | undefined, dark: boolean): string {
  const p = slot === null || slot === undefined ? undefined : PALETTE[slot]
  return p ? (dark ? p.dark : p.light) : OTHER_COLOR
}
