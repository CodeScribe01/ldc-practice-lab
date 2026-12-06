/** Helpers shared by the local services (ports of the API's ExamConfigService and common checks). */
import { roundHalfEven } from '../engines/typing/rounding.ts'
import { ApiError } from '../lib/api.ts'
import { content } from './content.ts'
import { loadProfile } from './profile.ts'

export const fail = (status: number, message: string, code = 'http') => new ApiError(status, code, message)

export const nowIso = () => new Date().toISOString()
export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)
export const ms = (iso: string) => Date.parse(iso)
export const addSeconds = (iso: string, s: number) => new Date(ms(iso) + s * 1000).toISOString()

/** .NET Math.Round (ties to even), so figures match the full application's. */
export const round = (v: number, digits: number) => roundHalfEven(v, digits)

/** Statuses after which an attempt can no longer change (AttemptStatus.IsFinal). */
export const isFinal = (status: string) => status !== 'in-progress'

export interface QualifyingThreshold {
  official: number
  applied: number
  relaxationApplied: boolean
}

/** ExamConfigService.ThresholdAsync: relaxation only if the candidate opted in and the category is eligible. */
export function threshold(maxMarks: number, qualifyingMarks: number): QualifyingThreshold {
  const r = content.cycle.config.relaxation
  const { profile } = loadProfile()
  if (profile.applyRelaxation && profile.category && r.upToPercent > 0 && r.categories.some((c) => c.toLowerCase() === profile.category!.toLowerCase())) {
    const applied =
      r.interpretation === 'percent-of-minimum' ? qualifyingMarks * (1 - r.upToPercent / 100) : qualifyingMarks - (maxMarks * r.upToPercent) / 100
    return { official: qualifyingMarks, applied: round(Math.max(0, applied), 4), relaxationApplied: true }
  }
  return { official: qualifyingMarks, applied: qualifyingMarks, relaxationApplied: false }
}

export function requireClientKey(key: unknown): string {
  if (typeof key !== 'string' || !key.trim() || key.length > 64) throw fail(400, 'clientKey is required (max 64 characters).', 'validation')
  return key
}

/** C# char.IsWhiteSpace for the characters that matter in typed text. */
export const isSpace = (ch: string) => /\s/u.test(ch)
