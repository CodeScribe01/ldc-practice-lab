/** Readable labels and link targets for the analytics pages (non-component helpers). */
import type { HistoryItem, ResumeItem } from '../../lib/types.ts'

/** camelCase / kebab-case code → "Sentence case" (fallback for codes the app does not know yet). */
export function humanize(code: string): string {
  const words = code
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_.]+/g, ' ')
    .trim()
    .toLowerCase()
  return words ? words[0].toUpperCase() + words.slice(1) : code
}

/** Typing error classes (keys of errorTotals / errorCounts, as sent by the API). */
export const typingErrorLabels: Record<string, { label: string; hint: string }> = {
  spelling: { label: 'Spelling / wrong word', hint: 'A word typed differently from the passage.' },
  matra: { label: 'Matra (vowel sign)', hint: 'Only a vowel sign or anusvara differs.' },
  case: { label: 'Capitalisation', hint: 'Only upper/lower case differs.' },
  punctuation: { label: 'Punctuation', hint: 'Only punctuation differs.' },
  spacing: { label: 'Spacing (joined or split words)', hint: 'Two words typed as one, or one word split in two.' },
  omission: { label: 'Missed word', hint: 'A passage word that was skipped.' },
  extraWord: { label: 'Extra word', hint: 'A word that is not in the passage.' },
  repeatedWord: { label: 'Repeated word', hint: 'The same word typed twice.' },
  repeatedKeystroke: { label: 'Repeated keystroke', hint: 'A key pressed twice inside a word.' },
}

export const typingErrorLabel = (k: string) => typingErrorLabels[k]?.label ?? humanize(k)

/** Integrity flag stored with the error counts: text appeared without the keystrokes needed to type it. */
export const INTEGRITY_FLAG = 'integrityInsufficientKeystrokes'

/** Efficiency problem categories (AnalyticsService.ProblemCode + void reasons). */
export const problemLabels: Record<string, { label: string; hint: string }> = {
  'formula-missing': { label: 'Value typed instead of a formula', hint: 'Formula marks are not given for typed values.' },
  'wrong-function': { label: 'Wrong function', hint: 'A different function from the one asked for.' },
  'wrong-reference': { label: 'Wrong cell references', hint: 'Including absolute ($) references that did not adjust when filled.' },
  'fill-handle': { label: 'Formula not filled down', hint: 'The formula was not copied to every cell of the range.' },
  'wrong-result': { label: 'Wrong result', hint: 'The calculated result does not match.' },
  'range-selection': { label: 'Wrong or partial selection', hint: 'Applied to only part of the target, or to a different range.' },
  'not-applied': { label: 'Not applied', hint: 'The requested change was not made.' },
  'content-modified': { label: 'Content changed (task voided)', hint: 'The given text or table was edited, so the task earned no marks.' },
  'unrequested-formatting': { label: 'Formatting not asked for (task voided)', hint: 'Extra formatting on the target voided the task.' },
  other: { label: 'Other', hint: 'For example: the target text was not found, or the text differs.' },
}

export const problemLabel = (k: string) => problemLabels[k]?.label ?? humanize(k)

const modeLabels: Record<string, string> = {
  learning: 'Learning',
  practice: 'Practice',
  timed: 'Timed',
  exam: 'Exam',
  guided: 'Guided practice',
  lesson: 'Lesson',
}
export const modeLabel = (m: string) => modeLabels[m] ?? humanize(m)

export const typeLabels: Record<HistoryItem['type'], string> = {
  typing: 'Typing',
  word: 'Word',
  excel: 'Excel',
  exam: 'Full exam',
}

export function historyTypeLabel(it: Pick<HistoryItem, 'type' | 'language'>): string {
  if (it.type === 'typing') return it.language === 'hi' ? 'Hindi typing' : it.language === 'en' ? 'English typing' : 'Typing'
  return typeLabels[it.type] ?? humanize(it.type)
}

/** Where a finished attempt's result lives. */
export function resultLink(it: Pick<HistoryItem, 'type' | 'id'>): string {
  if (it.type === 'typing') return `/typing/result/${it.id}`
  if (it.type === 'exam') return `/exam/${it.id}/result`
  return `/efficiency/${it.id}/result`
}

/** Where an unfinished attempt continues. */
export function resumeLink(it: Pick<ResumeItem, 'kind' | 'id'>): string {
  if (it.kind === 'typing') return `/typing/session/${it.id}`
  if (it.kind === 'exam') return `/exam/${it.id}`
  return `/efficiency/${it.id}`
}

export const paperHubLink: Record<number, string> = { 1: '/practice/hi', 2: '/practice/en', 3: '/practice/word', 4: '/practice/excel' }

/** What counts towards a paper's status (AnalyticsService.PaperStatus). */
export const paperBasis: Record<number, string> = {
  1: 'full-length timed and exam attempts',
  2: 'full-length timed and exam attempts',
  3: 'submitted Word papers (guided and exam)',
  4: 'submitted Excel papers (guided and exam)',
}

export const paperBasisShort: Record<number, string> = { 1: 'timed/exam', 2: 'timed/exam', 3: 'guided + exam', 4: 'guided + exam' }

/** How paper status is computed, said once per page. */
export const PAPER_STATUS_NOTE =
  'Typing papers count full-length timed and exam attempts; Word and Excel count every submitted paper (guided and exam). Average is the mean of the last 5 attempts as a share of maximum marks; change is the average of recent attempts minus that of earlier ones.'

/** ISO week "2026-W49" → the Monday it starts on (UTC). */
export function isoWeekMonday(week: string): Date | null {
  const m = /^(\d{4})-W(\d{2})$/.exec(week)
  if (!m) return null
  const year = Number(m[1])
  const w = Number(m[2])
  const jan4 = new Date(Date.UTC(year, 0, 4))
  const day = jan4.getUTCDay() || 7
  const monday = new Date(jan4)
  monday.setUTCDate(jan4.getUTCDate() - day + 1 + (w - 1) * 7)
  return monday
}

export function shortDay(d: Date | string): string {
  const date = typeof d === 'string' ? new Date(d.length === 10 ? d + 'T00:00:00Z' : d) : d
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}
