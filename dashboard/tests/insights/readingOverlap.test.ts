import { withoutKavitaOverlap } from '../../server/insights/readingOverlap'

type It = { source: string; start: Date; end: Date | null; seriesId: number | null; pages: number; tag?: string }
const t = (hm: string) => new Date(`2026-11-26T${hm}:00Z`)
const it = (source: string, from: string, to: string, seriesId: number | null = 1, pages = 0): It => ({ source, start: t(from), end: t(to), seriesId, pages })
/** The split the callers use: a part of an item, with its pages prorated by time. */
const split = (x: It, start: Date, end: Date): It => {
  const whole = x.end!.getTime() - x.start.getTime()
  return { ...x, start, end, pages: Math.round(x.pages * (end.getTime() - start.getTime()) / whole), tag: 'part' }
}
const minutes = (xs: It[]) => xs.reduce((n, x) => n + (x.end!.getTime() - x.start.getTime()) / 60_000, 0)
const span = (x: It) => `${x.source} ${x.start.toISOString().slice(11, 16)}–${x.end!.toISOString().slice(11, 16)}`

test('Hearth after Kavita on the same series adds only the time Kavita did not cover', () => {
  const out = withoutKavitaOverlap([it('kavita', '10:00', '10:30'), it('hearth', '10:00', '10:50', 1, 50)], split)
  expect(out.map(span)).toEqual(['kavita 10:00–10:30', 'hearth 10:30–10:50'])
  expect(minutes(out)).toBe(50)
  expect(out[1]!.pages).toBe(20)
})

test('different series are both counted', () => {
  const out = withoutKavitaOverlap([it('kavita', '10:00', '10:30', 1), it('hearth', '10:00', '10:50', 2)], split)
  expect(minutes(out)).toBe(80)
  expect(out[1]).toMatchObject({ source: 'hearth', start: t('10:00'), end: t('10:50') })
  expect(out[1]!.tag).toBeUndefined()
})

test('Hearth inside Kavita adds nothing', () => {
  const out = withoutKavitaOverlap([it('kavita', '10:00', '10:30'), it('hearth', '10:05', '10:25')], split)
  expect(out.map(span)).toEqual(['kavita 10:00–10:30'])
})

test('Kavita in the middle of Hearth leaves two Hearth parts', () => {
  const out = withoutKavitaOverlap([it('hearth', '10:00', '11:00', 1, 60), it('kavita', '10:20', '10:40')], split)
  expect(out.map(span)).toEqual(['hearth 10:00–10:20', 'hearth 10:40–11:00', 'kavita 10:20–10:40'])
  expect(out.filter(x => x.source === 'hearth').map(x => x.pages)).toEqual([20, 20])
  expect(minutes(out)).toBe(60)
})

test('two Kavita sessions covering a Hearth one between them', () => {
  const out = withoutKavitaOverlap([it('kavita', '10:00', '10:20'), it('kavita', '10:15', '10:40'), it('hearth', '10:10', '10:45')], split)
  expect(out.filter(x => x.source === 'hearth').map(span)).toEqual(['hearth 10:40–10:45'])
})

test('paper books and Kavita sessions are never trimmed, and Hearth with no series stays whole', () => {
  const items = [it('book', '10:00', '10:30', null), it('kavita', '10:00', '10:30'), it('kavita', '10:10', '10:20'), it('hearth', '10:00', '10:30', null)]
  const out = withoutKavitaOverlap(items, split)
  expect(out).toHaveLength(4)
  expect(minutes(out)).toBe(30 + 30 + 10 + 30)
})

test('a Kavita session with no end trims nothing', () => {
  const out = withoutKavitaOverlap([{ ...it('kavita', '10:00', '10:00'), end: null }, it('hearth', '10:00', '10:30')], split)
  expect(minutes(out.filter(x => x.source === 'hearth'))).toBe(30)
})
