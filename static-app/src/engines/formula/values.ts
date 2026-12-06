import { equalAt15Digits, numberToText } from './decimal.ts'
import { parseNumericText, trimWhitespace } from './numericText.ts'
import { Errors, isErrorValue, type CellValue, type ErrorValue } from './types.ts'

/** Result of evaluating a reference or range: the referenced block of cells. */
export interface RangeValue {
  readonly kind: 'range'
  readonly rows: number
  readonly cols: number
  /** Non-empty cell values in row-major order. */
  readonly values: readonly CellValue[]
  /** Value of the top-left cell (null when empty). */
  readonly topLeft: CellValue
}

/** Anything an expression can evaluate to. References stay references until a scalar is needed. */
export type EvalResult = CellValue | RangeValue

export function isRange(r: EvalResult): r is RangeValue {
  return typeof r === 'object' && r !== null && 'kind' in r
}

/** Dereferences a range in a scalar context: a single cell yields its value, larger ranges #VALUE!. */
export function toScalar(r: EvalResult): CellValue {
  if (!isRange(r)) return r
  return r.rows * r.cols === 1 ? r.topLeft : Errors.value
}

/** Normalises arithmetic results: -0 -> 0, NaN/Infinity -> #NUM!. */
export function numberResult(n: number): number | ErrorValue {
  if (!Number.isFinite(n)) return Errors.num
  return n === 0 ? 0 : n
}

/** Arithmetic coercion: empty -> 0, booleans -> 1/0, numeric text -> number, other text -> #VALUE!. */
export function toNumber(v: CellValue): number | ErrorValue {
  if (v === null) return 0
  if (typeof v === 'number') return v
  if (typeof v === 'boolean') return v ? 1 : 0
  if (typeof v === 'string') return parseNumericText(v) ?? Errors.value
  return v
}

/** Text coercion: empty -> "", numbers in Excel's 15-digit form, booleans -> TRUE/FALSE. */
export function toText(v: CellValue): string | ErrorValue {
  if (v === null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number') return numberToText(v)
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  return v
}

/** Logical coercion: numbers (non-zero), booleans, "TRUE"/"FALSE" text, empty -> FALSE; other text -> #VALUE!. */
export function toBoolean(v: CellValue): boolean | ErrorValue {
  if (v === null) return false
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') return v !== 0
  if (typeof v === 'string') {
    const upper = trimWhitespace(v).toUpperCase()
    if (upper === 'TRUE') return true
    if (upper === 'FALSE') return false
    return Errors.value
  }
  return v
}

function typeRank(v: number | string | boolean): number {
  return typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2
}

/**
 * Excel comparison of two non-error scalars: numbers < text < booleans, text is
 * case-insensitive, an empty cell acts as 0 / "" / FALSE depending on the other side.
 * Returns -1, 0 or 1.
 */
export function compareValues(a: CellValue, b: CellValue): number {
  if (isErrorValue(a) || isErrorValue(b)) throw new Error('compareValues called with an error value')
  if (a === null && b === null) return 0
  const x = a ?? emptyLike(b)
  const y = b ?? emptyLike(a)
  const rankDiff = typeRank(x) - typeRank(y)
  if (rankDiff !== 0) return Math.sign(rankDiff)
  if (typeof x === 'number' && typeof y === 'number') {
    if (equalAt15Digits(x, y)) return 0
    return x < y ? -1 : 1
  }
  if (typeof x === 'string' && typeof y === 'string') {
    const lx = x.toLowerCase()
    const ly = y.toLowerCase()
    return lx === ly ? 0 : lx < ly ? -1 : 1
  }
  return x === y ? 0 : x ? 1 : -1
}

function emptyLike(other: CellValue): number | string | boolean {
  if (typeof other === 'string') return ''
  if (typeof other === 'boolean') return false
  return 0
}
