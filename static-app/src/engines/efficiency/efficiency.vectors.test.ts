import { describe, expect, it } from 'vitest'
import { formatFixedHashes, formatRoundTrip, isWhiteSpace, mathRound, roundHalfEven, toLowerInvariant, toUpperInvariant, tryParseInt } from './dotnet.ts'
import { evaluateEfficiency, type EfficiencyEvaluation, type EfficiencyTaskSpec } from './index.ts'
import { colorFamilyIs, convertToString, describe as describeExpected, describeActual, matches, toDouble } from './valueMatcher.ts'

type Op = ['set' | 'del' | 'ins', (string | number)[], unknown?]

interface VectorFile {
  description: string
  papers: Record<string, { application: 'word' | 'excel'; template: unknown; tasks: EfficiencyTaskSpec[] }>
  cases: { name: string; paper: string; ops?: Op[]; tasks?: EfficiencyTaskSpec[]; policy?: string; expected?: EfficiencyEvaluation; error?: string }[]
  dotnet: {
    doubles: { in: number | string; r: string; conv: string; describe: string; display: string; round0: string; round2: string; round4: string }[]
    parse: { in: string; out: string | null; int: number | null }[]
    matches: { expected: unknown; actual: string | number | boolean | null; tolerance: number | null; out: boolean | string }[]
    describe: { in: unknown; out: string }[]
    colors: [string, string, boolean][]
    whitespace: number[]
    upper: [number, number][]
    lower: [number, number][]
  }
}

// The vectors are read with node:fs rather than imported (see engines/typing/typing.vectors.test.ts for why). Node
// modules are imported through a variable because the app tsconfig has no Node types.
const load = async <T,>(specifier: string) => (await import(/* @vite-ignore */ specifier)) as T
const { readFileSync } = await load<{ readFileSync: (path: string, encoding: 'utf8') => string }>('node:fs')
const { fileURLToPath } = await load<{ fileURLToPath: (url: string) => string }>('node:url')
const { dirname, join } = await load<{ dirname: (path: string) => string; join: (...parts: string[]) => string }>('node:path')
const vectorPath = join(dirname(fileURLToPath(import.meta.url)), 'efficiency-cases.json')
const vectors = JSON.parse(readFileSync(vectorPath, 'utf8')) as VectorFile

const clone = <T,>(x: T): T => (x === undefined ? x : (JSON.parse(JSON.stringify(x)) as T))

/** Applies the case's ops to a copy of the template, exactly as the C# generator does (JsonNode). */
function applyOps(root: unknown, ops: Op[]): unknown {
  for (const [kind, path, value] of ops) {
    if (path.length === 0) {
      root = clone(value ?? null)
      continue
    }
    let parent = root as Record<string | number, unknown>
    for (let i = 0; i < path.length - 1; i++) parent = parent[path[i]] as Record<string | number, unknown>
    const last = path[path.length - 1]
    if (kind === 'set') parent[last] = clone(value ?? null)
    else if (kind === 'del') {
      if (Array.isArray(parent)) parent.splice(last as number, 1)
      else delete parent[last]
    } else (parent as unknown as unknown[]).splice(last as number, 0, clone(value ?? null))
  }
  return root
}

const parseDouble = (v: number | string): number => (typeof v === 'number' ? v : v === '-0' ? -0 : Number(v))

describe('C# parity: evaluateEfficiency', () => {
  it('has at least 150 cases covering every check kind and scoring mode', () => {
    expect(vectors.cases.length).toBeGreaterThanOrEqual(150)
    const kinds = new Set<string>()
    const scorings = new Set<string>()
    for (const c of vectors.cases) {
      for (const t of c.tasks ?? vectors.papers[c.paper].tasks) {
        scorings.add(t.scoring ?? 'all')
        for (const k of t.checks) kinds.add(`${vectors.papers[c.paper].application}:${k.kind}`)
      }
    }
    for (const k of ['run', 'para', 'cell', 'table', 'page', 'header', 'footer', 'pageNumber', 'replace']) expect(kinds).toContain(`word:${k}`)
    for (const k of ['cellStyle', 'formula', 'value', 'sheet', 'colWidth', 'rowHeight', 'cellText']) expect(kinds).toContain(`excel:${k}`)
    for (const s of ['all', 'proportional', 'perCheck']) expect(scorings).toContain(s)
  })

  it.each(vectors.cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const paper = vectors.papers[c.paper]
    const template = clone(paper.template)
    const submitted = applyOps(clone(paper.template), c.ops ?? [])
    const tasks = clone(c.tasks ?? paper.tasks)
    const policy = c.policy === undefined ? undefined : { unrequestedFormatting: c.policy }
    if (c.error !== undefined) {
      expect(() => evaluateEfficiency(paper.application, template, submitted, tasks, policy)).toThrow()
    } else {
      expect(evaluateEfficiency(paper.application, template, submitted, tasks, policy)).toStrictEqual(c.expected)
    }
  })
})

describe('C# parity: .NET primitives', () => {
  it.each(vectors.dotnet.doubles.map((d) => [String(d.in), d] as const))('double %s', (_n, d) => {
    const x = parseDouble(d.in)
    expect({
      r: formatRoundTrip(x),
      conv: convertToString(x),
      describe: describeActual(x),
      display: formatFixedHashes(x, 10),
      round0: formatRoundTrip(roundHalfEven(x)),
      round2: formatRoundTrip(mathRound(x, 2)),
      round4: formatRoundTrip(mathRound(x, 4)),
    }).toStrictEqual({ r: d.r, conv: d.conv, describe: d.describe, display: d.display, round0: d.round0, round2: d.round2, round4: d.round4 })
  })

  it('parses numbers like double.TryParse / int.TryParse (invariant)', () => {
    for (const p of vectors.dotnet.parse) {
      const v = toDouble(p.in)
      expect([p.in, v === null ? null : formatRoundTrip(v), tryParseInt(p.in)]).toStrictEqual([p.in, p.out, p.int])
    }
  })

  it('ValueMatcher.Matches', () => {
    for (const m of vectors.dotnet.matches) {
      let out: boolean | string
      try {
        out = matches(m.expected, m.actual, m.tolerance)
      } catch {
        out = 'error'
      }
      expect([m.expected, m.actual, m.tolerance, out]).toStrictEqual([m.expected, m.actual, m.tolerance, typeof m.out === 'string' ? 'error' : m.out])
    }
  })

  it('ValueMatcher.Describe', () => {
    for (const d of vectors.dotnet.describe) {
      let out: string
      try {
        out = describeExpected(d.in)
      } catch {
        out = 'error'
      }
      expect([d.in, out]).toStrictEqual([d.in, d.out.startsWith('error:') ? 'error' : d.out])
    }
  })

  it('ColorFamily.Is', () => {
    for (const [hex, family, expected] of vectors.dotnet.colors) expect([hex, family, colorFamilyIs(hex, family)]).toStrictEqual([hex, family, expected])
  })

  // Casing is compared over the scripts candidates and rubrics use (Latin, Greek, Cyrillic, Devanagari, letter-like
  // symbols, full-width forms) rather than the whole BMP, so a newer JS engine knowing letters added in a later Unicode
  // version than .NET's tables does not fail the suite. char.IsWhiteSpace is compared over the whole BMP.
  const CASING_RANGES: [number, number][] = [[0x0000, 0x052f], [0x0900, 0x097f], [0x1e00, 0x1fff], [0x2100, 0x24ff], [0xff00, 0xffef]]
  const inCasingRange = (i: number) => CASING_RANGES.some(([a, b]) => i >= a && i <= b)

  it('char.IsWhiteSpace over the BMP; ToUpperInvariant / ToLowerInvariant over the relevant scripts', () => {
    const ws = new Set(vectors.dotnet.whitespace)
    const upper = new Map(vectors.dotnet.upper)
    const lower = new Map(vectors.dotnet.lower)
    const wrong: string[] = []
    for (let i = 0; i < 0x10000; i++) {
      if (isWhiteSpace(i) !== ws.has(i)) wrong.push(`ws ${i.toString(16)}`)
      if (!inCasingRange(i)) continue
      const ch = String.fromCharCode(i)
      if (toUpperInvariant(ch) !== String.fromCharCode(upper.get(i) ?? i)) wrong.push(`upper ${i.toString(16)}`)
      if (toLowerInvariant(ch) !== String.fromCharCode(lower.get(i) ?? i)) wrong.push(`lower ${i.toString(16)}`)
    }
    expect(wrong).toStrictEqual([])
  })
})
