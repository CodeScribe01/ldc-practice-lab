import { cellKey, MAX_COLS, parseAddress, toAddress } from './address.ts'
import { walk, type Expr } from './ast.ts'
import { evaluateFormula, type EvalContext } from './evaluator.ts'
import { tryParseFormula } from './parser.ts'
import { Errors, type CellInput, type CellValue } from './types.ts'

export type SheetInput = Readonly<Record<string, CellInput>> | ReadonlyMap<string, CellInput>

interface FormulaCell {
  readonly key: number
  readonly ast: Expr | null // null when the formula does not parse
}

/**
 * Evaluates every cell of a sheet. Keys are A1 addresses (any case, $ allowed); the result
 * is keyed by normalised addresses ("A1") and contains every input cell. Formulas are
 * evaluated in dependency order; every cell on a reference cycle gets #CIRC!, and a formula
 * that fails to parse yields #NAME?.
 */
export function evaluateSheet(cells: SheetInput): Record<string, CellValue> {
  const entries: [string, CellInput][] = cells instanceof Map ? [...cells.entries()] : Object.entries(cells)
  const values = new Map<number, CellValue>()
  const formulas = new Map<number, FormulaCell>()
  const addresses = new Map<number, string>()

  for (const [address, input] of entries) {
    const a = parseAddress(address)
    const key = cellKey(a.col, a.row)
    addresses.set(key, toAddress(a.col, a.row))
    values.delete(key)
    formulas.delete(key)
    if (typeof input.f === 'string' && input.f !== '') {
      const parsed = tryParseFormula(input.f)
      formulas.set(key, { key, ast: parsed.ok ? parsed.ast : null })
    } else if (input.v !== undefined && input.v !== null) {
      values.set(key, input.v)
    }
  }

  const nonEmptyKeys = [...new Set([...values.keys(), ...formulas.keys()])].sort((a, b) => a - b)
  const order = evaluationOrder(formulas, nonEmptyKeys)
  const ctx = createContext(values, nonEmptyKeys)

  for (const component of order) {
    if (component.cyclic) {
      for (const key of component.keys) values.set(key, Errors.circ)
      continue
    }
    const cell = formulas.get(component.keys[0])
    if (!cell) continue
    values.set(cell.key, cell.ast ? evaluateFormula(cell.ast, ctx) : Errors.name)
  }

  const result: Record<string, CellValue> = {}
  for (const [key, address] of addresses) result[address] = values.get(key) ?? null
  return result
}

function createContext(values: ReadonlyMap<number, CellValue>, sortedKeys: readonly number[]): EvalContext {
  return {
    cell: (col, row) => values.get(cellKey(col, row)) ?? null,
    range: (c1, r1, c2, r2) => {
      const out: CellValue[] = []
      const push = (key: number): void => {
        const v = values.get(key)
        if (v !== undefined && v !== null) out.push(v)
      }
      const area = (c2 - c1 + 1) * (r2 - r1 + 1)
      if (area <= sortedKeys.length) {
        for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) push(cellKey(c, r))
      } else {
        for (const key of sortedKeys) if (inRect(key, c1, r1, c2, r2)) push(key)
      }
      return out
    },
  }
}

function inRect(key: number, c1: number, r1: number, c2: number, r2: number): boolean {
  const row = Math.floor(key / MAX_COLS)
  const col = key - row * MAX_COLS
  return row >= r1 && row <= r2 && col >= c1 && col <= c2
}

/** Formula cells referenced by `ast` (only formula cells matter for ordering). */
function formulaDependencies(ast: Expr | null, formulas: ReadonlyMap<number, FormulaCell>, formulaKeys: readonly number[]): number[] {
  const deps = new Set<number>()
  if (!ast) return []
  walk(ast, (node) => {
    if (node.kind === 'ref') {
      const key = cellKey(node.address.col, node.address.row)
      if (formulas.has(key)) deps.add(key)
    } else if (node.kind === 'range') {
      const { start, end } = node
      const area = (end.col - start.col + 1) * (end.row - start.row + 1)
      if (area <= formulaKeys.length) {
        for (let r = start.row; r <= end.row; r++) {
          for (let c = start.col; c <= end.col; c++) {
            const key = cellKey(c, r)
            if (formulas.has(key)) deps.add(key)
          }
        }
      } else {
        for (const key of formulaKeys) if (inRect(key, start.col, start.row, end.col, end.row)) deps.add(key)
      }
    }
  })
  return [...deps]
}

interface Component {
  readonly keys: number[]
  readonly cyclic: boolean
}

/**
 * Strongly connected components of the formula dependency graph (iterative Tarjan), emitted
 * dependencies-first. A component is cyclic if it has several cells or a self-reference.
 */
function evaluationOrder(formulas: ReadonlyMap<number, FormulaCell>, sortedKeys: readonly number[]): Component[] {
  const formulaKeys = sortedKeys.filter((k) => formulas.has(k))
  const indexOf = new Map<number, number>()
  formulaKeys.forEach((k, i) => indexOf.set(k, i))
  const edges = formulaKeys.map((k) =>
    formulaDependencies(formulas.get(k)?.ast ?? null, formulas, formulaKeys).map((d) => indexOf.get(d) ?? -1),
  )

  const n = formulaKeys.length
  const index = new Array<number>(n).fill(-1)
  const low = new Array<number>(n).fill(0)
  const onStack = new Array<boolean>(n).fill(false)
  const stack: number[] = []
  const components: Component[] = []
  let counter = 0

  for (let root = 0; root < n; root++) {
    if (index[root] !== -1) continue
    const callStack: { node: number; edge: number }[] = [{ node: root, edge: 0 }]
    index[root] = low[root] = counter++
    stack.push(root)
    onStack[root] = true

    while (callStack.length > 0) {
      const frame = callStack[callStack.length - 1]
      const v = frame.node
      if (frame.edge < edges[v].length) {
        const w = edges[v][frame.edge++]
        if (index[w] === -1) {
          index[w] = low[w] = counter++
          stack.push(w)
          onStack[w] = true
          callStack.push({ node: w, edge: 0 })
        } else if (onStack[w]) {
          low[v] = Math.min(low[v], index[w])
        }
        continue
      }
      callStack.pop()
      if (callStack.length > 0) {
        const parent = callStack[callStack.length - 1].node
        low[parent] = Math.min(low[parent], low[v])
      }
      if (low[v] === index[v]) {
        const members: number[] = []
        let w: number
        do {
          w = stack.pop() ?? -1
          onStack[w] = false
          members.push(w)
        } while (w !== v)
        const cyclic = members.length > 1 || edges[v].includes(v)
        components.push({ keys: members.map((i) => formulaKeys[i]), cyclic })
      }
    }
  }
  return components
}
