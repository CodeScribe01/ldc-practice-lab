/**
 * HTTP client for the ASP.NET Core API (same origin; cookie authentication).
 * Unsafe requests carry the anti-forgery token in X-XSRF-TOKEN (double-submit cookie issued by GET /api/auth/csrf).
 * The token is bound to the signed-in user, so it is refreshed after login/logout and retried once on a "csrf" error.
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

/**
 * Where the API is. Empty (the default) = the same origin as the app, which is how the API serves the built frontend.
 * A GitHub Pages build sets VITE_API_BASE_URL to the API's own origin (e.g. https://ldc-api.example.net); requests then
 * carry credentials cross-site and the API must list the Pages origin in Cors:AllowedOrigins.
 */
export const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').trim().replace(/\/+$/, '')
export const apiCredentials: RequestCredentials = API_BASE ? 'include' : 'same-origin'
/** Absolute URL of an API path such as "/admin/files/3". */
export const apiUrl = (path: string) => `${API_BASE}/api${path}`

let csrfToken: string | null = null
let csrfPromise: Promise<string> | null = null

function readCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/[.$?*|{}()[\]\\/+^]/g, '\\$&') + '=([^;]*)'))
  return m ? decodeURIComponent(m[1]) : null
}

export async function refreshCsrf(): Promise<string> {
  csrfPromise ??= fetch(apiUrl('/auth/csrf'), { credentials: apiCredentials, cache: 'no-store' })
    .then(async (r) => {
      const body = (await r.json()) as { token?: string }
      csrfToken = body.token ?? readCookie('XSRF-TOKEN')
      if (!csrfToken) throw new ApiError(r.status, 'csrf', 'Could not obtain a security token.')
      return csrfToken
    })
    .finally(() => {
      csrfPromise = null
    })
  return csrfPromise
}

/** Server clock offset (server - client, ms), updated from Date headers; used for exam timers. */
let serverOffsetMs = 0
let preciseSync = false
export const serverNow = () => Date.now() + serverOffsetMs
/** Records a precise server timestamp (ISO, from an API response body such as serverNow). */
export function noteServerTime(iso: string | null | undefined) {
  if (!iso) return
  const t = Date.parse(iso)
  if (!Number.isNaN(t)) {
    serverOffsetMs = t - Date.now()
    preciseSync = true
  }
}
function noteHttpDate(header: string | null) {
  // The Date header has 1-second resolution: only used until a precise timestamp arrives.
  if (!header || preciseSync) return
  const t = Date.parse(header)
  if (!Number.isNaN(t)) serverOffsetMs = t + 500 - Date.now()
}

async function parseError(r: Response): Promise<ApiError> {
  let body: Record<string, unknown> = {}
  try {
    body = (await r.json()) as Record<string, unknown>
  } catch {
    /* not JSON */
  }
  // ProblemDetails validation errors are keyed by field; some endpoints return a plain list of messages instead.
  const listErrors = Array.isArray(body.errors) ? (body.errors as unknown[]).map(String) : null
  const errors = listErrors ? {} : ((body.errors as Record<string, string[]> | undefined) ?? {})
  const firstFieldError = listErrors ? listErrors.join(' ') : Object.values(errors)[0]?.[0]
  const message =
    (body.message as string | undefined) ??
    firstFieldError ??
    (body.title as string | undefined) ??
    (r.status === 401 ? 'Please sign in.' : r.status === 403 ? 'You do not have access to this.' : r.status === 429 ? 'Too many requests. Please wait a moment.' : `Request failed (${r.status}).`)
  return new ApiError(r.status, (body.error as string | undefined) ?? (r.status === 400 && body.errors ? 'validation' : 'http'), message, errors)
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal; form?: FormData } = {}): Promise<T> {
  const method = init.method ?? (init.body !== undefined || init.form ? 'POST' : 'GET')
  const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(method)
  for (let attempt = 0; attempt < 2; attempt++) {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (init.body !== undefined) headers['Content-Type'] = 'application/json'
    if (unsafe) headers['X-XSRF-TOKEN'] = csrfToken ?? (await refreshCsrf())
    let r: Response
    try {
      r = await fetch(apiUrl(path), {
        method,
        headers,
        credentials: apiCredentials,
        body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
        signal: init.signal,
        cache: 'no-store',
      })
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e
      throw new ApiError(0, 'offline', 'No connection to the server. Your work is kept on this device and will be sent when you are back online.', {}, true)
    }
    noteHttpDate(r.headers.get('Date'))
    if (r.ok) {
      if (r.status === 204) return undefined as T
      const text = await r.text()
      return (text ? JSON.parse(text) : undefined) as T
    }
    const err = await parseError(r)
    if (err.code === 'csrf' && attempt === 0) {
      csrfToken = null
      await refreshCsrf()
      continue
    }
    throw err
  }
  throw new ApiError(400, 'csrf', 'Security token missing or expired. Refresh and try again.')
}

export const get = <T>(path: string, signal?: AbortSignal) => api<T>(path, { signal })
export const post = <T>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: body ?? {} })
export const put = <T>(path: string, body?: unknown) => api<T>(path, { method: 'PUT', body: body ?? {} })
export const del = <T>(path: string) => api<T>(path, { method: 'DELETE' })

/** Stable random key for idempotent creates/submits. */
export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)
