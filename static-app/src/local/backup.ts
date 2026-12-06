/**
 * Backup and restore of everything this edition stores: the candidate's profile (localStorage) and every typing,
 * Word/Excel and full-exam attempt (IndexedDB), as one JSON file. Restoring checks the file before anything is changed.
 */
import { allRecords, clearStore, putRecord, replaceAll, STORES, type StoreName } from './db.ts'
import { content } from './content.ts'
import { loadProfile, saveProfile, type LocalProfile } from './profile.ts'

export const BACKUP_APP = 'ldc-practice-lab-static'
export const BACKUP_FORMAT = 1
/** Larger files are refused before parsing (a year of daily practice is a few megabytes). */
export const MAX_BACKUP_BYTES = 50 * 1024 * 1024

export interface BackupFile {
  app: typeof BACKUP_APP
  format: number
  exportedAt: string
  profile: LocalProfile
  typing: Array<{ id: string }>
  efficiency: Array<{ id: string }>
  exams: Array<{ id: string }>
}

export interface BackupCounts {
  typing: number
  efficiency: number
  exams: number
}

export async function exportBackup(): Promise<BackupFile> {
  return {
    app: BACKUP_APP,
    format: BACKUP_FORMAT,
    exportedAt: new Date().toISOString(),
    profile: loadProfile(),
    typing: await allRecords('typing'),
    efficiency: await allRecords('efficiency'),
    exams: await allRecords('exams'),
  }
}

export const backupFileName = (d = new Date()) => `ldc-practice-backup-${d.toISOString().slice(0, 10)}.json`

export class BackupError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'
const isIso = (v: unknown) => isStr(v) && !Number.isNaN(Date.parse(v))

/** Checks one record; returns a problem description or null. */
function problem(store: StoreName, r: unknown): string | null {
  if (!isObj(r) || !isStr(r.id) || !r.id) return 'a record has no id'
  if (!isStr(r.status) || !isIso(r.startedAt)) return `record ${r.id} has no status or start time`
  if (store === 'typing') {
    if (r.language !== 'hi' && r.language !== 'en') return `typing record ${r.id} has no language`
    if (!isObj(r.passage) || !isStr(r.passage.text) || !isStr(r.draftText)) return `typing record ${r.id} has no passage or text`
    if (r.result !== null && !isObj(r.result)) return `typing record ${r.id} has an unreadable result`
  } else if (store === 'efficiency') {
    if (r.application !== 'word' && r.application !== 'excel') return `Word/Excel record ${r.id} has no application`
    if (!isStr(r.paperSlug) || !content.paper(r.paperSlug)) return `Word/Excel record ${r.id} uses a paper that is not in this edition (${String(r.paperSlug)})`
    if (!Array.isArray(r.tasks)) return `Word/Excel record ${r.id} has no task results`
  } else if (!Array.isArray(r.steps)) return `exam record ${r.id} has no papers`
  return null
}

/** Parses and validates a backup file's text. Throws BackupError with a readable reason. */
export function parseBackup(text: string): BackupFile {
  if (text.length > MAX_BACKUP_BYTES) throw new BackupError('The file is too large to be a backup of this app.')
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new BackupError('The file is not valid JSON.')
  }
  if (!isObj(data) || data.app !== BACKUP_APP) throw new BackupError('This is not a backup made by LDC Practice Lab (static edition).')
  if (typeof data.format !== 'number' || data.format > BACKUP_FORMAT) throw new BackupError('This backup was made by a newer version of the app. Update the app and try again.')
  for (const s of STORES) {
    const list = data[s]
    if (!Array.isArray(list)) throw new BackupError(`The backup has no ${s} list.`)
    const ids = new Set<string>()
    for (const r of list) {
      const p = problem(s, r)
      if (p) throw new BackupError(`The backup is damaged: ${p}.`)
      const id = (r as { id: string }).id
      if (ids.has(id)) throw new BackupError(`The backup is damaged: record ${id} appears twice.`)
      ids.add(id)
    }
  }
  if (data.profile !== undefined && !isObj(data.profile)) throw new BackupError('The backup profile is unreadable.')
  return data as unknown as BackupFile
}

/**
 * Restores a validated backup. "replace" makes this browser's data identical to the backup; "merge" adds the backup's
 * attempts to the existing ones (the backup's copy wins when the same attempt is in both) and keeps the current profile.
 */
export async function importBackup(file: BackupFile, mode: 'replace' | 'merge'): Promise<BackupCounts> {
  if (mode === 'replace') {
    await replaceAll({ typing: file.typing, efficiency: file.efficiency, exams: file.exams })
    if (file.profile) {
      const d = loadProfile()
      saveProfile({ displayName: file.profile.displayName || d.displayName, createdAt: file.profile.createdAt ?? d.createdAt, profile: { ...d.profile, ...file.profile.profile } })
    }
  } else {
    for (const s of STORES) for (const r of file[s]) await putRecord(s, r)
  }
  return { typing: file.typing.length, efficiency: file.efficiency.length, exams: file.exams.length }
}

export async function recordCounts(): Promise<BackupCounts> {
  return { typing: (await allRecords('typing')).length, efficiency: (await allRecords('efficiency')).length, exams: (await allRecords('exams')).length }
}

/** Deletes every attempt (the profile is kept). */
export async function clearAllAttempts(): Promise<void> {
  for (const s of STORES) await clearStore(s)
}
