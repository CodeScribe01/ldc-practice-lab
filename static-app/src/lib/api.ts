/**
 * Request layer of the static edition. The pages call the same paths as in the full application (`get('/dashboard')`,
 * `post('/typing-attempts', …)`), but nothing goes over the network: every request is answered in this browser by
 * src/local/server.ts from the bundled content and the records in IndexedDB.
 */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fieldErrors: Record<string, string[]>
  readonly offline: boolean

  constructor(status: number, code: string, message: string, fieldErrors: Record<string, string[]> = {}, offline = false) {
    super(message)
    this.status = status
    this.code = code
    this.fieldErrors = fieldErrors
    this.offline = offline
  }
}

/** Clock used by the exam timers. There is no server here, so it is this device's clock (kept as a function so the
 * timer code is shared with the full application, where it is corrected to the server's clock). */
let offsetMs = 0
export const serverNow = () => Date.now() + offsetMs
export function noteServerTime(iso: string | null | undefined) {
  if (!iso) return
  const t = Date.parse(iso)
  if (!Number.isNaN(t)) offsetMs = t - Date.now()
}

let serverModule: Promise<typeof import('../local/server.ts')> | null = null
/** The local server (with the bundled papers) is loaded on the first request, not with the first page. */
const localServer = () => (serverModule ??= import('../local/server.ts'))

/** Requests run one at a time, as separate database transactions would on a server, so an autosave can never
 * interleave with the submit of the same attempt. */
let queue: Promise<unknown> = Promise.resolve()

function aborted(): DOMException {
  return new DOMException('The request was aborted.', 'AbortError')
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const method = init.method ?? (init.body !== undefined ? 'POST' : 'GET')
  if (init.signal?.aborted) throw aborted()
  // The body is copied, as serialising it for the network would, so later changes by the caller cannot leak in.
  const body = init.body === undefined ? undefined : (JSON.parse(JSON.stringify(init.body)) as unknown)
  const run = queue.then(async () => {
    const { handle } = await localServer()
    return handle(method, path, body)
  })
  queue = run.catch(() => undefined)
  const result = await run
  if (init.signal?.aborted) throw aborted()
  return result as T
}

export const get = <T>(path: string, signal?: AbortSignal) => api<T>(path, { signal })
export const post = <T>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: body ?? {} })
export const put = <T>(path: string, body?: unknown) => api<T>(path, { method: 'PUT', body: body ?? {} })
export const del = <T>(path: string) => api<T>(path, { method: 'DELETE' })

/** Stable random key for idempotent creates/submits. */
export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)
