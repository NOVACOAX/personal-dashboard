// Success and failure notices as toasts (vue-sonner, mounted once in app.vue). Errors that belong to a card
// (a card failed to load) stay in that card; this is for the outcome of something the user did.
import { toast } from 'vue-sonner'

export type NotifyKind = 'ok' | 'error'

export function notify(kind: NotifyKind, text: string, opts: { undo?: () => void | Promise<void> } = {}): void {
  const undo = opts.undo
  // vue-sonner's default (~4 s) closes before Undo can be reached comfortably.
  const options = undo ? { duration: 8000, action: { label: 'Undo', onClick: () => { void undo() } } } : {}
  if (kind === 'ok') toast.success(text, options)
  else toast.error(text, options)
}

/** The readable part of a failed $fetch: the server's H3 message first, then the generic ones. */
export function errorText(e: unknown): string {
  if (typeof e === 'string') return e
  if (!e || typeof e !== 'object') return 'Something went wrong'
  const x = e as { data?: { statusMessage?: unknown; message?: unknown }; statusMessage?: unknown; message?: unknown }
  for (const v of [x.data?.statusMessage, x.statusMessage, x.data?.message, x.message]) {
    if (typeof v === 'string' && v) return v
  }
  return String(e)
}
