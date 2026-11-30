import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Video.js takes over the <div data-vjs-player> as its player and copies the <video>'s attributes onto it with
// setAttribute, so that div's own class is replaced by "video-js". When the div was also .vjs-host (absolute,
// inset 0), the player fell into the viewer's stage as a grid item — and the stage is a 12-column .grid — so the
// video showed as a thin strip at the left. Our positioning has to live on an element Video.js doesn't touch.
const sfc = readFileSync(resolve(__dirname, '../../app/components/media/VideoPlayer.vue'), 'utf8')
const template = sfc.slice(sfc.indexOf('<template>'), sfc.lastIndexOf('</template>'))
const tags = [...template.matchAll(/<div\b([^>]*)>/g)].map(m => m[1]!)

test('the div Video.js takes over carries no class of ours', () => {
  const ingested = tags.filter(a => /\bdata-vjs-player\b/.test(a))
  expect(ingested).toHaveLength(1)
  expect(ingested[0]).not.toMatch(/\bclass=/)
})

test('the host that fills the stage is a separate element around it', () => {
  expect(tags.some(a => /class="vjs-host"/.test(a) && !/\bdata-vjs-player\b/.test(a))).toBe(true)
  expect(sfc).toMatch(/\.vjs-host\s*\{[^}]*position:\s*absolute;[^}]*inset:\s*0/)
})
