/**
 * The exam window from the cycle's free-text dates ("21–24, 26, 28 and 29 December 2026"). The text comes from the
 * administrator's configuration; when it cannot be read as dates the caller shows the text as it is and no countdown.
 */
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

export interface ExamWindow {
  /** First and last examination day, local midnight. */
  first: Date
  last: Date
}

/** "December", "Dec", "Dec." or "Sept" → 11 / 8; anything else → -1. */
function monthIndex(word: string) {
  const w = word.toLowerCase().replace(/\.$/, '')
  return w.length < 3 ? -1 : MONTHS.findIndex((m) => m.startsWith(w))
}

/** A real calendar date or null (31 February is not). */
function date(y: number, m: number, d: number) {
  const v = new Date(y, m, d)
  return v.getFullYear() === y && v.getMonth() === m && v.getDate() === d ? v : null
}

/**
 * Reads "21–24, 26, 28 and 29 December 2026", "21 December 2026 to 2 January 2027", "2026-12-21" or "21/12/2026".
 * Every day number belongs to the next month-and-year after it. Returns null when no complete date is found.
 */
export function parseExamWindow(text: string | null | undefined): ExamWindow | null {
  if (!text) return null
  const days: Array<Date | null> = []

  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) days.push(date(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  for (const m of text.matchAll(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g)) days.push(date(Number(m[3]), Number(m[2]) - 1, Number(m[1])))

  if (days.length === 0) {
    // Tokens in order: day numbers wait for the next "Month YYYY".
    const tokens = text.match(/\d{4}|\d{1,2}|[A-Za-z]+\.?/g) ?? []
    let pending: number[] = []
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i]
      if (/^\d{1,2}$/.test(t)) {
        pending.push(Number(t))
        continue
      }
      const month = /^[A-Za-z]/.test(t) ? monthIndex(t) : -1
      if (month >= 0) {
        const yearToken = tokens.slice(i + 1).find((x) => /^\d{4}$/.test(x) || /^\d{1,2}$/.test(x))
        if (yearToken && /^\d{4}$/.test(yearToken)) {
          for (const d of pending) days.push(date(Number(yearToken), month, d))
        }
        pending = []
      }
    }
  }

  const valid = days.filter((d): d is Date => d !== null)
  if (valid.length === 0) return null
  valid.sort((a, b) => a.getTime() - b.getTime())
  return { first: valid[0], last: valid[valid.length - 1] }
}

const DAY = 86_400_000

function midnight(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

export type WindowStatus = { state: 'before'; days: number } | { state: 'during' } | { state: 'after' }

/** Whole calendar days until the first exam day (0 on the day itself, which counts as "during"). */
export function windowStatus(w: ExamWindow, now = new Date()): WindowStatus {
  const today = midnight(now).getTime()
  if (today < w.first.getTime()) return { state: 'before', days: Math.round((w.first.getTime() - today) / DAY) }
  if (today <= w.last.getTime()) return { state: 'during' }
  return { state: 'after' }
}

/** "21–29 Dec 2026" style label for the window. */
export function windowLabel(w: ExamWindow) {
  const f = w.first
  const l = w.last
  const mon = (d: Date) => d.toLocaleString('en-IN', { month: 'short' })
  if (f.getTime() === l.getTime()) return `${f.getDate()} ${mon(f)} ${f.getFullYear()}`
  if (f.getFullYear() === l.getFullYear() && f.getMonth() === l.getMonth()) return `${f.getDate()}–${l.getDate()} ${mon(l)} ${l.getFullYear()}`
  if (f.getFullYear() === l.getFullYear()) return `${f.getDate()} ${mon(f)} – ${l.getDate()} ${mon(l)} ${l.getFullYear()}`
  return `${f.getDate()} ${mon(f)} ${f.getFullYear()} – ${l.getDate()} ${mon(l)} ${l.getFullYear()}`
}

export function countdownText(s: WindowStatus) {
  if (s.state === 'during') return 'Exam window is open'
  if (s.state === 'after') return 'Exam window has ended'
  return s.days === 1 ? '1 day to go' : `${s.days} days to go`
}
