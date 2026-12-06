import { formatAddress, type CellAddress } from './address.ts'
import type { Expr } from './ast.ts'
import { numberToText } from './decimal.ts'

export type RefFormatter = (a: CellAddress) => string

/**
 * Prints an AST back to normalised formula text (without "="): uppercase references,
 * names and function names, canonical numbers, no whitespace, original parentheses and
 * string literals preserved.
 */
export function printExpr(e: Expr, formatRef: RefFormatter = formatAddress): string {
  const p = (x: Expr): string => printExpr(x, formatRef)
  switch (e.kind) {
    case 'number':
      return numberToText(e.value)
    case 'string':
      return `"${e.value.replaceAll('"', '""')}"`
    case 'bool':
      return e.value ? 'TRUE' : 'FALSE'
    case 'error':
      return e.code
    case 'name':
      return e.name
    case 'ref':
      return formatRef(e.address)
    case 'range':
      return `${formatRef(e.start)}:${formatRef(e.end)}`
    case 'unary':
      return e.op + p(e.operand)
    case 'percent':
      return `${p(e.operand)}%`
    case 'binary':
      return p(e.left) + e.op + p(e.right)
    case 'paren':
      return `(${p(e.inner)})`
    case 'func':
      return `${e.name}(${e.args.map(p).join(',')})`
  }
}

/** Prints a formula with its leading "=". */
export function printFormula(e: Expr, formatRef: RefFormatter = formatAddress): string {
  return `=${printExpr(e, formatRef)}`
}
