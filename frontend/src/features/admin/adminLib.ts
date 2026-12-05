/** Non-visual helpers shared by the administrator screens: labels, query keys, JSON and file utilities. */
import { useEffect, useState } from 'react'
import { apiCredentials, apiUrl } from '../../lib/api.ts'

// ------------------------------------------------------------------------------------------ Authenticity

/** The API stores independent practice content as "PracticeExercise" (Data/Entities.cs, Authenticity.All), shown as "Independent practice". */
export const PRACTICE_AUTHENTICITY = 'PracticeExercise'

export interface AuthenticityInfo {
  value: string
  short: string
  label: string
  tone: 'good' | 'info' | 'brand' | 'neutral'
}

export const AUTHENTICITY: AuthenticityInfo[] = [
  { value: 'OfficialOriginal', short: 'Official original', label: 'Official original — board-issued document', tone: 'good' },
  { value: 'VerifiedTranscription', short: 'Verified transcription', label: 'Verified transcription — typed from an official source, checked', tone: 'info' },
  { value: 'ModelPaper', short: 'Model paper', label: 'Model paper — newly generated, not a previous-year paper', tone: 'brand' },
  { value: PRACTICE_AUTHENTICITY, short: 'Independent practice', label: 'Independent practice', tone: 'neutral' },
]

export function authenticityInfo(value: string | null | undefined): AuthenticityInfo {
  const v = value === 'IndependentPractice' ? PRACTICE_AUTHENTICITY : value
  return AUTHENTICITY.find((a) => a.value === v) ?? { value: value ?? '', short: value || 'Unknown', label: `Unknown authenticity "${value ?? ''}"`, tone: 'neutral' }
}

/** Official and transcribed content must cite a source (the API enforces this). */
export const needsSource = (authenticity: string) => authenticity === 'OfficialOriginal' || authenticity === 'VerifiedTranscription'

export const PAPER_TYPES: Array<{ value: string; label: string; hint: string }> = [
  { value: 'PreviousYear', label: 'Previous-year paper', hint: 'Only an official original or a verified transcription.' },
  { value: 'OfficialSample', label: 'Official sample', hint: 'Sample questions published by the board.' },
  { value: 'Model', label: 'Model paper', hint: 'Newly written in the exam pattern; authenticity must be ModelPaper.' },
  { value: 'Practice', label: 'Practice', hint: 'Exercises written for this app.' },
]

export const paperTypeLabel = (v: string) => PAPER_TYPES.find((p) => p.value === v)?.label ?? v

export const SOURCE_KINDS: Array<{ value: string; label: string }> = [
  { value: 'OfficialNotice', label: 'Official notice' },
  { value: 'OfficialPaper', label: 'Official paper (board-issued document)' },
  { value: 'OfficialSample', label: 'Official sample' },
  { value: 'IndependentTranscription', label: 'Independent transcription (not board-issued)' },
  { value: 'Original', label: 'Original content' },
  { value: 'Other', label: 'Other' },
]

export const sourceKindLabel = (v: string) => SOURCE_KINDS.find((k) => k.value === v)?.label ?? v

export const LESSON_TRACKS: Array<{ value: string; label: string }> = [
  { value: 'typing-hi', label: 'Hindi typing' },
  { value: 'typing-en', label: 'English typing' },
  { value: 'word', label: 'Word' },
  { value: 'excel', label: 'Excel' },
]

export const DIFFICULTIES = ['beginner', 'intermediate', 'advanced']

// ------------------------------------------------------------------------------------------ Query keys

export const qk = {
  all: ['admin'] as const,
  stats: ['admin', 'stats'] as const,
  papers: ['admin', 'papers'] as const,
  paperList: (generated: boolean, q: string) => ['admin', 'papers', 'list', { generated, q }] as const,
  paperJson: (slug: string) => ['admin', 'papers', 'json', slug] as const,
  passages: ['admin', 'passages'] as const,
  lessons: ['admin', 'lessons'] as const,
  sources: ['admin', 'sources'] as const,
  cycles: ['admin', 'exam-cycles'] as const,
  users: ['admin', 'users'] as const,
  userPage: (q: string, page: number) => ['admin', 'users', { q, page }] as const,
}

// ------------------------------------------------------------------------------------------ JSON and files

export type JsonParse = { ok: true; value: unknown } | { ok: false; error: string }

export function parseJson(text: string): JsonParse {
  if (!text.trim()) return { ok: false, error: 'The editor is empty.' }
  try {
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

export const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export const pretty = (v: unknown) => JSON.stringify(v, null, 2)

export function downloadText(fileName: string, text: string, type = 'application/json') {
  downloadBlob(fileName, new Blob([text], { type }))
}

/**
 * Downloads a file the API serves to administrators. Fetched with the session's credentials, not opened as a link:
 * when the app runs on another site (GitHub Pages) a plain link would open the API as a new top-level site, where
 * the partitioned session cookie is not sent.
 */
export async function downloadApiFile(path: string, fileName: string) {
  const res = await fetch(apiUrl(path), { credentials: apiCredentials })
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}).`)
  downloadBlob(fileName, await res.blob())
}

function downloadBlob(fileName: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'))
    reader.readAsText(file, 'utf-8')
  })
}

/** Same rule as the server (whitespace-separated tokens). */
export const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length

/** "doubleSpacePolicyVerified" -> "Double space policy verified" */
export function humanize(key: string): string {
  const s = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()
}

export const codepoint = (ch: string) => 'U+' + (ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}
