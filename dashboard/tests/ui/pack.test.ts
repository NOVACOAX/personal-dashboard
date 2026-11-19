import { packFiles } from '../../app/utils/pack'

const files = Array.from({ length: 60 }, (_, i) => ({ path: `/repo/src/dir${i % 3}/file-${i}.ts`, seconds: (60 - i) * 10 }))

test('packFiles keeps the top files and labels by file name', () => {
  const out = packFiles(files, 600, 400)
  expect(out).toHaveLength(40)
  expect(out.map(c => c.path).sort()).toEqual(files.slice(0, 40).map(f => f.path).sort())
  const first = out.find(c => c.path === '/repo/src/dir0/file-0.ts')!
  expect(first.label).toBe('file-0.ts')
  expect(first.seconds).toBe(600)
  expect(packFiles(files, 600, 400, 5)).toHaveLength(5)
})

test('long file names are shortened to 22 characters with an ellipsis', () => {
  const [c] = packFiles([{ path: '/a/b/a-really-long-component-name-here.vue', seconds: 10 }], 200, 200)
  expect(c!.label).toBe('a-really-long-componen…')
  expect(c!.label.length).toBe(23)
})

test('packed circles do not overlap and fit the box', () => {
  const out = packFiles(files, 600, 400)
  for (let i = 0; i < out.length; i++) {
    const a = out[i]!
    expect(a.x - a.r).toBeGreaterThanOrEqual(-0.5)
    expect(a.x + a.r).toBeLessThanOrEqual(600.5)
    expect(a.y - a.r).toBeGreaterThanOrEqual(-0.5)
    expect(a.y + a.r).toBeLessThanOrEqual(400.5)
    for (let j = i + 1; j < out.length; j++) {
      const b = out[j]!
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.r + b.r - 0.5)
    }
  }
})

test('bigger files get bigger circles; no files gives none', () => {
  const out = packFiles(files.slice(0, 3), 300, 300)
  expect(out.find(c => c.seconds === 600)!.r).toBeGreaterThan(out.find(c => c.seconds === 580)!.r)
  expect(packFiles([], 300, 300)).toEqual([])
  expect(packFiles([{ path: 'x', seconds: 0 }], 300, 300)).toEqual([])
})
