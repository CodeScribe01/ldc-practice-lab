/**
 * DevLys 010 font support.
 *
 * The font is not bundled with the app (its redistribution licence could not be confirmed). The user either has it
 * installed, or loads their own copy of the .ttf file; that copy is kept in this browser's IndexedDB only and is never
 * uploaded. Without the font, DevLys text is shown in its Unicode Devanagari reading instead (and that is stated).
 */
import { useSyncExternalStore } from 'react'

// Kruti Dev 010 maps every key to the same glyph as DevLys 010 (checked on all 94 printable keys), so it can draw DevLys text.
const FAMILY_NAMES = ['DevLys 010', 'Devlys 010', 'DevLys010', 'Devlys_010', 'Kruti Dev 010', 'KrutiDev010']
const USER_FAMILY = 'LdcUserDevlys'
const DB = 'ldc-practice-lab-fonts'
const STORE = 'fonts'
const KEY = 'devlys'

export type FontStatus = 'checking' | 'installed' | 'user-file' | 'missing'

let status: FontStatus = 'checking'
let userFileName: string | null = null
const subs = new Set<() => void>()
const set = (s: FontStatus) => {
  status = s
  subs.forEach((f) => f())
}

/** Measures whether a locally installed font draws the probe text differently from the generic fallbacks. */
function installedFamily(): string | null {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const probe = 'dsoy fgUnh Hkk"kk 1234 ;Z{k'
  const width = (font: string) => {
    ctx.font = font
    return ctx.measureText(probe).width
  }
  const baseMono = width('32px monospace')
  const baseSerif = width('32px serif')
  for (const name of FAMILY_NAMES) {
    if (width(`32px "${name}", monospace`) !== baseMono && width(`32px "${name}", serif`) !== baseSerif) return name
  }
  return null
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE)
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => resolve(null)
  })
}

async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T | undefined> {
  const db = await openDb()
  if (!db) return undefined
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const req = fn(t.objectStore(STORE))
    t.oncomplete = () => resolve(req.result as T)
    t.onerror = () => reject(t.error)
  })
}

async function registerUserFont(data: ArrayBuffer) {
  const face = new FontFace(USER_FAMILY, data)
  await face.load()
  document.fonts.add(face)
}

let initialised: Promise<void> | null = null

/** Detects the font once per page load (installed font first, then a stored user copy). */
export function initDevlysFont(): Promise<void> {
  initialised ??= (async () => {
    try {
      await document.fonts.ready
    } catch {
      /* ignore */
    }
    if (installedFamily()) {
      set('installed')
      return
    }
    try {
      const stored = await idb<{ name: string; data: ArrayBuffer }>('readonly', (s) => s.get(KEY))
      if (stored?.data) {
        await registerUserFont(stored.data)
        userFileName = stored.name
        set('user-file')
        return
      }
    } catch {
      /* a damaged stored font is treated as missing */
    }
    set('missing')
  })()
  return initialised
}

/** Loads a .ttf/.otf the user selected. Throws with a readable message when it is not a usable font file. */
export async function loadUserFont(file: File): Promise<void> {
  if (file.size > 5 * 1024 * 1024) throw new Error('That file is too large to be a font (over 5 MB).')
  const data = await file.arrayBuffer()
  try {
    await registerUserFont(data)
  } catch {
    throw new Error('The file could not be read as a font. Choose the DevLys 010 (or Kruti Dev 010) .ttf file.')
  }
  // Sanity check: DevLys draws "d" (क) much wider than a Latin "d".
  const canvas = document.createElement('canvas').getContext('2d')
  if (canvas) {
    canvas.font = `32px "${USER_FAMILY}", monospace`
    const w = canvas.measureText('dsoy').width
    canvas.font = '32px monospace'
    if (Math.abs(w - canvas.measureText('dsoy').width) < 0.5) throw new Error('This font does not look like DevLys 010.')
  }
  await idb('readwrite', (s) => s.put({ name: file.name, data }, KEY)).catch(() => undefined)
  userFileName = file.name
  set('user-file')
}

export async function removeUserFont(): Promise<void> {
  await idb('readwrite', (s) => s.delete(KEY)).catch(() => undefined)
  userFileName = null
  set(installedFamily() ? 'installed' : 'missing')
}

export function useDevlysFont() {
  const s = useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      void initDevlysFont()
      return () => subs.delete(cb)
    },
    () => status,
  )
  return { status: s, ready: s === 'installed' || s === 'user-file', userFileName }
}
