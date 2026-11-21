import { playlistFold } from '../../app/utils/music'

test('playlists fold to one row on desktop (6) and mid widths (3), two rows of 2 on phones', () => {
  expect(playlistFold(23, 'wide')).toEqual({ shown: 6, hidden: 17 })
  expect(playlistFold(23, 'mid')).toEqual({ shown: 3, hidden: 20 })
  expect(playlistFold(23, 'phone')).toEqual({ shown: 4, hidden: 19 })
})

test('nothing hidden when everything fits', () => {
  expect(playlistFold(5, 'wide')).toEqual({ shown: 5, hidden: 0 })
  expect(playlistFold(0, 'phone')).toEqual({ shown: 0, hidden: 0 })
})
