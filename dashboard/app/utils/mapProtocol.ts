import { Protocol } from 'pmtiles'

let registered = false

/** Teaches MapLibre the pmtiles:// scheme, once per page load (a second registration would throw). */
export function ensurePmtilesProtocol(addProtocol: (scheme: string, load: Protocol['tilev4']) => void) {
  if (registered) return
  registered = true
  addProtocol('pmtiles', new Protocol().tilev4)
}
