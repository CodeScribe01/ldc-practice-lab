import { isValidCol, isValidRow, normalizeRange, parseAddress, type CellAddress } from './address.ts'
import type { Expr } from './ast.ts'
import { parseFormula } from './parser.ts'
import { printFormula } from './printer.ts'

function shiftAddress(a: CellAddress, dRow: number, dCol: number): CellAddress | null {
  const col = a.colAbs ? a.col : a.col + dCol
  const row = a.rowAbs ? a.row : a.row + dRow
  if (!isValidCol(col) || !isValidRow(row)) return null
  return { ...a, col, row }
}

const REF_ERROR: Expr = { kind: 'error', code: '#REF!' }

/** Moves relative reference parts by (dRow, dCol); out-of-bounds references become #REF!. */
export function shiftExpr(e: Expr, dRow: number, dCol: number): Expr {
  const s = (x: Expr): Expr => shiftExpr(x, dRow, dCol)
  switch (e.kind) {
    case 'ref': {
      const address = shiftAddress(e.address, dRow, dCol)
      return address ? { kind: 'ref', address } : REF_ERROR
    }
    case 'range': {
      const start = shiftAddress(e.start, dRow, dCol)
      const end = shiftAddress(e.end, dRow, dCol)
      return start && end ? { kind: 'range', ...normalizeRange(start, end) } : REF_ERROR
    }
    case 'unary':
      return { ...e, operand: s(e.operand) }
    case 'percent':
      return { ...e, operand: s(e.operand) }
    case 'binary':
      return { ...e, left: s(e.left), right: s(e.right) }
    case 'paren':
      return { ...e, inner: s(e.inner) }
    case 'func':
      return { ...e, args: e.args.map(s) }
    default:
      return e
  }
}

/**
 * Adjusts a formula as Excel does when it is copied/filled by (dRow, dCol): relative parts move,
 * absolute ($) parts stay. Returns normalised text with a leading "=". Throws FormulaParseError.
 */
export function shiftFormula(formula: string, dRow: number, dCol: number): string {
  return printFormula(shiftExpr(parseFormula(formula), dRow, dCol))
}

function r1c1Part(prefix: 'R' | 'C', value: number, abs: boolean, host: number): string {
  if (abs) return `${prefix}${value + 1}`
  const offset = value - host
  return offset === 0 ? prefix : `${prefix}[${offset}]`
}

/**
 * Canonical R1C1 text of a formula placed at `hostAddress`, e.g. "=D2/E2" at F2 -> "=RC[-2]/RC[-1]".
 * Identical for formulas that differ only in position, whitespace or case. Throws FormulaParseError.
 */
export function toR1C1Pattern(formula: string, hostAddress: string): string {
  const host = parseAddress(hostAddress)
  return printFormula(
    parseFormula(formula),
    (a) => r1c1Part('R', a.row, a.rowAbs, host.row) + r1c1Part('C', a.col, a.colAbs, host.col),
  )
}
