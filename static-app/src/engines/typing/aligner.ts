import type { AlignmentKind, AlignmentOp, TypingErrorType } from './types.ts'

/**
 * Token-level alignment of typed words against passage words using banded dynamic programming.
 * Port of backend/src/LdcApp.Core/Typing/TypingAligner.cs; both must stay identical and are checked against
 * shared/test-vectors/typing-cases.json.
 *
 * Costs: exact match 0; substitution 0.5 + 0.5 × normalised Levenshtein distance; missed passage word 1; extra
 * typed word 1; spacing merge/split 1. Passage words after the last aligned typed word are "not attempted" at
 * zero cost (semi-global alignment). Ties keep the first candidate in the order diagonal, merge2, merge3, split2,
 * split3, delete, insert.
 *
 * The C# fills an (n+1)×(m+1) matrix row by row, computing only cells with |i - j| <= band. Every cell depends on
 * cells to its upper-left only, so filling the same cells column by column gives identical values; this port stores
 * just the band of each column. Column j depends only on typed words 0..j-1, so BandedAligner can keep the columns of
 * an unchanged typed prefix and compute only the columns of newly typed words (used by liveWordStates).
 */

export const BAND = 80
export const MAX_MERGE_PARTS = 3
const EPSILON = 1e-9

// Back-pointer codes (C# TypingAligner.Step).
const NONE = 0
const DIAGONAL = 1
const MERGE2 = 2
const MERGE3 = 3
const SPLIT2 = 4
const SPLIT3 = 5
const DELETE = 6
const INSERT = 7

/** Band half-width the aligner uses for n passage words and m typed words. */
export function bandFor(n: number, m: number): number {
  return Math.max(BAND, m - n + 10)
}

function makeOp(
  kind: AlignmentKind,
  error: TypingErrorType,
  refIndex: number,
  refCount: number,
  typedIndex: number,
  typedCount: number,
  expected: string,
  typed: string,
): AlignmentOp {
  return { kind, error, refIndex, refCount, typedIndex, typedCount, expected, typed }
}

function toCodes(word: string): Uint16Array {
  const codes = new Uint16Array(word.length)
  for (let i = 0; i < word.length; i++) codes[i] = word.charCodeAt(i)
  return codes
}

/** Aligns passage words with typed words (C# TypingAligner.Align). */
export function align(passage: readonly string[], typed: readonly string[]): AlignmentOp[] {
  return new BandedAligner(passage).align(typed)
}

/**
 * Banded DP over a fixed passage that can be re-run for a growing list of typed words: columns for the unchanged
 * prefix of typed words are reused, so appending one word costs one column (at most 2 × band + 1 cells) plus the
 * O(n + m) backtrack. Results are identical to a fresh align(). When the band changes (more than n + 70 words typed)
 * everything is recomputed.
 */
export class BandedAligner {
  readonly passage: readonly string[]
  private readonly passageCodes: Uint16Array[]
  private typed: string[] = []
  private typedCodes: Uint16Array[] = []
  private band = -1
  private height = 0
  private columns = 0
  private cost = new Float64Array(0)
  private step = new Uint8Array(0)

  constructor(passage: readonly string[]) {
    this.passage = passage
    this.passageCodes = passage.map(toCodes)
  }

  align(typed: readonly string[]): AlignmentOp[] {
    const passage = this.passage
    const n = passage.length
    const m = typed.length

    if (m === 0) {
      const ops: AlignmentOp[] = []
      for (let i = 0; i < n; i++) ops.push(makeOp('notAttempted', 'none', i, 1, m, 0, passage[i], ''))
      return ops
    }

    let common = 0
    const limit = Math.min(this.typed.length, m)
    while (common < limit && this.typed[common] === typed[common]) common++
    this.typed = typed.slice()
    this.typedCodes.length = common
    for (let t = common; t < m; t++) this.typedCodes.push(toCodes(typed[t]))

    // Widen the band when more words were typed than the passage has, so every typed word can be aligned.
    const band = bandFor(n, m)
    let keep = Math.min(this.columns, common + 1)
    if (band !== this.band) {
      this.band = band
      this.height = Math.min(2 * band + 1, n + 1)
      keep = 0
    }
    const needed = (m + 1) * this.height
    if (this.cost.length < needed) {
      const capacity = Math.max(needed, 2 * this.cost.length)
      const cost = new Float64Array(capacity)
      const step = new Uint8Array(capacity)
      cost.set(this.cost.subarray(0, keep * this.height))
      step.set(this.step.subarray(0, keep * this.height))
      this.cost = cost
      this.step = step
    }
    for (let j = keep; j <= m; j++) this.computeColumn(j)
    this.columns = m + 1

    // Semi-global end: all typed words consumed, any passage prefix (cells outside the band are infinite).
    let endI = 0
    let endCost = Infinity
    for (let i = Math.max(0, m - band); i <= Math.min(n, m + band); i++) {
      const c = this.costAt(i, m)
      if (c < endCost - EPSILON) {
        endCost = c
        endI = i
      }
    }

    const reversed: AlignmentOp[] = []
    let ci = endI
    let cj = m
    while (ci > 0 || cj > 0) {
      const s = this.stepAt(ci, cj)
      switch (s) {
        case DIAGONAL: {
          const e = passage[ci - 1]
          const t = typed[cj - 1]
          reversed.push(makeOp(e === t ? 'correct' : 'incorrect', 'none', ci - 1, 1, cj - 1, 1, e, t))
          ci--
          cj--
          break
        }
        case MERGE2:
        case MERGE3: {
          const k = s === MERGE2 ? 2 : 3
          reversed.push(makeOp('spacingMerged', 'spacing', ci - k, k, cj - 1, 1, passage.slice(ci - k, ci).join(' '), typed[cj - 1]))
          ci -= k
          cj--
          break
        }
        case SPLIT2:
        case SPLIT3: {
          const k = s === SPLIT2 ? 2 : 3
          reversed.push(makeOp('spacingSplit', 'spacing', ci - 1, 1, cj - k, k, passage[ci - 1], typed.slice(cj - k, cj).join(' ')))
          ci--
          cj -= k
          break
        }
        case DELETE:
          reversed.push(makeOp('missed', 'omission', ci - 1, 1, cj, 0, passage[ci - 1], ''))
          ci--
          break
        case INSERT:
          reversed.push(makeOp('extra', 'extraWord', ci, 0, cj - 1, 1, '', typed[cj - 1]))
          cj--
          break
        default:
          throw new Error(`Alignment backtrack failed at (${ci},${cj}).`)
      }
    }

    const ops: AlignmentOp[] = []
    for (let r = reversed.length - 1; r >= 0; r--) ops.push(reversed[r])
    for (let i = endI; i < n; i++) ops.push(makeOp('notAttempted', 'none', i, 1, m, 0, passage[i], ''))
    return ops
  }

  /** Index of cell (i, j) in cost/step, or -1 outside the band. */
  private index(i: number, j: number): number {
    const lo = j - this.band > 0 ? j - this.band : 0
    if (i < lo || i > j + this.band || i > this.passage.length) return -1
    return j * this.height + i - lo
  }

  private costAt(i: number, j: number): number {
    const k = this.index(i, j)
    return k < 0 ? Infinity : this.cost[k]
  }

  private stepAt(i: number, j: number): number {
    const k = this.index(i, j)
    return k < 0 ? NONE : this.step[k]
  }

  private computeColumn(j: number): void {
    const passage = this.passage
    const typed = this.typed
    const cost = this.cost
    const n = passage.length
    const lo = Math.max(0, j - this.band)
    const hi = Math.min(n, j + this.band)
    const base = j * this.height - lo
    const typedWord = j > 0 ? typed[j - 1] : ''
    const typedCodes = j > 0 ? this.typedCodes[j - 1] : null

    for (let i = lo; i <= hi; i++) {
      if (i === 0 && j === 0) {
        cost[base] = 0
        this.step[base] = NONE
        continue
      }

      let best = Infinity
      let bestStep = NONE

      if (i > 0 && typedCodes !== null) {
        const prev = this.costAt(i - 1, j - 1)
        if (prev !== Infinity) {
          const candidate = prev + substitutionCostOf(passage[i - 1], typedWord, this.passageCodes[i - 1], typedCodes)
          if (candidate < best - EPSILON) {
            best = candidate
            bestStep = DIAGONAL
          }
        }
      }
      if (j > 0) {
        for (let k = 2; k <= MAX_MERGE_PARTS; k++) {
          if (i - k >= 0) {
            const prev = this.costAt(i - k, j - 1)
            if (prev !== Infinity && concatEquals(passage, i - k, k, typedWord)) {
              const candidate = prev + 1
              if (candidate < best - EPSILON) {
                best = candidate
                bestStep = k === 2 ? MERGE2 : MERGE3
              }
            }
          }
        }
      }
      if (i > 0) {
        for (let k = 2; k <= MAX_MERGE_PARTS; k++) {
          if (j - k >= 0) {
            const prev = this.costAt(i - 1, j - k)
            if (prev !== Infinity && concatEquals(typed, j - k, k, passage[i - 1])) {
              const candidate = prev + 1
              if (candidate < best - EPSILON) {
                best = candidate
                bestStep = k === 2 ? SPLIT2 : SPLIT3
              }
            }
          }
        }
      }
      if (i > lo) {
        const prev = cost[base + i - 1]
        if (prev !== Infinity && prev + 1 < best - EPSILON) {
          best = prev + 1
          bestStep = DELETE
        }
      }
      if (j > 0) {
        const prev = this.costAt(i, j - 1)
        if (prev !== Infinity && prev + 1 < best - EPSILON) {
          best = prev + 1
          bestStep = INSERT
        }
      }

      cost[base + i] = best
      this.step[base + i] = bestStep
    }
  }
}

function substitutionCostOf(expected: string, typed: string, expectedCodes: Uint16Array, typedCodes: Uint16Array): number {
  if (expected === typed) return 0
  const max = Math.max(expectedCodes.length, typedCodes.length)
  const normalised = max === 0 ? 0 : levenshteinCodes(expectedCodes, typedCodes) / max
  return 0.5 + 0.5 * normalised
}

export function substitutionCost(expected: string, typed: string): number {
  return substitutionCostOf(expected, typed, toCodes(expected), toCodes(typed))
}

/** Edit distance over UTF-16 code units (like C# chars). */
export function levenshtein(a: string, b: string): number {
  return levenshteinCodes(toCodes(a), toCodes(b))
}

// Reused row for levenshteinCodes (it runs once per DP cell, so avoid allocating).
let row = new Int32Array(64)

function levenshteinCodes(a: Uint16Array, b: Uint16Array): number {
  const la = a.length
  const lb = b.length
  if (la === 0) return lb
  if (lb === 0) return la
  if (row.length <= lb) row = new Int32Array(2 * lb + 2)
  const r = row
  for (let j = 0; j <= lb; j++) r[j] = j
  for (let i = 1; i <= la; i++) {
    let diagonal = r[0]
    r[0] = i
    const ca = a[i - 1]
    for (let j = 1; j <= lb; j++) {
      const up = r[j]
      const sub = diagonal + (ca === b[j - 1] ? 0 : 1)
      const del = up + 1
      const ins = r[j - 1] + 1
      r[j] = sub < del ? (sub < ins ? sub : ins) : del < ins ? del : ins
      diagonal = up
    }
  }
  return r[lb]
}

function concatEquals(parts: readonly string[], start: number, count: number, whole: string): boolean {
  let total = 0
  for (let k = 0; k < count; k++) total += parts[start + k].length
  if (total !== whole.length) return false
  let offset = 0
  for (let k = 0; k < count; k++) {
    const p = parts[start + k]
    if (!whole.startsWith(p, offset)) return false
    offset += p.length
  }
  return true
}
