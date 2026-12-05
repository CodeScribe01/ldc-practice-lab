import { describe, expect, it } from 'vitest'
import {
  coerceInput,
  columnIndex,
  columnName,
  evaluateSheet,
  expandRange,
  formatValue,
  functionsUsed,
  parseAddress,
  referencedRanges,
  shiftFormula,
  toAddress,
  toR1C1Pattern,
  tryParseAddress,
  tryParseFormula,
  type CellAddress,
  type CellInput,
  type CellValue,
} from './index.ts'

interface VectorFile {
  evaluate: { name: string; cells: Record<string, CellInput>; expect: Record<string, CellValue> }[]
  shift: { formula: string; dRow: number; dCol: number; expect: string }[]
  r1c1: { formula: string; host: string; expect: string }[]
  coerce: { raw: string; expect: CellInput }[]
  format: { value: CellValue; numFmt: string; expect: string }[]
  parseErrors: string[]
  functionsUsed: { formula: string; expect: string[] }[]
  referencedRanges: { formula: string; expect: string[] }[]
  addresses: {
    parse: { input: string; expect: CellAddress }[]
    invalid: string[]
    columns: { index: number; name: string }[]
    expand: { range: string; expect: string[] }[]
    toAddress: { col: number; row: number; expect: string }[]
  }
}

// Read with node:fs rather than an out-of-root `?raw` import, which Vitest's module cache rejects ("Denied ID") once
// the vector file changes while this test file does not (see typing.vectors.test.ts).
const load = async <T,>(specifier: string) => (await import(/* @vite-ignore */ specifier)) as T
const { readFileSync } = await load<{ readFileSync: (path: string, encoding: 'utf8') => string }>('node:fs')
const { fileURLToPath } = await load<{ fileURLToPath: (url: string) => string }>('node:url')
const { dirname, join } = await load<{ dirname: (path: string) => string; join: (...parts: string[]) => string }>('node:path')
const vectorPath = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'shared', 'test-vectors', 'formula-cases.json')
const vectors = JSON.parse(readFileSync(vectorPath, 'utf8')) as VectorFile

function expectValue(actual: CellValue | undefined, expected: CellValue, label: string): void {
  if (typeof expected === 'number') {
    expect(typeof actual, `${label}: type`).toBe('number')
    const a = actual as number
    expect(Math.abs(a - expected), `${label}: ${a} vs ${expected}`).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(expected)))
  } else {
    expect(actual, label).toEqual(expected)
  }
}

describe('shared vectors: evaluate', () => {
  it('has at least 80 cases', () => expect(vectors.evaluate.length).toBeGreaterThanOrEqual(80))
  it.each(vectors.evaluate.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const result = evaluateSheet(c.cells)
    for (const [address, expected] of Object.entries(c.expect)) {
      expectValue(result[address], expected, address)
    }
  })
})

describe('shared vectors: shift', () => {
  it.each(vectors.shift.map((c) => [`${c.formula} by (${c.dRow},${c.dCol})`, c] as const))('%s', (_name, c) => {
    expect(shiftFormula(c.formula, c.dRow, c.dCol)).toBe(c.expect)
  })
})

describe('shared vectors: r1c1', () => {
  it.each(vectors.r1c1.map((c) => [`${c.formula} @ ${c.host}`, c] as const))('%s', (_name, c) => {
    expect(toR1C1Pattern(c.formula, c.host)).toBe(c.expect)
  })
})

describe('shared vectors: coerce', () => {
  it.each(vectors.coerce.map((c) => [JSON.stringify(c.raw), c] as const))('%s', (_name, c) => {
    expect(coerceInput(c.raw)).toEqual(c.expect)
  })
})

describe('shared vectors: format', () => {
  it.each(vectors.format.map((c) => [`${JSON.stringify(c.value)} as ${c.numFmt}`, c] as const))('%s', (_name, c) => {
    expect(formatValue(c.value, c.numFmt)).toBe(c.expect)
  })
})

describe('shared vectors: parse errors', () => {
  it.each(vectors.parseErrors.map((s) => [JSON.stringify(s), s] as const))('%s', (_name, src) => {
    expect(tryParseFormula(src).ok).toBe(false)
  })
})

describe('shared vectors: functionsUsed / referencedRanges', () => {
  it.each(vectors.functionsUsed.map((c) => [c.formula, c] as const))('functionsUsed %s', (_name, c) => {
    expect(functionsUsed(c.formula)).toEqual(c.expect)
  })
  it.each(vectors.referencedRanges.map((c) => [c.formula, c] as const))('referencedRanges %s', (_name, c) => {
    expect(referencedRanges(c.formula)).toEqual(c.expect)
  })
})

describe('shared vectors: addresses', () => {
  const a = vectors.addresses
  it.each(a.parse.map((c) => [c.input, c] as const))('parseAddress %s', (_name, c) => {
    expect(parseAddress(c.input)).toEqual(c.expect)
  })
  it.each(a.invalid.map((s) => [JSON.stringify(s), s] as const))('invalid address %s', (_name, s) => {
    expect(tryParseAddress(s)).toBeNull()
    expect(() => parseAddress(s)).toThrow()
  })
  it.each(a.columns.map((c) => [c.name, c] as const))('column %s', (_name, c) => {
    expect(columnName(c.index)).toBe(c.name)
    expect(columnIndex(c.name)).toBe(c.index)
    expect(columnIndex(c.name.toLowerCase())).toBe(c.index)
  })
  it.each(a.expand.map((c) => [c.range, c] as const))('expandRange %s', (_name, c) => {
    expect(expandRange(c.range)).toEqual(c.expect)
  })
  it.each(a.toAddress.map((c) => [c.expect, c] as const))('toAddress %s', (_name, c) => {
    expect(toAddress(c.col, c.row)).toBe(c.expect)
  })
})
