/** What the media viewer's info panel shows for one Immich photo or video. */
export type PhotoInfo = {
  id: string
  isVideo: boolean
  /** The moment it was taken (UTC ISO). */
  takenAt: string
  fileName: string
  width: number | null
  height: number | null
  sizeBytes: number | null
  /** "Nairobi, Kenya" */
  place: string | null
  /** "Apple iPhone 15" */
  camera: string | null
  lens: string | null
  /** "f/1.8 · 1/120 s · ISO 100 · 26 mm" */
  exposure: string | null
  /** Named people only. */
  people: { id: string; name: string }[]
  durationSec: number | null
}
