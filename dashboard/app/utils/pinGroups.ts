export type ScreenPin = { x: number; y: number; count: number }
export type PinGroup = { x: number; y: number; count: number; lead: number; members: number[] }

/**
 * Photo pins that would overlap on screen, merged into one: any two pins closer than `radiusPx` end up in
 * the same group (so a chain of near pins becomes one). Each group sits at the count-weighted centre of its
 * pins and is led by its busiest pin (whose thumbnail it shows). `members` are indexes into `pins`,
 * busiest first. Groups come out in the order of their first pin.
 */
export function groupPins(pins: ScreenPin[], radiusPx: number): PinGroup[] {
  const parent = pins.map((_, i) => i)
  const find = (i: number): number => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]!]!; i = parent[i]! }
    return i
  }
  const r2 = radiusPx * radiusPx
  for (let i = 0; i < pins.length; i++) {
    for (let j = i + 1; j < pins.length; j++) {
      const dx = pins[i]!.x - pins[j]!.x
      const dy = pins[i]!.y - pins[j]!.y
      if (dx * dx + dy * dy < r2) parent[find(j)] = find(i)
    }
  }
  const byRoot = new Map<number, number[]>()
  pins.forEach((_, i) => {
    const root = find(i)
    const list = byRoot.get(root)
    if (list) list.push(i)
    else byRoot.set(root, [i])
  })
  return [...byRoot.values()].map((idx) => {
    const members = [...idx].sort((a, b) => pins[b]!.count - pins[a]!.count || a - b)
    const count = idx.reduce((n, i) => n + pins[i]!.count, 0)
    const w = count || 1
    return {
      x: idx.reduce((n, i) => n + pins[i]!.x * pins[i]!.count, 0) / w,
      y: idx.reduce((n, i) => n + pins[i]!.y * pins[i]!.count, 0) / w,
      count,
      lead: members[0]!,
      members,
    }
  })
}
