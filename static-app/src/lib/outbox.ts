/**
 * Offline-safe save queue.
 *
 * Every autosave and submit is first written to IndexedDB (the local backup), then sent to the API. If the browser is
 * offline or the server cannot be reached, the entry stays queued and is retried when the connection returns. The server
 * is the permanent store: entries are removed once the server has accepted them. Drafts for the same attempt replace each
 * other (only the newest matters); submits are idempotent (submissionKey), so resending one is safe.
 */
import { api, ApiError } from './api.ts'

export interface OutboxEntry {
  /** One slot per purpose, e.g. "typing:<id>:draft" or "efficiency:<id>:submit". */
  key: string
  userId: string
  method: 'PUT' | 'POST'
  path: string
  body: unknown
  /** Monotonic per attempt (drafts); lets a reloaded page pick whichever copy is newer. */
  seq: number
  createdAt: number
  tries: number
}

type ResultListener = (key: string, ok: boolean, response: unknown, error?: ApiError) => void

const DB_NAME = 'ldc-static-outbox'
const STORE = 'outbox'

let dbPromise: Promise<IDBDatabase | null> | null = null
const memory = new Map<string, OutboxEntry>() // fallback when IndexedDB is unavailable (private mode, tests)
let currentUser: string | null = null
let pendingCount = 0
let flushing: Promise<void> | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()
const resultListeners = new Set<ResultListener>()

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  dbPromise ??= new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'key' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null)
    req.onblocked = () => resolve(null)
  })
  return dbPromise
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        if (!db) return resolve(undefined)
        const t = db.transaction(STORE, mode)
        const r = run(t.objectStore(STORE))
        t.oncomplete = () => resolve(r.result)
        t.onerror = () => reject(t.error)
        t.onabort = () => reject(t.error)
      }),
  )
}

async function allEntries(): Promise<OutboxEntry[]> {
  const db = await openDb()
  if (!db) return [...memory.values()]
  return ((await tx('readonly', (s) => s.getAll() as IDBRequest<OutboxEntry[]>)) ?? []) as OutboxEntry[]
}

async function putEntry(e: OutboxEntry) {
  const db = await openDb()
  if (!db) memory.set(e.key, e)
  else await tx('readwrite', (s) => s.put(e))
}

/** Deletes the entry only if it is still the one that was sent (a newer draft may have replaced it meanwhile). */
async function deleteIfSame(e: OutboxEntry) {
  const db = await openDb()
  if (!db) {
    const cur = memory.get(e.key)
    if (cur && cur.createdAt === e.createdAt && cur.seq === e.seq) memory.delete(e.key)
    return
  }
  const cur = (await tx('readonly', (s) => s.get(e.key) as IDBRequest<OutboxEntry | undefined>)) as OutboxEntry | undefined
  if (cur && cur.createdAt === e.createdAt && cur.seq === e.seq) await tx('readwrite', (s) => s.delete(e.key))
}

async function refreshCount() {
  const all = await allEntries()
  const n = all.filter((e) => !currentUser || e.userId === currentUser).length
  if (n !== pendingCount) {
    pendingCount = n
    listeners.forEach((l) => l())
  }
}

export function subscribeOutbox(cb: () => void) {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

export function outboxStatus() {
  return { pending: pendingCount }
}

/** Notified for every entry the server answered (accepted or rejected). */
export function onOutboxResult(cb: ResultListener) {
  resultListeners.add(cb)
  return () => {
    resultListeners.delete(cb)
  }
}

/** Only the signed-in user's entries are sent (another account on the same browser keeps its own queue). */
export function setOutboxUser(userId: string | null) {
  currentUser = userId
  void refreshCount()
  if (userId) void flushOutbox()
}

/** The queued entry for a slot, if any (used to restore unsent work after a reload). */
export async function pendingEntry(key: string): Promise<OutboxEntry | undefined> {
  const db = await openDb()
  if (!db) return memory.get(key)
  return (await tx('readonly', (s) => s.get(key) as IDBRequest<OutboxEntry | undefined>)) as OutboxEntry | undefined
}

/** Stores the entry locally and tries to send it. Resolves once it is stored (not when it is sent). */
export async function enqueue(entry: Omit<OutboxEntry, 'createdAt' | 'tries' | 'userId'> & { userId?: string }) {
  const e: OutboxEntry = { ...entry, userId: entry.userId ?? currentUser ?? 'anonymous', createdAt: Date.now(), tries: 0 }
  try {
    await putEntry(e)
  } catch {
    memory.set(e.key, e)
  }
  await refreshCount()
  void flushOutbox()
}

/**
 * Sends the entry now and waits for the answer. Returns `{ queued: true }` when the network is down (the entry stays
 * queued and is sent later); throws the ApiError when the server rejected it.
 */
export async function sendNow<T>(entry: Omit<OutboxEntry, 'createdAt' | 'tries' | 'userId'>): Promise<{ queued: false; response: T } | { queued: true }> {
  await enqueue(entry)
  const k = entry.key + '#' + entry.seq
  await flushOutbox()
  // A pass that was already running may have started before this entry was stored: run one more.
  if (!answered.has(k)) await flushOutbox()
  const outcome = answered.get(k)
  if (!outcome) return { queued: true }
  if (!outcome.ok) throw outcome.error
  return { queued: false, response: outcome.response as T }
}

const answered = new Map<string, { ok: true; response: unknown } | { ok: false; error: ApiError }>()
function remember(key: string, v: { ok: true; response: unknown } | { ok: false; error: ApiError }) {
  answered.set(key, v)
  if (answered.size > 50) answered.delete(answered.keys().next().value!)
}

function scheduleRetry(ms: number) {
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = setTimeout(() => {
    retryTimer = null
    void flushOutbox()
  }, ms)
}

export function flushOutbox(): Promise<void> {
  flushing ??= (async () => {
    try {
      const entries = (await allEntries())
        .filter((e) => e.userId === currentUser)
        .sort((a, b) => (a.key.endsWith(':submit') === b.key.endsWith(':submit') ? a.createdAt - b.createdAt : a.key.endsWith(':submit') ? 1 : -1))
      for (const e of entries) {
        try {
          const res = await api<unknown>(e.path, { method: e.method, body: e.body })
          remember(e.key + '#' + e.seq, { ok: true, response: res })
          await deleteIfSame(e)
          resultListeners.forEach((l) => l(e.key, true, res))
        } catch (err) {
          const apiErr = err instanceof ApiError ? err : new ApiError(0, 'offline', String(err), {}, true)
          if (apiErr.offline || apiErr.status >= 500 || apiErr.status === 429) {
            await putEntry({ ...e, tries: e.tries + 1 }).catch(() => undefined)
            scheduleRetry(Math.min(60_000, 2_000 * 2 ** Math.min(e.tries, 5)))
            break // keep order: stop at the first entry that could not be sent
          }
          // Rejected by the server (validation, not found, conflict): sending it again cannot succeed.
          await deleteIfSame(e)
          remember(e.key + '#' + e.seq, { ok: false, error: apiErr })
          resultListeners.forEach((l) => l(e.key, false, null, apiErr))
        }
      }
    } finally {
      flushing = null
      await refreshCount()
    }
  })()
  return flushing
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void flushOutbox())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void flushOutbox()
  })
}
