/**
 * Permanent storage for the candidate's attempts: one IndexedDB database with a store per record type.
 * Every record is keyed by `id`. Data volumes for one candidate are small (hundreds of attempts), so queries load a
 * store and filter in memory. When IndexedDB is unavailable (some private windows, tests) an in-memory map is used and
 * the app says so on the Settings page.
 */
export const DB_NAME = 'ldc-static'
export const STORES = ['typing', 'efficiency', 'exams'] as const
export type StoreName = (typeof STORES)[number]

let dbPromise: Promise<IDBDatabase | null> | null = null
const memory: Record<StoreName, Map<string, unknown>> = { typing: new Map(), efficiency: new Map(), exams: new Map() }

function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  dbPromise ??= new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null)
    req.onblocked = () => resolve(null)
  })
  return dbPromise
}

/** True when records are kept only in memory (they would be lost on reload). */
export async function isMemoryOnly(): Promise<boolean> {
  return (await open()) === null
}

function run<T>(store: StoreName, mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return open().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        if (!db) return resolve(undefined)
        const t = db.transaction(store, mode)
        const r = op(t.objectStore(store))
        t.oncomplete = () => resolve(r ? r.result : undefined)
        t.onerror = () => reject(t.error)
        t.onabort = () => reject(t.error ?? new Error('Storage transaction aborted.'))
      }),
  )
}

export async function getRecord<T>(store: StoreName, id: string): Promise<T | undefined> {
  if (!(await open())) return structuredClone(memory[store].get(id) as T | undefined)
  return (await run(store, 'readonly', (s) => s.get(id) as IDBRequest<T | undefined>)) as T | undefined
}

export async function allRecords<T>(store: StoreName): Promise<T[]> {
  if (!(await open())) return [...memory[store].values()].map((v) => structuredClone(v) as T)
  return ((await run(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>)) ?? []) as T[]
}

export async function putRecord<T extends { id: string }>(store: StoreName, record: T): Promise<void> {
  if (!(await open())) {
    memory[store].set(record.id, structuredClone(record))
    return
  }
  await run(store, 'readwrite', (s) => s.put(record))
}

export async function clearStore(store: StoreName): Promise<void> {
  if (!(await open())) {
    memory[store].clear()
    return
  }
  await run(store, 'readwrite', (s) => s.clear())
}

/** Replaces every store's contents in one transaction (used by backup import). */
export async function replaceAll(data: Record<StoreName, Array<{ id: string }>>): Promise<void> {
  const db = await open()
  if (!db) {
    for (const s of STORES) {
      memory[s].clear()
      for (const r of data[s]) memory[s].set(r.id, structuredClone(r))
    }
    return
  }
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction([...STORES], 'readwrite')
    for (const s of STORES) {
      const os = t.objectStore(s)
      os.clear()
      for (const r of data[s]) os.put(r)
    }
    t.oncomplete = () => resolve()
    t.onerror = () => reject(t.error)
    t.onabort = () => reject(t.error ?? new Error('Import aborted.'))
  })
}

/** Asks the browser not to evict this site's storage under pressure (best effort; some browsers ask the user). */
export async function requestPersistence(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return null
  }
}
