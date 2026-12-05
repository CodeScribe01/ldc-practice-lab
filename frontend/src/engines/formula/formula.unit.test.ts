import { describe, expect, it } from 'vitest'
import {
  evaluateSheet,
  FormulaParseError,
  parseFormula,
  printFormula,
  shiftFormula,
  toR1C1Pattern,
  tryParseFormula,
  type CellInput,
} from './index.ts'

describe('parser AST shape', () => {
  it('builds Excel precedence: unary minus binds tighter than ^, ^ is left-associative', () => {
    expect(parseFormula('=-2^3^2')).toEqual({
      kind: 'binary',
      op: '^',
      left: {
        kind: 'binary',
        op: '^',
        left: { kind: 'unary', op: '-', operand: { kind: 'number', value: 2 } },
        right: { kind: 'number', value: 3 },
      },
      right: { kind: 'number', value: 2 },
    })
  })

  it('parses functions, normalised ranges and percent', () => {
    expect(parseFormula('sum($B3:a1)*10%')).toEqual({
      kind: 'binary',
      op: '*',
      left: {
        kind: 'func',
        name: 'SUM',
        args: [
          {
            kind: 'range',
            start: { col: 0, row: 0, colAbs: false, rowAbs: false },
            end: { col: 1, row: 2, colAbs: true, rowAbs: false },
          },
        ],
      },
      right: { kind: 'percent', operand: { kind: 'number', value: 10 } },
    })
  })

  it('keeps explicit parentheses and string literals', () => {
    const ast = parseFormula('=("a""b"&B1)')
    expect(ast.kind).toBe('paren')
    expect(printFormula(ast)).toBe('=("a""b"&B1)')
  })

  it('reports structured parse errors with a position', () => {
    const r = tryParseFormula('=1+*2')
    expect(r).toEqual({ ok: false, error: { message: "Unexpected token '*'", position: 3 } })
    expect(() => parseFormula('=SUM(A1')).toThrow(FormulaParseError)
    expect(() => parseFormula('=ROUND(1)')).toThrow(/Wrong number of arguments/)
  })
})

describe('evaluateSheet', () => {
  it('evaluates a 500-cell dependency chain in any key order', () => {
    const cells: Record<string, CellInput> = {}
    for (let i = 500; i >= 2; i--) cells[`A${i}`] = { f: `=A${i - 1}+1` }
    cells.A1 = { v: 1 }
    const result = evaluateSheet(cells)
    expect(result.A500).toBe(500)
    expect(result.A250).toBe(250)
  })

  it('handles a 2000-cell chain without recursion problems', () => {
    const cells = new Map<string, CellInput>([['A1', { v: 0 }]])
    for (let i = 2; i <= 2000; i++) cells.set(`A${i}`, { f: `=A${i - 1}+2` })
    cells.set('B1', { f: '=SUM(A1:A2000)' })
    const result = evaluateSheet(cells)
    expect(result.A2000).toBe(3998)
    expect(result.B1).toBe(1999 * 2000)
  })

  it('evaluates whole-column style ranges efficiently', () => {
    const result = evaluateSheet({ A1: { v: 1 }, A1048576: { v: 2 }, B1: { f: '=SUM(A1:A1048576)' }, C1: { f: '=COUNT(A:A)' } })
    expect(result.B1).toBe(3)
    expect(result.C1).toEqual({ error: '#NAME?' }) // whole-column refs are not supported -> invalid formula
  })

  it('normalises output addresses and treats later duplicates as overrides', () => {
    const result = evaluateSheet({ a1: { v: 1 }, $B$1: { f: '=a1+1' } })
    expect(result).toEqual({ A1: 1, B1: 2 })
  })

  it('marks only cycle members (and their dependents) as #CIRC!', () => {
    const result = evaluateSheet({
      A1: { f: '=B1' },
      B1: { f: '=A1' },
      C1: { v: 5 },
      D1: { f: '=C1*2' },
      E1: { f: '=COUNT(A1:B1)' },
    })
    expect(result.A1).toEqual({ error: '#CIRC!' })
    expect(result.B1).toEqual({ error: '#CIRC!' })
    expect(result.D1).toBe(10)
    expect(result.E1).toBe(0) // COUNT ignores error values
  })
})

describe('shift / R1C1 consistency', () => {
  it('copies of a filled formula share one R1C1 pattern', () => {
    const base = '=SUM($B2:E2)/$A$1'
    const pattern = toR1C1Pattern(base, 'F2')
    for (let d = 1; d <= 5; d++) {
      expect(toR1C1Pattern(shiftFormula(base, d, 0), `F${2 + d}`)).toBe(pattern)
    }
  })
})
