export type NtfyAction =
  | { action: 'http', label: string, url: string, method?: 'POST', clear?: boolean }
  | { action: 'view', label: string, url: string, clear?: boolean }

export interface NtfyMessage {
  topic: string
  title: string
  message: string
  priority?: 1 | 2 | 3 | 4 | 5
  tags?: string[]
  actions?: NtfyAction[]
}

/** ntfy refused, timed out or couldn't be reached. The message is short enough to show in Settings. */
export class NtfyError extends Error {
  override name = 'NtfyError'
}

const TIMEOUT_MS = 10_000

/** Publish one message as JSON (topic in the body) with the dashboard's token. Returns ntfy's message id. */
export async function publish(
  cfg: { ntfyUrl: string, ntfyToken: string },
  msg: NtfyMessage,
  fetchImpl: typeof fetch = fetch,
): Promise<{ id: string }> {
  const ctrl = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  // The 10 s covers the whole exchange, body included, not just the headers.
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ctrl.abort()
      reject(new NtfyError("ntfy didn't answer in 10 s"))
    }, TIMEOUT_MS)
  })
  const exchange = async (): Promise<{ id: string }> => {
    let res: Response
    try {
      res = await fetchImpl(`${cfg.ntfyUrl.replace(/\/+$/, '')}/`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${cfg.ntfyToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(msg),
        signal: ctrl.signal,
      })
    } catch {
      throw new NtfyError(ctrl.signal.aborted ? "ntfy didn't answer in 10 s" : 'ntfy unreachable')
    }
    if (!res.ok) throw new NtfyError(`ntfy answered ${res.status}`)
    const body = await res.json().catch(() => null) as { id?: unknown } | null
    if (!body || typeof body.id !== 'string') throw new NtfyError('ntfy answered without a message id')
    return { id: body.id }
  }
  try {
    return await Promise.race([exchange(), timeout])
  } finally {
    clearTimeout(timer)
  }
}
