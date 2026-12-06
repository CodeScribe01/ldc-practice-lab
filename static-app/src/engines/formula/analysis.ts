import { toAddress } from './address.ts'
import { walk } from './ast.ts'
import { parseFormula } from './parser.ts'

/** Uppercase names of all functions used (nested included), unique, in order of appearance. Throws FormulaParseError. */
export function functionsUsed(formula: string): string[] {
  const names = new Set<string>()
  walk(parseFormula(formula), (node) => {
    if (node.kind === 'func') names.add(node.name)
  })
  return [...names]
}

/**
 * Referenced cells and ranges as normalised A1 text without $ markers ("D2", "B2:E2"),
 * unique, in order of appearance. Throws FormulaParseError.
 */
export function referencedRanges(formula: string): string[] {
  const refs = new Set<string>()
  walk(parseFormula(formula), (node) => {
    if (node.kind === 'ref') refs.add(toAddress(node.address.col, node.address.row))
    else if (node.kind === 'range') {
      refs.add(`${toAddress(node.start.col, node.start.row)}:${toAddress(node.end.col, node.end.row)}`)
    }
  })
  return [...refs]
}
