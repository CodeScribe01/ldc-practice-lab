import type { Expr } from './ast.ts'
import { decompose, digitsToNumber, roundToPlaces } from './decimal.ts'
import { parseNumericText } from './numericText.ts'
import { Errors, isErrorValue, type CellValue, type ErrorValue } from './types.ts'
import { isRange, numberResult, toBoolean, toNumber, toScalar, toText, type EvalResult } from './values.ts'

export type Evaluate = (e: Expr) => EvalResult
type FunctionImpl = (args: readonly Expr[], evaluate: Evaluate) => EvalResult

interface FunctionDef {
  readonly min: number
  readonly max: number
  readonly impl: FunctionImpl
}

const MAX_ARGS = 255

// ---------- argument helpers ----------

function scalarArg(e: Expr, evaluate: Evaluate): CellValue {
  return toScalar(evaluate(e))
}

function numberArg(e: Expr, evaluate: Evaluate): number | ErrorValue {
  const v = scalarArg(e, evaluate)
  return isErrorValue(v) ? v : toNumber(v)
}

function textArg(e: Expr, evaluate: Evaluate): string | ErrorValue {
  const v = scalarArg(e, evaluate)
  return isErrorValue(v) ? v : toText(v)
}

/**
 * Numbers for SUM/AVERAGE/MAX/MIN/PRODUCT: inside references only real numbers count
 * (text, booleans and empty cells are ignored); direct scalar arguments are coerced.
 * Errors propagate (first one wins).
 */
function collectNumbers(args: readonly Expr[], evaluate: Evaluate): number[] | ErrorValue {
  const out: number[] = []
  for (const a of args) {
    const r = evaluate(a)
    if (isRange(r)) {
      for (const v of r.values) {
        if (isErrorValue(v)) return v
        if (typeof v === 'number') out.push(v)
      }
    } else {
      const n = toNumber(r)
      if (isErrorValue(n)) return n
      out.push(n)
    }
  }
  return out
}

/** Logical values for AND/OR: references contribute booleans and numbers only; scalars are coerced. */
function collectBooleans(args: readonly Expr[], evaluate: Evaluate): boolean[] | ErrorValue {
  const out: boolean[] = []
  for (const a of args) {
    const r = evaluate(a)
    if (isRange(r)) {
      for (const v of r.values) {
        if (isErrorValue(v)) return v
        if (typeof v === 'boolean') out.push(v)
        else if (typeof v === 'number') out.push(v !== 0)
      }
    } else {
      const b = toBoolean(r)
      if (isErrorValue(b)) return b
      out.push(b)
    }
  }
  return out
}

function aggregate(reduce: (nums: number[]) => number | ErrorValue): FunctionImpl {
  return (args, evaluate) => {
    const nums = collectNumbers(args, evaluate)
    return isErrorValue(nums) ? nums : reduce(nums)
  }
}

function unaryNumeric(fn: (x: number) => number | ErrorValue): FunctionImpl {
  return (args, evaluate) => {
    const x = numberArg(args[0], evaluate)
    if (isErrorValue(x)) return x
    const r = fn(x)
    return isErrorValue(r) ? r : numberResult(r)
  }
}

function unaryText(fn: (s: string) => EvalResult): FunctionImpl {
  return (args, evaluate) => {
    const s = textArg(args[0], evaluate)
    return isErrorValue(s) ? s : fn(s)
  }
}

// ---------- individual functions ----------

/** ROUND with half-away-from-zero on Excel's 15-significant-digit representation. */
export function roundHalfAway(x: number, places: number): number {
  const digits = roundToPlaces(decompose(x, 15), Math.trunc(places))
  const r = digitsToNumber(digits)
  return r === 0 ? 0 : x < 0 ? -r : r
}

export function properCase(s: string): string {
  let out = ''
  let prevLetter = false
  for (const ch of s) {
    const lower = ch.toLowerCase()
    const upper = ch.toUpperCase()
    const isLetter = lower !== upper
    out += isLetter ? (prevLetter ? lower : upper) : ch
    prevLetter = isLetter
  }
  return out
}

export function excelTrim(s: string): string {
  return s.replace(/ +/g, ' ').replace(/^ | $/g, '')
}

const sum = (nums: number[]): number => nums.reduce((a, b) => a + b, 0)

const IF: FunctionImpl = (args, evaluate) => {
  const cond = scalarArg(args[0], evaluate)
  if (isErrorValue(cond)) return cond
  const b = toBoolean(cond)
  if (isErrorValue(b)) return b
  if (b) return evaluate(args[1])
  return args.length > 2 ? evaluate(args[2]) : false
}

const COUNT: FunctionImpl = (args, evaluate) => {
  let n = 0
  for (const a of args) {
    const r = evaluate(a)
    if (isRange(r)) {
      n += r.values.filter((v) => typeof v === 'number').length
    } else if (typeof r === 'number' || typeof r === 'boolean' || (typeof r === 'string' && parseNumericText(r) !== null)) {
      n++
    }
  }
  return n
}

const COUNTA: FunctionImpl = (args, evaluate) => {
  let n = 0
  for (const a of args) {
    const r = evaluate(a)
    if (isRange(r)) n += r.values.length
    else if (r !== null) n++
  }
  return n
}

const ROUND: FunctionImpl = (args, evaluate) => {
  const x = numberArg(args[0], evaluate)
  if (isErrorValue(x)) return x
  const places = numberArg(args[1], evaluate)
  if (isErrorValue(places)) return places
  return numberResult(roundHalfAway(x, places))
}

const MOD: FunctionImpl = (args, evaluate) => {
  const a = numberArg(args[0], evaluate)
  if (isErrorValue(a)) return a
  const b = numberArg(args[1], evaluate)
  if (isErrorValue(b)) return b
  if (b === 0) return Errors.div0
  return numberResult(a - b * Math.floor(a / b))
}

const NOT: FunctionImpl = (args, evaluate) => {
  const v = scalarArg(args[0], evaluate)
  if (isErrorValue(v)) return v
  const b = toBoolean(v)
  return isErrorValue(b) ? b : !b
}

function logical(combine: (values: boolean[]) => boolean): FunctionImpl {
  return (args, evaluate) => {
    const values = collectBooleans(args, evaluate)
    if (isErrorValue(values)) return values
    return values.length === 0 ? Errors.value : combine(values)
  }
}

const CONCATENATE: FunctionImpl = (args, evaluate) => {
  let out = ''
  for (const a of args) {
    const s = textArg(a, evaluate)
    if (isErrorValue(s)) return s
    out += s
  }
  return out
}

const FUNCTIONS: Readonly<Record<string, FunctionDef>> = {
  SUM: { min: 1, max: MAX_ARGS, impl: aggregate((nums) => numberResult(sum(nums))) },
  AVERAGE: {
    min: 1,
    max: MAX_ARGS,
    impl: aggregate((nums) => (nums.length === 0 ? Errors.div0 : numberResult(sum(nums) / nums.length))),
  },
  MAX: { min: 1, max: MAX_ARGS, impl: aggregate((nums) => (nums.length === 0 ? 0 : nums.reduce((a, b) => (b > a ? b : a)))) },
  MIN: { min: 1, max: MAX_ARGS, impl: aggregate((nums) => (nums.length === 0 ? 0 : nums.reduce((a, b) => (b < a ? b : a)))) },
  PRODUCT: {
    min: 1,
    max: MAX_ARGS,
    impl: aggregate((nums) => (nums.length === 0 ? 0 : numberResult(nums.reduce((a, b) => a * b, 1)))),
  },
  COUNT: { min: 1, max: MAX_ARGS, impl: COUNT },
  COUNTA: { min: 1, max: MAX_ARGS, impl: COUNTA },
  ROUND: { min: 2, max: 2, impl: ROUND },
  ABS: { min: 1, max: 1, impl: unaryNumeric(Math.abs) },
  INT: { min: 1, max: 1, impl: unaryNumeric(Math.floor) },
  MOD: { min: 2, max: 2, impl: MOD },
  SQRT: { min: 1, max: 1, impl: unaryNumeric((x) => (x < 0 ? Errors.num : Math.sqrt(x))) },
  IF: { min: 2, max: 3, impl: IF },
  AND: { min: 1, max: MAX_ARGS, impl: logical((values) => values.every(Boolean)) },
  OR: { min: 1, max: MAX_ARGS, impl: logical((values) => values.some(Boolean)) },
  NOT: { min: 1, max: 1, impl: NOT },
  LOWER: { min: 1, max: 1, impl: unaryText((s) => s.toLowerCase()) },
  UPPER: { min: 1, max: 1, impl: unaryText((s) => s.toUpperCase()) },
  PROPER: { min: 1, max: 1, impl: unaryText(properCase) },
  LEN: { min: 1, max: 1, impl: unaryText((s) => s.length) },
  TRIM: { min: 1, max: 1, impl: unaryText(excelTrim) },
  CONCATENATE: { min: 1, max: MAX_ARGS, impl: CONCATENATE },
}

/** Names of all supported functions (uppercase). */
export const SUPPORTED_FUNCTIONS: readonly string[] = Object.keys(FUNCTIONS)

/** Allowed argument counts for a known function, or undefined for unknown functions. */
export function functionArity(name: string): { readonly min: number; readonly max: number } | undefined {
  const def = Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : undefined
  return def && { min: def.min, max: def.max }
}

/** Calls a function by (uppercase) name; unknown functions yield #NAME?. */
export function callFunction(name: string, args: readonly Expr[], evaluate: Evaluate): EvalResult {
  if (!Object.hasOwn(FUNCTIONS, name)) return Errors.name
  return FUNCTIONS[name].impl(args, evaluate)
}
