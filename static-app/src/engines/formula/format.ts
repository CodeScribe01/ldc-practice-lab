import { decompose, renderFixed, renderPlain, renderScientific, roundAt, roundToPlaces, type Digits } from './decimal.ts'
import { isErrorValue, type CellValue } from './types.ts'

/** Number formats understood by formatValue. Unknown formats fall back to General. */
export const SUPPORTED_NUMBER_FORMATS = [
  'General',
  '0',
  '0.00',
  '#,##0',
  '#,##0.00',
  '0%',
  '0.00%',
  '$#,##0.00',
  '₹#,##0.00',
  '@',
] as const

export type NumberFormat = (typeof SUPPORTED_NUMBER_FORMATS)[number]

interface FixedSpec {
  readonly places: number
  readonly group: boolean
  readonly percent: boolean
  readonly prefix: string
}

const FIXED_FORMATS: Readonly<Record<string, FixedSpec>> = {
  '0': { places: 0, group: false, percent: false, prefix: '' },
  '0.00': { places: 2, group: false, percent: false, prefix: '' },
  '#,##0': { places: 0, group: true, percent: false, prefix: '' },
  '#,##0.00': { places: 2, group: true, percent: false, prefix: '' },
  '0%': { places: 0, group: false, percent: true, prefix: '' },
  '0.00%': { places: 2, group: false, percent: true, prefix: '' },
  '$#,##0.00': { places: 2, group: true, percent: false, prefix: '$' },
  '₹#,##0.00': { places: 2, group: true, percent: false, prefix: '₹' },
}

/** Display text of a cell value under a number format (Excel semantics for the supported formats). */
export function formatValue(value: CellValue, numFmt: string = 'General'): string {
  if (value === null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (isErrorValue(value)) return value.error
  if (!Number.isFinite(value)) return '#NUM!'
  const spec = Object.hasOwn(FIXED_FORMATS, numFmt) ? FIXED_FORMATS[numFmt] : undefined
  return spec ? formatFixed(value, spec) : formatGeneral(value)
}

function formatFixed(x: number, spec: FixedSpec): string {
  const d = decompose(x, 15)
  const scaled: Digits = spec.percent && d.digits !== '' ? { digits: d.digits, pointPos: d.pointPos + 2 } : d
  const body = renderFixed(roundToPlaces(scaled, spec.places), spec.places, spec.group)
  return `${x < 0 ? '-' : ''}${spec.prefix}${body}${spec.percent ? '%' : ''}`
}

/**
 * General format for a standard-width column: up to 10 significant digits (11 for numbers
 * >= 1e10, so integers below 1e11 show in full), scientific with 6 significant digits
 * outside 1e-9 <= |x| < 1e11.
 */
export function formatGeneral(x: number): string {
  if (x === 0) return '0'
  const d = decompose(x, 15)
  const exp = d.pointPos - 1
  const body =
    exp >= 11 || exp < -9 ? renderScientific(roundAt(d, 6)) : renderPlain(roundAt(d, exp >= 10 ? 11 : 10))
  return x < 0 ? `-${body}` : body
}
