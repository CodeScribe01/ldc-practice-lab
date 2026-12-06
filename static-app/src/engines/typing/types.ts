/**
 * Mirrors backend/src/LdcApp.Core/Typing/TypingModels.cs. C# enum members are represented by their
 * camelCase names (the API serialises them the same way).
 */

export type TypingLanguage = 'en' | 'hi'

/** How one aligned unit of the passage/typed text was judged (C# AlignmentKind). */
export type AlignmentKind =
  | 'correct'
  | 'incorrect'
  | 'missed'
  | 'extra'
  | 'spacingMerged'
  | 'spacingSplit'
  | 'notAttempted'

/** Finer classification of an error, used for feedback and analytics. Never affects marks (C# TypingErrorType). */
export type TypingErrorType =
  | 'none'
  | 'spelling'
  | 'case'
  | 'punctuation'
  | 'matra'
  | 'repeatedKeystroke'
  | 'spacing'
  | 'omission'
  | 'extraWord'
  | 'repeatedWord'

/** One alignment operation. refIndex/refCount index passage words; typedIndex/typedCount index typed words. */
export interface AlignmentOp {
  readonly kind: AlignmentKind
  readonly error: TypingErrorType
  readonly refIndex: number
  readonly refCount: number
  readonly typedIndex: number
  readonly typedCount: number
  readonly expected: string
  readonly typed: string
}

export interface TypingScoringRules {
  readonly marksPerWord: number
  readonly maxMarks: number
  readonly qualifyingMarks: number
}

export const HINDI_OFFICIAL_2026: TypingScoringRules = Object.freeze({ marksPerWord: 0.0625, maxMarks: 25, qualifyingMarks: 9 })
export const ENGLISH_OFFICIAL_2026: TypingScoringRules = Object.freeze({ marksPerWord: 0.05, maxMarks: 25, qualifyingMarks: 9 })

export interface TypingEvaluationInput {
  /** Passage text; for Hindi, DevLys 010 keystroke text. */
  readonly passage: string
  /** What the candidate typed (same encoding as the passage). */
  readonly typed: string
  readonly language: TypingLanguage
  readonly rules: TypingScoringRules
  readonly elapsedSeconds: number
}

export interface TypingEvaluation {
  passageWords: number
  typedWords: number
  correctWords: number
  incorrectWords: number
  missedWords: number
  extraWords: number
  repeatedWords: number
  spacingErrors: number
  notAttemptedWords: number
  extraSpaces: number
  marks: number
  maxMarks: number
  qualifyingMarks: number
  qualified: boolean
  accuracyPercent: number
  grossWpm: number
  netWpm: number
  elapsedSeconds: number
  /** Count of operations per error type (only types that occurred; insertion order as in C#). */
  errorCounts: Partial<Record<TypingErrorType, number>>
  operations: AlignmentOp[]
  engineVersion: string
}
