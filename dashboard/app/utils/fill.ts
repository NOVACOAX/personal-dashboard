// What "Fill from Open Library" did, in words for the toast.
const LABELS = {
  openLibraryKey: 'Open Library link', authors: 'author', year: 'year', pages: 'page count',
  genres: 'genres', cover: 'cover', description: 'description',
} satisfies Record<string, string>

/** "a", "a and b", "a, b and c". */
export function joinAnd(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`
}

export function fillMessage(r: { matched: boolean; filled: string[] }): string {
  if (!r.matched) return "Open Library doesn't know this book"
  if (!r.filled.length) return 'Nothing to fill: every detail already has a value'
  return `Filled the ${joinAnd(r.filled.map(f => (LABELS as Record<string, string>)[f] ?? f))} from Open Library`
}
