export type NavItem = {
  to: string
  label: string
  /** Lucide icon name (PascalCase export of lucide-vue-next). */
  icon: string
  /** Source identity colour, e.g. 'var(--c-coding)'. Only sources have one. */
  color?: string
  group: 'main' | 'sources' | 'settings'
}

export const NAV: NavItem[] = [
  { to: '/', label: 'Today', icon: 'Sun', group: 'main' },
  { to: '/timeline', label: 'Timeline', icon: 'ChartGantt', group: 'main' },
  { to: '/people', label: 'People', icon: 'Users', group: 'main' },
  { to: '/coding', label: 'Coding', icon: 'Code', color: 'var(--c-coding)', group: 'sources' },
  { to: '/music', label: 'Music', icon: 'Music', color: 'var(--c-music)', group: 'sources' },
  { to: '/watching', label: 'Watching', icon: 'Tv', color: 'var(--c-watch)', group: 'sources' },
  { to: '/reading', label: 'Reading', icon: 'BookOpen', color: 'var(--c-read)', group: 'sources' },
  { to: '/workouts', label: 'Workouts', icon: 'Dumbbell', color: 'var(--c-workout)', group: 'sources' },
  { to: '/places', label: 'Places', icon: 'MapPin', color: 'var(--c-place)', group: 'sources' },
  { to: '/screen-time', label: 'Screen time', icon: 'MonitorSmartphone', color: 'var(--c-screen)', group: 'sources' },
  { to: '/habits', label: 'Habits', icon: 'Droplet', color: 'var(--c-water)', group: 'sources' },
  { to: '/settings', label: 'Settings', icon: 'Settings', group: 'settings' },
]

/** The first four destinations shown in the phone tab bar; everything else lives in the More sheet. */
export const TAB_PATHS = ['/', '/timeline', '/coding', '/music']

export function isActive(itemTo: string, path: string): boolean {
  return itemTo === '/' ? path === '/' : path === itemTo || path.startsWith(`${itemTo}/`)
}
