import { fillMessage } from '../../app/utils/fill'

test('fillMessage', () => {
  expect(fillMessage({ matched: false, filled: [] })).toBe("Open Library doesn't know this book")
  expect(fillMessage({ matched: true, filled: [] })).toBe('Nothing to fill: every detail already has a value')
  expect(fillMessage({ matched: true, filled: ['year', 'cover', 'description'] })).toBe('Filled the year, cover and description from Open Library')
  expect(fillMessage({ matched: true, filled: ['openLibraryKey'] })).toBe('Filled the Open Library link from Open Library')
})
