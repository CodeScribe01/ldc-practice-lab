import type { BinaryNode, Expr } from './ast.ts'
import { callFunction } from './functions.ts'
import { Errors, isErrorValue, makeError, type CellValue, type ErrorValue } from './types.ts'
import {
  compareValues,
  numberResult,
  toNumber,
  toScalar,
  toText,
  type EvalResult,
  type RangeValue,
} from './values.ts'

/** Read access to the sheet while evaluating one formula. */
export interface EvalContext {
  /** Value of a single cell (null when empty). */
  cell(col: number, row: number): CellValue
  /** Non-empty values inside the rectangle (inclusive), in row-major order. */
  range(c1: number, r1: number, c2: number, r2: number): CellValue[]
}

/** Evaluates a formula AST to the value its cell displays (references dereferenced, empty -> 0). */
export function evaluateFormula(e: Expr, ctx: EvalContext): CellValue {
  const v = toScalar(evaluateExpr(e, ctx))
  return v === null ? 0 : v
}

/** Evaluates an expression; references and ranges are returned as RangeValue. */
export function evaluateExpr(e: Expr, ctx: EvalContext): EvalResult {
  const evaluate = (x: Expr): EvalResult => evaluateExpr(x, ctx)
  switch (e.kind) {
    case 'number':
    case 'string':
    case 'bool':
      return e.value
    case 'error':
      return makeError(e.code)
    case 'name':
      return Errors.name
    case 'ref': {
      const v = ctx.cell(e.address.col, e.address.row)
      return rangeValue(1, 1, v === null ? [] : [v], v)
    }
    case 'range': {
      const { start, end } = e
      const values = ctx.range(start.col, start.row, end.col, end.row)
      return rangeValue(end.row - start.row + 1, end.col - start.col + 1, values, ctx.cell(start.col, start.row))
    }
    case 'paren':
      return evaluate(e.inner)
    case 'unary': {
      const operand = evaluate(e.operand)
      if (e.op === '+') return operand // unary plus is a no-op in Excel
      const n = scalarNumber(operand)
      return isErrorValue(n) ? n : numberResult(-n)
    }
    case 'percent': {
      const n = scalarNumber(evaluate(e.operand))
      return isErrorValue(n) ? n : numberResult(n / 100)
    }
    case 'binary':
      return evaluateBinary(e, evaluate)
    case 'func':
      return callFunction(e.name, e.args, evaluate)
  }
}

function rangeValue(rows: number, cols: number, values: CellValue[], topLeft: CellValue): RangeValue {
  return { kind: 'range', rows, cols, values, topLeft }
}

function scalarNumber(r: EvalResult): number | ErrorValue {
  return toNumber(toScalar(r))
}

function evaluateBinary(e: BinaryNode, evaluate: (x: Expr) => EvalResult): EvalResult {
  const left = toScalar(evaluate(e.left))
  const right = toScalar(evaluate(e.right))
  switch (e.op) {
    case '&': {
      const a = toText(left)
      if (isErrorValue(a)) return a
      const b = toText(right)
      return isErrorValue(b) ? b : a + b
    }
    case '=':
    case '<>':
    case '<':
    case '>':
    case '<=':
    case '>=': {
      if (isErrorValue(left)) return left
      if (isErrorValue(right)) return right
      const c = compareValues(left, right)
      return compareResult(e.op, c)
    }
    default: {
      const a = toNumber(left)
      if (isErrorValue(a)) return a
      const b = toNumber(right)
      if (isErrorValue(b)) return b
      return arithmetic(e.op, a, b)
    }
  }
}

function compareResult(op: '=' | '<>' | '<' | '>' | '<=' | '>=', c: number): boolean {
  switch (op) {
    case '=':
      return c === 0
    case '<>':
      return c !== 0
    case '<':
      return c < 0
    case '>':
      return c > 0
    case '<=':
      return c <= 0
    case '>=':
      return c >= 0
  }
}

function arithmetic(op: '+' | '-' | '*' | '/' | '^', a: number, b: number): number | ErrorValue {
  switch (op) {
    case '+':
      return numberResult(a + b)
    case '-':
      return numberResult(a - b)
    case '*':
      return numberResult(a * b)
    case '/':
      return b === 0 ? Errors.div0 : numberResult(a / b)
    case '^':
      if (a === 0 && b === 0) return Errors.num
      if (a === 0 && b < 0) return Errors.div0
      return numberResult(a ** b)
  }
}
