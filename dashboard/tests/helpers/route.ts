/**
 * Runs a Nitro route handler in a test: Nitro's auto-imported helpers are stubbed on globalThis,
 * and the route gets a plain event carrying `params` and `body`. Mock `server/db/client` in the test file.
 */
type FakeEvent = { params: Record<string, string>; body?: unknown; query?: Record<string, string>; context?: Record<string, unknown> }
export type RouteError = Error & { statusCode: number; statusMessage: string }

const g = globalThis as Record<string, unknown>
g.defineEventHandler = (fn: unknown) => fn
g.createError = (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o)
g.getValidatedRouterParams = async (e: FakeEvent, parse: (v: unknown) => unknown) => parse(e.params)
g.readValidatedBody = async (e: FakeEvent, parse: (v: unknown) => unknown) => parse(e.body)
g.getValidatedQuery = async (e: FakeEvent, parse: (v: unknown) => unknown) => parse(e.query ?? {})
g.getQuery = (e: FakeEvent) => e.query ?? {}
g.readBody = async (e: FakeEvent) => e.body
g.getRouterParam = (e: FakeEvent, name: string) => e.params[name]
g.setResponseStatus = () => {}

export async function callRoute<T = unknown>(path: string, e: FakeEvent): Promise<T> {
  const mod = await import(path) as { default: (e: FakeEvent) => Promise<T> }
  return mod.default(e)
}

/** The status a route threw, or 200 when it returned. */
export async function statusOf(p: Promise<unknown>): Promise<number> {
  try { await p; return 200 } catch (e) { return (e as RouteError).statusCode ?? 500 }
}
