/** Error codes produced by the formula engine (Excel 2013 codes plus #CIRC! for circular references). */
export type ErrorCode = '#NULL!' | '#DIV/0!' | '#VALUE!' | '#REF!' | '#NAME?' | '#NUM!' | '#N/A' | '#CIRC!'

/** Error codes that may be typed as literals inside a formula (#CIRC! is engine-only). */
export const LITERAL_ERROR_CODES: readonly ErrorCode[] = ['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A']

export interface ErrorValue {
  readonly error: ErrorCode
}

/** A computed cell value. `null` means an empty cell. */
export type CellValue = number | string | boolean | null | ErrorValue

/** Cell input as stored by the sheet: a constant `v` or a formula `f` (with leading "="). */
export interface CellInput {
  v?: number | string | boolean | null
  f?: string
}

export function makeError(code: ErrorCode): ErrorValue {
  return Object.freeze({ error: code })
}

export function isErrorValue(value: unknown): value is ErrorValue {
  return typeof value === 'object' && value !== null && 'error' in value && typeof value.error === 'string'
}

export const Errors = {
  null: makeError('#NULL!'),
  div0: makeError('#DIV/0!'),
  value: makeError('#VALUE!'),
  ref: makeError('#REF!'),
  name: makeError('#NAME?'),
  num: makeError('#NUM!'),
  na: makeError('#N/A'),
  circ: makeError('#CIRC!'),
} as const
