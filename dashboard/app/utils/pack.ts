import { hierarchy, pack } from 'd3-hierarchy'

export type PackedFile = { path: string; label: string; seconds: number; x: number; y: number; r: number }

const LABEL_MAX = 22

/** The last path segment, shortened to 22 characters with an ellipsis. */
export function fileLabel(path: string): string {
  const name = path.split(/[\\/]/).filter(Boolean).pop() ?? path
  return name.length > LABEL_MAX ? `${name.slice(0, LABEL_MAX)}…` : name
}

/**
 * The files bubble chart's layout: the top `max` files by time packed as circles (area ∝ time) that never
 * overlap, inside a width × height box.
 */
export function packFiles(files: { path: string; seconds: number }[], width: number, height: number, max = 40): PackedFile[] {
  const top = files.filter(f => f.seconds > 0).sort((a, b) => b.seconds - a.seconds).slice(0, max)
  if (!top.length || width <= 0 || height <= 0) return []
  type Node = { path?: string; seconds?: number; children?: Node[] }
  const root = hierarchy<Node>({ children: top }).sum(d => d.seconds ?? 0)
  const packed = pack<Node>().size([width, height]).padding(3)(root)
  return packed.leaves().map(n => ({ path: n.data.path!, label: fileLabel(n.data.path!), seconds: n.data.seconds!, x: n.x, y: n.y, r: n.r }))
}
