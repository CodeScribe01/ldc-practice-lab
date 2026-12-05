import { describe, expect, it } from 'vitest'
import {
  align,
  BandedAligner,
  evaluateTyping,
  liveWordStates,
  roundHalfEven,
  tokenize,
  type AlignmentOp,
  type LiveWordState,
  type TypingEvaluation,
  type TypingLanguage,
} from './index.ts'

interface VectorInput {
  passage: string
  typed: string
  language: TypingLanguage
  marksPerWord: number
  maxMarks: number
  qualifyingMarks: number
  elapsedSeconds: number
}

interface VectorFile {
  description: string
  cases: { name: string; input: VectorInput; expected: TypingEvaluation }[]
}

// The vectors live outside the Vite root (shared/), so they are read with node:fs rather than imported with `?raw`.
// Vitest's fs module cache skips the import analysis that allow-lists an out-of-root `?raw` import, so such an import
// is rejected ("Denied ID") whenever the vector file changes while this test file does not. Node modules are imported
// through a variable because the app tsconfig has no Node types (and `new URL(literal, import.meta.url)` would be
// rewritten by Vite into a served asset URL).
const load = async <T,>(specifier: string) => (await import(/* @vite-ignore */ specifier)) as T
const { readFileSync } = await load<{ readFileSync: (path: string, encoding: 'utf8') => string }>('node:fs')
const { fileURLToPath } = await load<{ fileURLToPath: (url: string) => string }>('node:url')
const { dirname, join } = await load<{ dirname: (path: string) => string; join: (...parts: string[]) => string }>('node:path')
const vectorPath = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'shared', 'test-vectors', 'typing-cases.json')
const vectors = JSON.parse(readFileSync(vectorPath, 'utf8')) as VectorFile

function evaluate(input: VectorInput, typed = input.typed): TypingEvaluation {
  const { passage, language, marksPerWord, maxMarks, qualifyingMarks, elapsedSeconds } = input
  return evaluateTyping({ passage, typed, language, rules: { marksPerWord, maxMarks, qualifyingMarks }, elapsedSeconds })
}

/** Passage-word states implied by a full evaluation (what liveWordStates must reproduce once everything is committed). */
function statesFromOperations(passageWords: number, ops: readonly AlignmentOp[]): LiveWordState[] {
  const states = new Array<LiveWordState>(passageWords).fill('pending')
  for (const op of ops) {
    if (op.kind === 'correct') states[op.refIndex] = 'correct'
    else if (op.kind === 'missed') states[op.refIndex] = 'missed'
    else if (op.kind === 'incorrect' || op.kind === 'spacingMerged' || op.kind === 'spacingSplit') {
      for (let r = op.refIndex; r < op.refIndex + op.refCount; r++) states[r] = 'incorrect'
    }
  }
  return states
}

describe('shared vectors: typing evaluation', () => {
  it('has at least 40 uniquely named cases', () => {
    expect(vectors.cases.length).toBeGreaterThanOrEqual(40)
    expect(new Set(vectors.cases.map((c) => c.name)).size).toBe(vectors.cases.length)
  })

  it.each(vectors.cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const { operations, ...summary } = evaluate(c.input)
    const { operations: expectedOperations, ...expectedSummary } = c.expected
    expect(summary).toStrictEqual(expectedSummary)
    expect(operations).toStrictEqual(expectedOperations)
  })
})

describe('liveWordStates', () => {
  it.each(vectors.cases.map((c) => [c.name, c] as const))('matches the C# alignment once committed: %s', (_name, c) => {
    const states = liveWordStates(c.input.passage, c.input.typed + ' ', c.input.language)
    expect(states).toEqual(statesFromOperations(c.expected.passageWords, c.expected.operations))
  })

  it('leaves the word being typed pending', () => {
    expect(liveWordStates('the quick brown fox', 'the quikc bro', 'en')).toEqual(['correct', 'incorrect', 'pending', 'pending'])
    expect(liveWordStates('the quick brown fox', '', 'en')).toEqual(['pending', 'pending', 'pending', 'pending'])
    expect(liveWordStates('the quick brown fox', 'th', 'en')).toEqual(['pending', 'pending', 'pending', 'pending'])
  })

  it('marks skipped words missed and spacing errors incorrect', () => {
    expect(liveWordStates('the quick brown fox jumps', 'the brown fox ', 'en')).toEqual(['correct', 'missed', 'correct', 'correct', 'pending'])
    expect(liveWordStates('to be or not to be', 'tobe or ', 'en')).toEqual(['incorrect', 'incorrect', 'correct', 'pending', 'pending', 'pending'])
    expect(liveWordStates('today is fine', 'to day is\n', 'en')).toEqual(['incorrect', 'correct', 'pending'])
  })

  it('applies the DevLys aZ/Za normalisation for Hindi only', () => {
    expect(liveWordStates('deksZa /keksZa', 'deksaZ ', 'hi')).toEqual(['correct', 'pending'])
    expect(liveWordStates('deksZa /keksZa', 'deksaZ ', 'en')).toEqual(['incorrect', 'pending'])
  })

  it('returns the memoised array while only the current word changes', () => {
    const passage = 'the quick brown fox jumps over the lazy dog'
    const a = liveWordStates(passage, 'the quick b', 'en')
    const b = liveWordStates(passage, 'the quick bro', 'en')
    const c = liveWordStates(passage, 'the quick brown ', 'en')
    expect(b).toBe(a)
    expect(c).not.toBe(a)
    expect(Object.isFrozen(c)).toBe(true)
    expect(c.slice(0, 4)).toEqual(['correct', 'correct', 'correct', 'pending'])
  })

  it('cutting the passage to the alignment band is exact for every prefix of a long attempt', () => {
    for (const name of ['en: long passage with mixed errors, stopped at 85%', 'hi: long passage with mixed errors']) {
      const c = vectors.cases.find((v) => v.name === name)
      if (c === undefined) throw new Error(`missing vector ${name}`)
      const words = c.input.typed.split(/\s+/)
      for (let count = 1; count <= words.length; count += 9) {
        const prefix = words.slice(0, count).join(' ') + ' '
        const full = evaluate(c.input, prefix)
        expect(liveWordStates(c.input.passage, prefix, c.input.language), `${name} @ ${count}`).toEqual(
          statesFromOperations(full.passageWords, full.operations),
        )
      }
    }
  })
})

describe('BandedAligner (incremental)', () => {
  it('matches a fresh alignment after appends, edits, deletions and band changes', () => {
    const passage = tokenize('the board will publish the list of selected candidates next week')
    const aligner = new BandedAligner(passage)
    const words = 'the board will publsh the the list of selected candidates nextweek'.split(' ')
    const attempts: string[][] = []
    for (let k = 0; k <= words.length; k++) attempts.push(words.slice(0, k))
    attempts.push(['the', 'bored'], ['the', 'board', 'will'], [], ['the', 'board'])
    // More than n + 70 words typed: the band widens with every append, then narrows again.
    const long = Array.from({ length: 100 }, (_, k) => passage[k % passage.length])
    for (let k = 70; k <= 100; k += 5) attempts.push(long.slice(0, k))
    attempts.push(long.slice(0, 20))
    for (const typed of attempts) expect(aligner.align(typed), typed.join(' ')).toEqual(align(passage, typed))
  })
})

describe('roundHalfEven (.NET Math.Round)', () => {
  it('rounds ties to even on the binary value', () => {
    expect(roundHalfEven(0.25, 1)).toBe(0.2)
    expect(roundHalfEven(2.675, 2)).toBe(2.68) // 2.675 * 100 is exactly 267.5, which rounds to the even 268
    expect(roundHalfEven(0.03125, 4)).toBe(0.0312)
    expect(roundHalfEven(2.5, 0)).toBe(2)
    expect(roundHalfEven(3.5, 0)).toBe(4)
    expect(roundHalfEven(-2.5, 0)).toBe(-2)
    expect(Object.is(roundHalfEven(-0.04, 1), -0)).toBe(true)
  })
})
