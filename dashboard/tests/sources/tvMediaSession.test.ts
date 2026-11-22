import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseMediaSessions } from '../../server/sources/tv/mediaSession'

const SPOTIFY = `    MediaSession com.spotify.tv.android/spotify-media-session (userId=0)
      package=com.spotify.tv.android
      active=true
      state=PlaybackState {state=PLAYING(3), position=12704, buffered position=0, speed=1.0, updated=8377713, actions=3669887, custom actions=[], active item id=-1, error=null}
      metadata: size=22, description=Blame It on Me, George Ezra, null`

test('the Spotify-shaped session from the TV', () => {
  expect(parseMediaSessions(SPOTIFY)).toEqual([{ pkg: 'com.spotify.tv.android', active: true, state: 'playing', positionMs: 12704, title: 'Blame It on Me', subtitle: 'George Ezra' }])
})

test('the YouTube fixture: a title with ", " survives, the paused Spotify session is read too', () => {
  const dump = readFileSync(join(__dirname, '../fixtures/tv/media-session-youtube.txt'), 'utf8')
  expect(parseMediaSessions(dump)).toEqual([
    { pkg: 'com.google.android.youtube.tv', active: true, state: 'playing', positionMs: 95310, title: 'Why Kenya Is BOOMING, Part 2', subtitle: 'Africa Explained' },
    { pkg: 'com.spotify.tv.android', active: false, state: 'paused', positionMs: 12704, title: 'Blame It on Me', subtitle: 'George Ezra' },
  ])
})

test('no metadata, no state', () => {
  expect(parseMediaSessions('      package=com.x\n      active=false\n      metadata: size=0, description=null')).toEqual([{ pkg: 'com.x', active: false, state: 'other', positionMs: null, title: null, subtitle: null }])
})
