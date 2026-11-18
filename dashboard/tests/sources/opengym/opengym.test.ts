import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTestDb } from '../../helpers/db'
import { listEvents } from '../../../server/events/store'
import { runJob } from '../../../server/jobs/runner'
import { makeOpengymSync } from '../../../server/sources/opengym/jobs'
import { type ExerciseCatalogue, weighInsToEvents, workoutsToEvents } from '../../../server/sources/opengym/map'

const catalogue: ExerciseCatalogue = { '0025': ['barbell bench press', 'chest', 'strength'], '1460': ['run', 'cardio', 'cardio'] }
const workout = (id: string, over: Record<string, unknown> = {}) => ({
  id, d: '2026-11-17', name: 'Push day', routineId: 'r1', start: Date.parse('2026-11-17T15:00:00Z'), end: Date.parse('2026-11-17T16:10:00Z'),
  bw: 72, gym: { name: 'Home gym' }, prs: [{}],
  entries: [
    { id: '0025', target: { sets: 3, reps: 8 }, sets: [{ done: true, w: 60, r: 8 }, { done: true, w: 60, r: 7 }, { done: false, w: 60, r: 0 }] },
    { id: 'c_myex', sets: [{ done: true, w: 0, r: 0, sec: 60 }] },
  ],
  ...over,
})
const state = (over: Record<string, unknown> = {}) => ({
  unit: 'kg', _rev: 1, customEx: [{ id: 'c_myex', n: 'Plank hold', bp: 'waist' }], exShownName: {},
  bodyweight: [{ d: '2026-11-17', w: 72, t: Date.parse('2026-11-17T05:00:00Z'), ins: [{ id: 'b1', at: '08:00', w: 72, t: Date.parse('2026-11-17T05:00:00Z') }, { id: 'b2', at: '21:00', w: 73, t: Date.parse('2026-11-17T18:00:00Z') }] }],
  workouts: [workout('w1')],
  ...over,
})
const all = { from: new Date('2026-01-01Z'), to: new Date('2027-01-01Z') }

function dataDir(s: object) {
  const dir = mkdtempSync(join(tmpdir(), 'og-'))
  writeFileSync(join(dir, 'state-abc123.json'), JSON.stringify(s))
  return dir
}

test('each weigh-in becomes an event with its unit', () => {
  const ev = weighInsToEvents(state().bodyweight, 'kg')
  expect(ev.map(e => [e.externalId, e.startAt.toISOString(), e.data.weight, e.data.unit])).toEqual([
    ['bw:b1', '2026-11-17T05:00:00.000Z', 72, 'kg'], ['bw:b2', '2026-11-17T18:00:00.000Z', 73, 'kg'],
  ])
})

test('a day without individual readings still gives one weigh-in', () => {
  const ev = weighInsToEvents([{ d: '2026-11-10', w: 70, t: Date.parse('2026-11-10T06:00:00Z'), ins: [] }], 'kg')
  expect(ev).toMatchObject([{ externalId: 'bw:day:2026-11-10', data: { weight: 70 } }])
})

test('workouts map with exercise names, done sets and volume', () => {
  const [e] = workoutsToEvents([workout('w1')], state() as never, catalogue)
  expect(e).toMatchObject({
    source: 'opengym', kind: 'workout', externalId: 'w:w1',
    startAt: new Date('2026-11-17T15:00:00Z'), endAt: new Date('2026-11-17T16:10:00Z'),
    data: { name: 'Push day', gym: 'Home gym', bodyweight: 72, durationSec: 4200, setsDone: 3, setsPlanned: 4, volume: 900, prs: 1, unit: 'kg' },
  })
  expect((e.data.exercises as { name: string }[]).map(x => x.name)).toEqual(['barbell bench press', 'Plank hold'])
  expect((e.data.exercises as { bodyPart: string | null }[])[0].bodyPart).toBe('chest')
})

test('a workout with no start time is placed at local noon of its date', () => {
  const [e] = workoutsToEvents([workout('w2', { start: undefined, end: undefined })], state() as never, catalogue)
  expect(e.startAt).toEqual(new Date('2026-11-17T09:00:00Z'))
  expect(e.endAt).toBeNull()
})

test('sync reads the state file, skips when unchanged, removes deleted workouts', async () => {
  const db = await createTestDb()
  const dir = dataDir(state())
  const job = makeOpengymSync({ dir, catalogue })
  expect((await runJob(db, job)).stats).toMatchObject({ workouts: 1, weighIns: 2 })
  expect((await runJob(db, job)).stats).toEqual({ skipped: 'unchanged' })
  writeFileSync(join(dir, 'state-abc123.json'), JSON.stringify(state({ _rev: 2, workouts: [] })))
  expect((await runJob(db, job)).stats).toMatchObject({ workouts: 0, removed: 1 })
  expect((await listEvents(db, all)).map(e => e.kind)).toEqual(['weigh-in', 'weigh-in'])
})

test('sync skips when there is no openGym data', async () => {
  const db = await createTestDb()
  const empty = mkdtempSync(join(tmpdir(), 'og-'))
  expect((await runJob(db, makeOpengymSync({ dir: empty, catalogue }))).stats).toEqual({ skipped: 'no-opengym-data' })
})
