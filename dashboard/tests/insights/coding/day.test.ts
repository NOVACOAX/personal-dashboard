import { createTestDb } from '../../helpers/db'
import { type NewEvent, upsertEvents } from '../../../server/events/store'
import { putSnapshot } from '../../../server/snapshots/store'
import { buildCodingDay } from '../../../server/insights/coding/day'

const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+03:00`)
const D = '2026-11-18'
const dur = (date: string, s: string, e: string, project: string): NewEvent => ({
  source: 'wakatime', kind: 'coding', startAt: at(date, s), endAt: at(date, e), externalId: `${date}:${project}:${s}`, data: { project },
})
/** A durations?slice_by=language entry: `time` in epoch seconds, `duration` in seconds. */
const lang = (date: string, hm: string, minutes: number, language: string, project = 'dash') =>
  ({ time: at(date, hm).getTime() / 1000, duration: minutes * 60, language, project })

test('day rows merge spans per project', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [
    dur(D, '09:00', '09:30', 'dash'), dur(D, '09:30', '10:00', 'dash'), dur(D, '13:00', '13:15', 'dash'),
    dur(D, '11:00', '12:00', 'side'),
    { ...dur('2026-11-17', '23:30', '23:59', 'late'), endAt: at(D, '00:30') }, // crosses midnight: only 00:00–00:30 counts here
  ])
  const v = await buildCodingDay(db, D)
  expect(v.totalSec).toBe(9900) // dash 75 m, side 60 m, late 30 m
  expect(v.projects.map(p => p.name)).toEqual(['dash', 'side', 'late'])
  expect(v.projects[0]).toMatchObject({ name: 'dash', seconds: 4500, spans: [[540, 600], [780, 795]] })
  expect(v.projects[2]).toMatchObject({ name: 'late', seconds: 1800, spans: [[0, 30]] })
  expect(v.projects[0]!.slot).toBe(0)
})

test('avg7 is the daily average of the seven days before', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [dur('2026-11-17', '09:00', '16:00', 'dash'), dur(D, '09:00', '10:00', 'dash')])
  expect((await buildCodingDay(db, D)).avg7Sec).toBe(3600)
})

test('languages are null until the sliced durations exist', async () => {
  const db = await createTestDb()
  await upsertEvents(db, [dur(D, '09:00', '10:00', 'dash')])
  expect((await buildCodingDay(db, D)).languages).toBeNull()
  await putSnapshot(db, { source: 'wakatime', kind: 'durations-language', takenOn: D, data: { data: [
    lang(D, '09:00', 20, 'TypeScript'), lang(D, '09:20', 10, 'Vue'), lang(D, '09:30', 30, 'TypeScript'),
  ] } })
  const v = await buildCodingDay(db, D)
  expect(v.languages!.map(l => [l.name, l.seconds, l.spans])).toEqual([['TypeScript', 3000, [[540, 560], [570, 600]]], ['Vue', 600, [[560, 570]]]])
})
