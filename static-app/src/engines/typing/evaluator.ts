import { align } from './aligner.ts'
import { roundHalfEven } from './rounding.ts'
import { countExtraSpaces, normalizeDevlys, ordinalEqualsIgnoreCase, tokenize } from './text.ts'
import type { AlignmentOp, TypingErrorType, TypingEvaluation, TypingEvaluationInput, TypingLanguage } from './types.ts'

/**
 * Evaluates a typing attempt. Port of backend/src/LdcApp.Core/Typing/TypingEvaluator.cs (the C# is authoritative;
 * both are checked against shared/test-vectors/typing-cases.json). Official marks = correct words × marks-per-word,
 * capped at max marks. Hindi is compared as raw DevLys 010 keystroke text after the "aZ" -> "Za" normalisation.
 */

export const ENGINE_VERSION = 'typing-dp-1.0'

const ENGLISH_PUNCTUATION = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'

// DevLys 010 / Remington keys that produce punctuation: A=। ]=, \=? &=- -=. !=! ^=‘ *=’ (=; @=/
const DEVLYS_PUNCTUATION = 'A]\\&-!^*(@'

// DevLys 010 keys that produce vowel signs (matras) and nasal marks: ा ी ि ु ू े ै ं ृ ॅ (ो = ks, ौ = kS)
const DEVLYS_MATRAS = 'khfqwsSa`W'

export function evaluateTyping(input: TypingEvaluationInput): TypingEvaluation {
  const hindi = input.language === 'hi'
  const passage = tokenize(hindi ? normalizeDevlys(input.passage) : input.passage)
  const typed = tokenize(hindi ? normalizeDevlys(input.typed) : input.typed)
  const ops = classify(align(passage, typed), passage, typed, input.language)

  let correct = 0
  let incorrect = 0
  let missed = 0
  let extra = 0
  let repeated = 0
  let spacing = 0
  let notAttempted = 0
  const errorCounts: Partial<Record<TypingErrorType, number>> = {}
  for (const op of ops) {
    switch (op.kind) {
      case 'correct':
        correct++
        break
      case 'incorrect':
        incorrect++
        break
      case 'missed':
        missed++
        break
      case 'extra':
        extra++
        if (op.error === 'repeatedWord') repeated++
        break
      case 'spacingMerged':
      case 'spacingSplit':
        spacing++
        incorrect += op.refCount
        break
      case 'notAttempted':
        notAttempted++
        break
    }
    if (op.error !== 'none') errorCounts[op.error] = (errorCounts[op.error] ?? 0) + 1
  }

  const rules = input.rules
  const marks = Math.min(rules.maxMarks, roundHalfEven(correct * rules.marksPerWord, 4))
  const judged = correct + incorrect + missed + extra
  const accuracy = judged === 0 ? 0 : roundHalfEven((100 * correct) / judged, 2)
  const minutes = Math.max(input.elapsedSeconds, 1) / 60
  const gross = typed.length === 0 ? 0 : roundHalfEven(typed.length / minutes, 1)
  const net = correct === 0 ? 0 : roundHalfEven(correct / minutes, 1)

  return {
    passageWords: passage.length,
    typedWords: typed.length,
    correctWords: correct,
    incorrectWords: incorrect,
    missedWords: missed,
    extraWords: extra,
    repeatedWords: repeated,
    spacingErrors: spacing,
    notAttemptedWords: notAttempted,
    extraSpaces: countExtraSpaces(input.typed),
    marks,
    maxMarks: rules.maxMarks,
    qualifyingMarks: rules.qualifyingMarks,
    qualified: marks >= rules.qualifyingMarks - 1e-9,
    accuracyPercent: accuracy,
    grossWpm: gross,
    netWpm: net,
    elapsedSeconds: roundHalfEven(input.elapsedSeconds, 1),
    errorCounts,
    operations: ops,
    engineVersion: ENGINE_VERSION,
  }
}

/** Adds error sub-types (case, punctuation, matra, repeated keystroke, repeated word). */
export function classify(
  ops: readonly AlignmentOp[],
  passage: readonly string[],
  typed: readonly string[],
  language: TypingLanguage,
): AlignmentOp[] {
  const result: AlignmentOp[] = []
  for (const op of ops) {
    if (op.kind === 'incorrect') {
      result.push({ ...op, error: classifySubstitution(op.expected, op.typed, language) })
    } else if (op.kind === 'extra') {
      // A word typed twice in a row is a repeat whichever copy the aligner made the extra one (on a tie it makes the
      // FIRST copy extra, so the next typed word has to be checked as well as the previous one).
      const repeatedWord =
        (op.typedIndex > 0 && typed[op.typedIndex - 1] === op.typed) ||
        (op.typedIndex + 1 < typed.length && typed[op.typedIndex + 1] === op.typed) ||
        (op.refIndex > 0 && passage[op.refIndex - 1] === op.typed)
      result.push({ ...op, error: repeatedWord ? 'repeatedWord' : 'extraWord' })
    } else {
      result.push(op)
    }
  }
  markRepeatedRuns(result, passage, typed)
  return result
}

/** How far (in words) a repeated phrase is looked for, in the passage and in the typed text. */
const REPEAT_WINDOW = 120

/**
 * A run of ≥2 extra words is a repeated line/phrase when it repeats the typed words right next to it (a phrase typed
 * two or more times in a row, whichever copy the aligner made extra) or reproduces a passage segment that starts at or
 * before the point where the run was inserted (an earlier line typed again).
 */
function markRepeatedRuns(ops: AlignmentOp[], passage: readonly string[], typed: readonly string[]): void {
  let k = 0
  while (k < ops.length) {
    if (ops[k].kind !== 'extra') {
      k++
      continue
    }
    const start = k
    while (k < ops.length && ops[k].kind === 'extra') k++
    const length = k - start
    if (length < 2) continue
    if (repeatsNeighbours(typed, ops[start].typedIndex, length) || reproducesPassage(passage, ops, start, length)) {
      for (let q = start; q < k; q++) ops[q] = { ...ops[q], error: 'repeatedWord' }
    }
  }
}

/**
 * True when typed[start..start+length) equals the typed words p positions later or earlier for some period
 * 1 ≤ p ≤ min(length, REPEAT_WINDOW), e.g. the extra "A B" in "A B A B" (either copy) or "A B A B" in "A B A B A B".
 */
function repeatsNeighbours(typed: readonly string[], start: number, length: number): boolean {
  const maxPeriod = Math.min(length, REPEAT_WINDOW)
  for (let p = 1; p <= maxPeriod; p++) {
    if (shiftedEquals(typed, start, length, p) || shiftedEquals(typed, start, length, -p)) return true
  }
  return false
}

function shiftedEquals(typed: readonly string[], start: number, length: number, shift: number): boolean {
  if (start + shift < 0 || start + length + shift > typed.length) return false
  for (let q = 0; q < length; q++) {
    if (typed[start + q] !== typed[start + q + shift]) return false
  }
  return true
}

/** True when the run equals a passage segment starting within REPEAT_WINDOW words before (or at) its insertion point. */
function reproducesPassage(passage: readonly string[], ops: readonly AlignmentOp[], start: number, length: number): boolean {
  const refPosition = ops[start].refIndex
  for (let s = Math.max(0, refPosition - REPEAT_WINDOW); s <= refPosition && s + length <= passage.length; s++) {
    let same = true
    for (let q = 0; q < length && same; q++) same = passage[s + q] === ops[start + q].typed
    if (same) return true
  }
  return false
}

export function classifySubstitution(expected: string, typed: string, language: TypingLanguage): TypingErrorType {
  const english = language === 'en'
  if (english && ordinalEqualsIgnoreCase(expected, typed)) return 'case'
  const punctuation = english ? ENGLISH_PUNCTUATION : DEVLYS_PUNCTUATION
  const e1 = strip(expected, punctuation)
  const t1 = strip(typed, punctuation)
  if (e1 === t1 || (english && ordinalEqualsIgnoreCase(e1, t1) && e1.length > 0)) return 'punctuation'
  if (typed.length > expected.length && collapseRuns(typed) === collapseRuns(expected)) return 'repeatedKeystroke'
  if (language === 'hi' && strip(expected, DEVLYS_MATRAS) === strip(typed, DEVLYS_MATRAS)) return 'matra'
  return 'spelling'
}

function strip(value: string, remove: string): string {
  let out = ''
  for (let i = 0; i < value.length; i++) {
    const c = value[i]
    if (!remove.includes(c)) out += c
  }
  return out
}

function collapseRuns(value: string): string {
  let out = ''
  for (let i = 0; i < value.length; i++) {
    const c = value[i]
    if (out.length === 0 || out[out.length - 1] !== c) out += c
  }
  return out
}
