import { cleanAuthor, cleanName, foldQuote, parseNoteBullet, starRating, statusOf } from '../../server/imports/notion/parse'

test('a quote, its page and a comment', () => {
  expect(parseNoteBullet('‘When you want something, all the universe conspires in helping you to achieve it.’ pg. 22 : so true'))
    .toEqual({ kind: 'highlight', quote: 'When you want something, all the universe conspires in helping you to achieve it.', page: 22, note: 'so true' })
})

test('other quote marks and page spellings', () => {
  expect(parseNoteBullet('“Quote” PG 289')).toEqual({ kind: 'highlight', quote: 'Quote', page: 289, note: null })
  expect(parseNoteBullet("'plain' 105")).toEqual({ kind: 'highlight', quote: 'plain', page: 105, note: null })
  expect(parseNoteBullet('"double" p105')).toEqual({ kind: 'highlight', quote: 'double', page: 105, note: null })
  // As written in the user's Notion: a full stop after the page, and apostrophes inside the quote.
  expect(parseNoteBullet("‘Sometimes it's better to leave things as they are’ 35.")).toEqual({ kind: 'highlight', quote: "Sometimes it's better to leave things as they are", page: 35, note: null })
  expect(parseNoteBullet("‘They trust me, and they've forgotten.’ 12 : That's deep if you think of it.")).toEqual({ kind: 'highlight', quote: "They trust me, and they've forgotten.", page: 12, note: "That's deep if you think of it." })
})

test('a bullet with no quotes is a note', () => {
  expect(parseNoteBullet('Re-read the desert chapters.')).toEqual({ kind: 'note', text: 'Re-read the desert chapters.' })
})

test('an empty bullet throws (the snapshot never carries one)', () => {
  expect(() => parseNoteBullet('  ')).toThrow()
})

test('starRating counts the stars', () => {
  expect(starRating('★★★☆☆')).toBe(3)
  expect(starRating('★★★★')).toBe(4)
  expect(starRating('')).toBeNull()
  expect(starRating(null)).toBeNull()
})

test('names, authors and status', () => {
  expect(cleanName('<b>The Alchemist</b>')).toBe('The Alchemist')
  expect(cleanAuthor('[Paulo Coelho](https://www.goodreads.com/author/show/566)')).toBe('Paulo Coelho')
  expect(cleanAuthor('Joan Thatiah')).toBe('Joan Thatiah')
  expect([statusOf('To Read'), statusOf('Reading'), statusOf('Read'), statusOf(null)]).toEqual(['want', 'reading', 'finished', 'not-started'])
})

test('foldQuote ignores case, curly quotes and punctuation', () => {
  expect(foldQuote('‘And when you want something,  all the universe…’')).toBe(foldQuote('and when you want something all the universe'))
})
