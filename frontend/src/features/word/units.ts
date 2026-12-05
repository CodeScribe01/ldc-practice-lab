/** Unit conversion and measurement helpers. The stored document uses points everywhere. */

export const PT_PER_CM = 72 / 2.54
export const PT_PER_INCH = 72
/** CSS pixels per point (96 dpi). */
export const PX_PER_PT = 4 / 3
/** Word's default tab stop / indent step: 1.27 cm = 0.5 inch = 36 pt. */
export const INDENT_STEP_PT = 36

export function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export function cmToPt(cm: number): number {
  return round2(cm * PT_PER_CM)
}

export function ptToCm(pt: number): number {
  return round2(pt / PT_PER_CM)
}

export function ptToPx(pt: number): number {
  return pt * PX_PER_PT
}

/** "1.50" -> "1.5", "2.00" -> "2". */
export function formatNumber(n: number, maxDecimals = 2): string {
  if (!Number.isFinite(n)) return ''
  const f = 10 ** maxDecimals
  return String(Math.round(n * f) / f)
}

export type MeasureUnit = 'cm' | 'pt' | 'none'

/**
 * Parses what a user types in a Word spin box ("1.5", "1.5 cm", "15 mm", "0.5\"", "12 pt") and returns the value
 * in the box's own unit, or null when it is not a number.
 */
export function parseMeasure(text: string, unit: MeasureUnit): number | null {
  const m = /^\s*(-?\d*(?:[.,]\d+)?)\s*(cm|mm|pt|in|inch|"|li|lines?)?\s*$/i.exec(text)
  if (!m || m[1] === '' || m[1] === '-') return null
  const n = Number(m[1].replace(',', '.'))
  if (!Number.isFinite(n)) return null
  const u = (m[2] ?? '').toLowerCase()
  if (!u || unit === 'none' || u === 'li' || u.startsWith('line')) return n
  let pt: number
  if (u === 'cm') pt = n * PT_PER_CM
  else if (u === 'mm') pt = (n / 10) * PT_PER_CM
  else if (u === 'pt') pt = n
  else pt = n * PT_PER_INCH
  return unit === 'cm' ? round2(pt / PT_PER_CM) : round2(pt)
}

// ------------------------------------------------------------------------------------------ Page

export interface PageSizeInfo {
  w: number
  h: number
  label: string
}

/** Paper sizes in points (portrait). */
export const PAGE_SIZES: Record<string, PageSizeInfo> = {
  A4: { w: 595, h: 842, label: '21 cm x 29.7 cm' },
  Letter: { w: 612, h: 792, label: '21.59 cm x 27.94 cm' },
  Legal: { w: 612, h: 1008, label: '21.59 cm x 35.56 cm' },
  A5: { w: 420, h: 595, label: '14.8 cm x 21 cm' },
}

export function pageDimensions(size: string, orientation: string): { w: number; h: number } {
  const s = PAGE_SIZES[size] ?? PAGE_SIZES.A4
  return orientation === 'landscape' ? { w: s.h, h: s.w } : { w: s.w, h: s.h }
}

// ------------------------------------------------------------------------------------------ Font sizes

export const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72]

/** Grow Font (Ctrl+Shift+>): next size in the list, then +10 above 72. */
export function growSize(size: number): number {
  const next = FONT_SIZES.find((s) => s > size + 1e-9)
  return next ?? Math.min(1638, Math.floor(size / 10) * 10 + 10)
}

/** Shrink Font (Ctrl+Shift+<): previous size in the list, then -1 below 8. */
export function shrinkSize(size: number): number {
  if (size > 72 + 1e-9) return Math.max(72, Math.ceil(size / 10) * 10 - 10)
  const prev = [...FONT_SIZES].reverse().find((s) => s < size - 1e-9)
  return prev ?? Math.max(1, Math.ceil(size) - 1)
}

/** Word accepts sizes from 1 to 1638 in half-point steps. */
export function clampFontSize(n: number): number | null {
  if (!Number.isFinite(n) || n < 1 || n > 1638) return null
  return Math.round(n * 2) / 2
}
