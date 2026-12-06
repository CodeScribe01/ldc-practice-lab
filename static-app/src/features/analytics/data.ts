/** Small derivations over API data (no estimates: every value is read or re-expressed from the response). */
import type { OverallAnalytics, PaperState } from '../../lib/types.ts'
import { isoWeekMonday } from './labels.ts'

export type MarksRow = OverallAnalytics['history'][number]

export interface PaperScale {
  /** Maximum marks of the paper the latest attempt was on (an official sample can be a 5-mark paper). */
  latestMax: number
  /** Qualifying mark of the latest attempt, as sent (on latestMax's scale). */
  latestQualifying: number
  /** Qualifying mark on the paper's full scale (paper.maxMarks). */
  qualifying: number
  /** Attempts on a paper with a different maximum (not plotted on the full-scale chart). */
  otherScale: MarksRow[]
  fullScale: MarksRow[]
}

/**
 * PaperState reports latestMarks/qualifyingMarks of the latest attempt but always the paper's configured maxMarks,
 * so a 5-mark official sample would read as "5 / 25". The per-attempt history carries each attempt's own maximum.
 * Thresholds scale linearly with the maximum (ExamConfigService.ThresholdAsync), so the full-scale qualifying mark is
 * the latest threshold re-expressed on the paper's maximum.
 */
export function paperScale(paper: PaperState, history: MarksRow[] | undefined): PaperScale {
  const rows = (history ?? []).filter((h) => h.paper === paper.number)
  const last = rows.at(-1)
  const latestMax = last?.max ?? paper.maxMarks
  const qualifying = latestMax > 0 && latestMax !== paper.maxMarks ? Math.round((paper.qualifyingMarks / latestMax) * paper.maxMarks * 10000) / 10000 : paper.qualifyingMarks
  return {
    latestMax,
    latestQualifying: paper.qualifyingMarks,
    qualifying,
    otherScale: rows.filter((r) => r.max !== paper.maxMarks),
    fullScale: rows.filter((r) => r.max === paper.maxMarks),
  }
}

/** Ticks 0, 5, 10 … max for a marks axis. */
export function marksTicks(max: number): number[] {
  const step = max <= 10 ? 1 : 5
  const out: number[] = []
  for (let v = 0; v <= max + 1e-9; v += step) out.push(v)
  return out
}

export type WeekRow = OverallAnalytics['weekly'][number] & { monday: Date | null; empty?: boolean }

/**
 * The API lists only weeks with at least one session (up to the last 12 such weeks). Weeks between two listed weeks
 * that are absent had no sessions, so they are filled in as zero to keep the time axis even.
 */
export function fillWeeks(weekly: OverallAnalytics['weekly']): WeekRow[] {
  const rows: WeekRow[] = weekly.map((w) => ({ ...w, monday: isoWeekMonday(w.week) }))
  if (rows.some((r) => !r.monday)) return rows
  const out: WeekRow[] = []
  for (let i = 0; i < rows.length; i++) {
    out.push(rows[i])
    const next = rows[i + 1]
    if (!next) break
    const cur = new Date(rows[i].monday!)
    for (;;) {
      cur.setUTCDate(cur.getUTCDate() + 7)
      if (cur.getTime() >= next.monday!.getTime()) break
      out.push({ week: isoWeekLabel(cur), sessions: 0, minutes: 0, averageMarks: {}, monday: new Date(cur), empty: true })
    }
  }
  return out
}

function isoWeekLabel(monday: Date): string {
  const thursday = new Date(monday)
  thursday.setUTCDate(monday.getUTCDate() + 3)
  const year = thursday.getUTCFullYear()
  const jan1 = new Date(Date.UTC(year, 0, 1))
  const week = Math.floor((thursday.getTime() - jan1.getTime()) / 86400000 / 7) + 1
  return `${year}-W${String(week).padStart(2, '0')}`
}

/** Rounded lower bound (multiple of 5) for an accuracy axis that ends at 100. */
export function accuracyFloor(values: number[]): number {
  const min = Math.min(...values)
  return Math.max(0, Math.floor((min - 2) / 5) * 5)
}
