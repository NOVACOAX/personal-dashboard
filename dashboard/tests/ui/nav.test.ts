import { NAV } from '../../app/utils/nav'
test('nav lists the pages in spec order', () => {
  expect(NAV.map(n => n.label)).toEqual(['Today', 'Timeline', 'People', 'Coding', 'Music', 'Watching', 'Reading', 'Workouts', 'Places', 'Screen time', 'Habits', 'Settings'])
  expect(NAV.find(n => n.label === 'Places')?.to).toBe('/places')
  expect(NAV.find(n => n.label === 'People')).toEqual({ to: '/people', label: 'People', icon: 'Users', group: 'main' })
  expect(NAV.find(n => n.label === 'Screen time')?.to).toBe('/screen-time')
  expect(NAV.filter(n => n.group === 'sources').every(n => n.color?.startsWith('var(--c-'))).toBe(true)
})
