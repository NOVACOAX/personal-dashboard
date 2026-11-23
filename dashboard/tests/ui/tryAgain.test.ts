import { tryAgainMessage } from '../../app/utils/tryAgain'

describe('tryAgainMessage', () => {
  test('synced', () => {
    expect(tryAgainMessage('Kavita', { ok: true, stats: { saved: 2 } })).toEqual({ kind: 'ok', text: 'Kavita synced' })
  })

  test('failed again, in the diagnosis\' words', () => {
    expect(tryAgainMessage('Kavita', { ok: false, error: 'fetch failed' })).toEqual({ kind: 'error', text: "Kavita failed again: The server couldn't reach Kavita" })
    expect(tryAgainMessage('Kavita', { ok: false, error: 'HTTP 500: Error processing request.' }).text).toBe('Kavita failed again: Kavita itself returned an error')
  })

  test('already running', () => {
    expect(tryAgainMessage('Kavita', { running: true })).toEqual({ kind: 'ok', text: 'Already running; it will finish on its own' })
  })

  test('nothing to sync when not connected', () => {
    expect(tryAgainMessage('Kavita', { ok: true, stats: { skipped: 'not-configured' } })).toEqual({ kind: 'ok', text: 'Kavita: nothing to sync (not connected)' })
    // Another skip (e.g. backfill already done) still reads as synced.
    expect(tryAgainMessage('Kavita', { ok: true, stats: { skipped: 'already-done' } }).text).toBe('Kavita synced')
  })

  test('the request itself failed', () => {
    expect(tryAgainMessage('Kavita', new Error('Network down'))).toEqual({ kind: 'error', text: 'Kavita: could not start the sync (Network down)' })
  })
})

describe('worstAnswer: one toast for a source with several jobs', () => {
  test('a failure wins, then a failed request, then running, then not connected, then synced', async () => {
    const { worstAnswer } = await import('../../app/utils/tryAgain')
    const ok = { ok: true, stats: {} }
    const fail = { ok: false, error: 'fetch failed' }
    const off = { ok: true, stats: { skipped: 'not-configured' } }
    const boom = new Error('x')
    expect(worstAnswer([ok, fail, { running: true }])).toBe(fail)
    expect(worstAnswer([ok, boom, { running: true }])).toBe(boom)
    expect(worstAnswer([ok, { running: true }])).toEqual({ running: true })
    expect(worstAnswer([ok, off])).toBe(off)
    expect(worstAnswer([ok, ok])).toBe(ok)
  })
})

describe('tryAgainMessage for an import', () => {
  test('says "imported", and says when there was nothing to import', () => {
    expect(tryAgainMessage('Notion import', { ok: true, stats: { added: [] } }, { done: 'finished' }).text).toBe('Notion import finished')
    expect(tryAgainMessage('Notion import', { ok: true, stats: { skipped: 'no-snapshot' } }, { done: 'finished' }).text).toBe('Notion import: nothing to import (no snapshot on the server)')
    expect(tryAgainMessage('Spotify', { ok: true, stats: { skipped: 'rate-limited', until: '2026-11-23T17:00:00.000Z' } }).text)
      .toBe('Spotify: lookups paused until 20:00, Spotify asked the dashboard to slow down')
  })
})
