import { DOOM_COLOR, blockColor, laneRows } from '../../app/utils/lanes'
import type { DayView, Lane, LaneKey } from '../../shared/types/insights'

const lane = (key: LaneKey, label: string, extra: Partial<Lane> = {}): Lane => ({ key, label, minutes: 0, count: 0, blocks: [], pins: [], ...extra })
const day = (lanes: Lane[], date = '2026-11-18'): DayView => ({ date, lanes, stays: [], feed: [], photos: { clusters: [], unplaced: [] } })
const block = (start: string, end: string, extra: object = {}) => ({ start, end, label: 'b', refs: [], ...extra })

test('laneRows drops empty lanes and keeps spec order', () => {
  const view = day([
    lane('music', 'Music', { blocks: [block('2026-11-18T05:00:00Z', '2026-11-18T05:30:00Z')] }),
    lane('reading', 'Reading'),
    lane('calendar', 'Calendar', { blocks: [block('2026-11-18T07:00:00Z', '2026-11-18T07:30:00Z')] }),
  ])
  const rows = laneRows(view, ['calendar', 'coding', 'music', 'reading'])
  expect(rows.map(r => r.label)).toEqual(['Calendar', 'Music'])
  expect(rows[0]!.color).toBe('var(--c-cal)')
  expect(rows[1]!.color).toBe('var(--c-music)')
})

test('lanes outside the requested order are left out', () => {
  const view = day([lane('web', 'Websites', { blocks: [block('2026-11-18T05:00:00Z', '2026-11-18T05:30:00Z')] })])
  expect(laneRows(view, ['calendar'])).toEqual([])
})

test('doom blocks use the doom colour', () => {
  const view = day([lane('iphone', 'iPhone', {
    blocks: [block('2026-11-18T05:00:00Z', '2026-11-18T05:20:00Z', { doom: true, label: 'Instagram' }), block('2026-11-18T06:00:00Z', '2026-11-18T06:10:00Z', { label: 'Maps' })],
  })])
  const [row] = laneRows(view, ['iphone'])
  expect(DOOM_COLOR).toBe('var(--c-doom)')
  expect(row!.blocks.map(b => b.doom)).toEqual([true, false])
  expect(row!.blocks.map(b => blockColor(row!, b))).toEqual(['var(--c-doom)', 'var(--c-screen)'])
})

test('minutes are local', () => {
  const view = day([lane('coding', 'Coding', { blocks: [block('2026-11-18T06:05:00Z', '2026-11-18T07:35:00Z', { detail: 'TypeScript' })] })])
  const [row] = laneRows(view, ['coding'])
  expect(row!.blocks[0]).toEqual({ start: 545, end: 635, label: 'b', detail: 'TypeScript', doom: false, pin: false })
})

test('a block that crosses midnight is clipped to the day', () => {
  const view = day([lane('watching', 'Watching', { blocks: [
    block('2026-11-17T20:00:00Z', '2026-11-17T21:30:00Z'), // 23:00 to 00:30 local: starts the day before
    block('2026-11-18T20:30:00Z', '2026-11-18T22:00:00Z'), // 23:30 local to 01:00 the next day
  ] })])
  const [row] = laneRows(view, ['watching'])
  expect(row!.blocks.map(b => [b.start, b.end])).toEqual([[0, 30], [1410, 1440]])
})

test('pins become zero-length entries carrying the pin label', () => {
  const view = day([
    lane('photos', 'Photos', { count: 1, pins: [{ at: '2026-11-18T09:48:00Z', label: '7 photos near Java House', refs: [] }] }),
    lane('weighin', 'Weigh-in', { count: 1, pins: [{ at: '2026-11-18T04:05:00Z', label: '72.4 kg', refs: [] }] }),
  ])
  const rows = laneRows(view, ['photos', 'weighin'])
  expect(rows[0]!.blocks).toEqual([{ start: 768, end: 768, label: '7 photos near Java House', doom: false, pin: true }])
  expect(rows[0]!.color).toBe('var(--c-photo)')
  expect(rows[1]!.blocks).toEqual([{ start: 425, end: 425, label: '72.4 kg', doom: false, pin: true }])
  expect(rows[1]!.color).toBe('var(--c-workout)')
})

test('a real block shorter than a minute is still a block, not a pin', () => {
  // 20 s long, inside one minute: both ends round to the same minute
  const view = day([lane('web', 'Websites', { blocks: [block('2026-11-18T06:05:10Z', '2026-11-18T06:05:30Z', { label: 'example.com' })] })])
  const [row] = laneRows(view, ['web'])
  expect(row!.blocks[0]).toMatchObject({ start: 545, end: 546, pin: false })
})

test('a short block at the very end of the day keeps one minute inside the day', () => {
  const view = day([lane('web', 'Websites', { blocks: [block('2026-11-18T20:59:50Z', '2026-11-18T21:00:00Z')] })])
  const [row] = laneRows(view, ['web'])
  expect(row!.blocks[0]).toMatchObject({ start: 1439, end: 1440, pin: false })
})

test('rows carry their lane key', () => {
  const view = day([lane('music', 'Music', { blocks: [block('2026-11-18T05:00:00Z', '2026-11-18T05:30:00Z')] })])
  expect(laneRows(view, ['music'])[0]!.key).toBe('music')
})

test('calendar blocks carry their event id (for Quiet during this), other lanes do not', () => {
  const view = day([
    lane('calendar', 'Calendar', { blocks: [{ ...block('2026-11-18T07:00:00Z', '2026-11-18T07:30:00Z'), refs: [{ source: 'calendar', id: 42 }] }] }),
    lane('coding', 'Coding', { blocks: [{ ...block('2026-11-18T07:00:00Z', '2026-11-18T07:30:00Z'), refs: [{ source: 'wakatime', id: 7 }] }] }),
  ])
  const rows = laneRows(view, ['calendar', 'coding'])
  expect(rows[0]!.blocks[0]!.eventId).toBe(42)
  expect(rows[1]!.blocks[0]!.eventId).toBeUndefined()
})
